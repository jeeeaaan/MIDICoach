import type { Progress } from "./practiceProgress";
import type { PassageLog } from "./passageLog";

export interface SongInfo {
  /** Las copias anteriores al roadmap 5 no incluyen formato y son MIDI. */
  format?: "midi" | "musicxml" | "mxl";
  id: string;
  name: string;
  fileName: string;
  notes: number;
  savedAt: number;
}

export interface LibrarySong extends SongInfo {
  data: ArrayBuffer;
}

export type CurrentSong = SongInfo & { data: File | ArrayBuffer };
export const formatLabel = (song: SongInfo) =>
  song.format === "mxl" ? "MXL" : song.format === "musicxml" ? "MusicXML" : "MIDI";

export interface Session {
  id: string;
  songId: string;
  name: string;
  date: number;
  scope: "song" | "section" | "repeat";
  completed: number;
  wrong: number;
  timeouts: number;
  laps: number;
  progress?: Progress;
  groupErrors?: PassageLog;
}

// Separar los archivos evita leer todos los MIDI al mostrar la lista.
export async function transaction<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("midicoach", 1);
    open.onupgradeneeded = () => {
      for (const name of ["songs", "files", "sessions"]) open.result.createObjectStore(name);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      tx.onabort = () => reject(tx.error);
      try {
        const request = run(tx);
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export function saveSession(session: Session) {
  return transaction(["sessions"], "readwrite", tx => tx.objectStore("sessions").put(session, session.id));
}

export async function saveSong({ data, ...info }: CurrentSong) {
  const bytes = data instanceof ArrayBuffer ? data : await data.arrayBuffer();
  return transaction(["songs", "files"], "readwrite", tx => {
    tx.objectStore("files").put(bytes, info.id);
    return tx.objectStore("songs").put(info, info.id);
  });
}

export function removeSong(id: string) {
  return transaction(["songs", "files"], "readwrite", tx => {
    tx.objectStore("files").delete(id);
    return tx.objectStore("songs").delete(id);
  });
}
