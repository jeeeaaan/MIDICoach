import { msg, songTitle } from "./i18n";
import { DEMO_FINGERING_KEY, midiFingeringKey, readSongFingering, serializeSongFingering } from "./fingering";
import { parseMidi } from "./midiFile";
import { parsePoint, type ResumePoint } from "./resume";
import { parseProgress } from "./practiceProgress";
import { parsePassageLog } from "./passageLog";
import type { LibrarySong, Session, SongInfo } from "./libraryStore";

export interface Collection<T extends SongInfo = LibrarySong> {
  songs: T[];
  sessions: Session[];
  fingers: { id: string; value: string }[];
  points: { id: string; value: ResumePoint }[];
}

export class BackupError extends Error {}

export function songId(id: unknown): id is string {
  return typeof id === "string" && (id === DEMO_FINGERING_KEY || id === "mic-exercise-v1" || /^midi-[a-f0-9]{1,16}$/.test(id));
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new BackupError(msg("El respaldo contiene datos inválidos o incompletos."));
}

function base64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(parts.join(""));
}

export function encodeBackup(data: Collection): string {
  return JSON.stringify({
    format: "MIDICoach", version: 1, createdAt: new Date().toISOString(),
    ...data, songs: data.songs.map(song => ({ ...song, data: base64(song.data) })),
  });
}

const date = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000;
const sessionId = (id: string) => typeof id === "string" && /^[a-zA-Z0-9.-]{1,128}$/.test(id);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

function unique(rows: { id: string }[]) {
  check(Array.isArray(rows) && new Set(rows.map(r => r.id)).size === rows.length);
}

export function decodeBackup(text: string): Collection {
  try {
    const data = JSON.parse(text);
    check(data?.format === "MIDICoach");
    if (data.version !== 1) throw new BackupError(msg("Esta versión de respaldo no es compatible con MIDICoach."));
    for (const rows of [data.songs, data.sessions, data.fingers, data.points]) unique(rows);
    const songs = data.songs.map((s: Omit<LibrarySong, "data"> & { data: string }) => {
      check(typeof s.data === "string" && typeof s.fileName === "string" && /\.midi?$/i.test(s.fileName) && date(s.savedAt));
      const bytes = Uint8Array.from(atob(s.data), c => c.charCodeAt(0)).buffer;
      check(midiFingeringKey(bytes) === s.id);
      const parsed = parseMidi(bytes, s.fileName);
      return { id: s.id, name: parsed.name, notes: parsed.totalNotes, fileName: s.fileName, savedAt: s.savedAt, data: bytes };
    });
    const sessions: Session[] = data.sessions.map((s: Session) => {
      check(sessionId(s.id) && songId(s.songId) && typeof s.name === "string" && date(s.date));
      check(["song", "section", "repeat"].includes(s.scope) && [s.completed, s.wrong, s.timeouts, s.laps].every(count));
      const { id, songId: key, name, date: day, scope, completed, wrong, timeouts, laps } = s;
      const progress = s.progress === undefined ? undefined : parseProgress(s.progress, s, scope !== "song");
      check(progress !== null);
      const groupErrors = s.groupErrors === undefined ? undefined : parsePassageLog(s.groupErrors, s, progress);
      check(groupErrors !== null && (scope === "repeat" || !groupErrors?.partial.length));
      return { id, songId: key, name, date: day, scope, completed, wrong, timeouts, laps,
        ...(progress && { progress }), ...(groupErrors && { groupErrors }) };
    });
    const fingers = data.fingers.map(({ id, value }: Collection["fingers"][number]) => {
      check(songId(id) && typeof value === "string");
      const normalized = serializeSongFingering(readSongFingering(value, null, false));
      check(normalized === JSON.stringify(JSON.parse(value)));
      return { id, value: normalized };
    });
    const owners = new Map(sessions.map(s => [s.id, s.songId]));
    const points = data.points.map(({ id, value }: Collection["points"][number]) => {
      const point = parsePoint(JSON.stringify(value));
      check(songId(id) && point && sessionId(point.sessionId));
      check(!owners.has(point.sessionId) || owners.get(point.sessionId) === id);
      owners.set(point.sessionId, id);
      return { id, value: point };
    });
    return { songs, sessions, fingers, points };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(msg("No se pudo leer el respaldo. Selecciona un archivo JSON exportado por MIDICoach."));
  }
}

export function songNames(data: Collection<SongInfo>) {
  const names = new Map<string, string>();
  for (const { id } of [...data.fingers, ...data.points]) {
    names.set(id, id === DEMO_FINGERING_KEY ? msg("Canción de prueba") : id === "mic-exercise-v1" ? msg("Ejercicio de micrófono") : id);
  }
  for (const s of data.sessions) names.set(s.songId, songTitle(s.songId, s.name));
  for (const s of data.songs) names.set(s.id, s.fileName);
  return names;
}

// La normalización al importar puede cambiar el orden de las propiedades de un punto.
function comparisonJson(record: unknown) {
  return JSON.stringify(record, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
}

export function planImport(local: Collection<SongInfo>, incoming: Collection, replace: boolean) {
  const conflicts: string[] = [];
  const owners = new Map<string, string>();
  for (const data of [local, incoming]) {
    for (const [key, id] of [
      ...data.sessions.map(s => [s.id, s.songId]),
      ...data.points.map(p => [p.value.sessionId, p.id]),
    ]) {
      if (owners.has(key) && owners.get(key) !== id) throw new BackupError(msg("Una sesión pertenece a otra canción."));
      owners.set(key, id);
    }
  }
  const names = new Map([...songNames(incoming), ...songNames(local)]);
  let identical = 0;
  let added = 0;
  function changes<T extends { id: string }>(existing: T[], entries: T[], label: string, owner: (t: T) => string = t => t.id) {
    const index = new Map(existing.map(t => [t.id, t]));
    return entries.filter(t => {
      const old = index.get(t.id);
      if (!old) { added++; return true; }
      if (comparisonJson(t) === comparisonJson(old)) { identical++; return false; }
      conflicts.push(label + " · " + names.get(owner(t)));
      return replace;
    });
  }
  // Un MIDI con el mismo contenido ya está guardado aunque se renombre.
  const saved = new Set(local.songs.map(s => s.id));
  const songs = incoming.songs.filter(s => !saved.has(s.id));
  added += songs.length;
  identical += incoming.songs.length - songs.length;
  const updates = {
    songs,
    sessions: changes(local.sessions, incoming.sessions, msg("Sesión"), s => s.songId),
    fingers: changes(local.fingers, incoming.fingers, msg("Digitación")),
    points: changes(local.points, incoming.points, msg("Continuación")),
  };
  return { updates, conflicts, identical, added };
}
