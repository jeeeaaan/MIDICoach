import { msg } from "./i18n";
import { BackupError, songId, type Collection } from "./backup";
import { DEMO_FINGERING_KEY, fingeringStorageKey, readSongFingering, serializeSongFingering } from "./fingering";
import { transaction, type Session, type SongInfo } from "./libraryStore";
import { parsePoint, resumeKey } from "./resume";
import { settingsKey, readSettings } from "./musicxml/settings";

const stores = ["songs", "files", "sessions"];

export type Inventory = Collection<SongInfo>;

// El panel y la vista previa no necesitan mantener todos los MIDI en memoria.
export async function readInventory(measure = false) {
  let midiBytes = 0;
  let history!: IDBRequest<Session[]>;
  const songs: SongInfo[] = await transaction(stores, "readonly", tx => {
    if (measure) {
      const cursor = tx.objectStore("files").openCursor();
      cursor.onsuccess = () => {
        if (!cursor.result) return;
        midiBytes += cursor.result.value.byteLength;
        cursor.result.continue();
      };
    }
    history = tx.objectStore("sessions").getAll();
    return tx.objectStore("songs").getAll();
  });
  const fingers: Collection["fingers"] = [];
  const points: Collection["points"] = [];
  const scores: NonNullable<Collection["scores"]> = [];
  const ids = new Set<string>();
  for (let i = 0; i < localStorage.length; i++) {
    const match = /^midicoach:(?:fingering:v[12]|resume:v1|score:v1):(.+)$/.exec(localStorage.key(i) ?? "");
    if (match && songId(match[1])) ids.add(match[1]);
  }
  for (const id of [...ids].sort()) {
    const settings = id.startsWith("score-") && readSettings(id);
    if (settings) scores.push({ id, value: settings });
    const raw = localStorage.getItem(fingeringStorageKey(id));
    const legacy = localStorage.getItem(fingeringStorageKey(id, 1));
    if (raw !== null || legacy !== null) {
      const state = readSongFingering(raw, legacy, id === DEMO_FINGERING_KEY);
      fingers.push({ id, value: serializeSongFingering(state) });
    }
    const point = parsePoint(localStorage.getItem(resumeKey(id)));
    if (point) points.push({ id, value: point });
  }
  const data: Inventory = { songs, sessions: history.result, fingers, points, ...(scores.length && { scores }) };
  return { data, midiBytes };
}

export async function readCollection(): Promise<Collection> {
  const { data } = await readInventory();
  if (!data.songs.length) return { ...data, songs: [] };
  const files: IDBRequest[] = [];
  await transaction(["files"], "readonly", tx => {
    const store = tx.objectStore("files");
    for (const song of data.songs) files.push(store.get(song.id));
    return files[files.length - 1];
  });
  const songs = data.songs.map((song, i) => {
    const bytes = files[i].result;
    if (!(bytes instanceof ArrayBuffer)) {
      throw new BackupError(msg("Falta el archivo de «{0}». Quita la copia y vuelve a guardar el original.", song.fileName));
    }
    return { ...song, data: bytes };
  });
  return { ...data, songs };
}

export function storageBytes(data: Inventory, midiBytes: number) {
  const metadata = [...data.songs, ...data.sessions, ...data.fingers, ...data.points, ...(data.scores ?? [])];
  return midiBytes + new Blob(metadata.map(entry => JSON.stringify(entry))).size;
}

// IndexedDB y localStorage no comparten transacciones. Deshacer las escrituras
// síncronas si alguna falla o si IndexedDB aborta al confirmar el lote.
export async function applyChanges(changes: Collection | { remove: string; sessions: Session[] }) {
  const before = new Map<string, string | null>();
  function set(key: string, value: string | null) {
    const old = localStorage.getItem(key);
    if (old === value) return;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    before.set(key, old);
  }
  try {
    await transaction(stores, "readwrite", tx => {
      const songs = tx.objectStore("songs");
      const files = tx.objectStore("files");
      const sessions = tx.objectStore("sessions");
      if ("remove" in changes) {
        const { remove } = changes;
        songs.delete(remove);
        files.delete(remove);
        for (const s of changes.sessions) if (s.songId === remove) sessions.delete(s.id);
        set(fingeringStorageKey(remove), null);
        set(fingeringStorageKey(remove, 1), null);
        set(resumeKey(remove), null);
        set(settingsKey(remove), null);
      } else {
        for (const { data, ...info } of changes.songs) {
          files.add(data, info.id);
          songs.add(info, info.id);
        }
        for (const s of changes.sessions) sessions.put(s, s.id);
        for (const f of changes.fingers) set(fingeringStorageKey(f.id), f.value);
        for (const p of changes.points) set(resumeKey(p.id), JSON.stringify(p.value));
        for (const s of changes.scores ?? []) set(settingsKey(s.id), JSON.stringify(s.value));
      }
      return songs.count();
    });
  } catch (error) {
    for (const [key, old] of [...before].reverse()) {
      if (old === null) localStorage.removeItem(key);
      else localStorage.setItem(key, old);
    }
    throw error;
  }
}
