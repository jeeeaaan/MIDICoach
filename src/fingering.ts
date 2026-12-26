import type { ParsedTrack } from "./midiFile";
import { isUsableRange, type KeyRange } from "./motor/octaves";

export type Hand = "left" | "right";
export type GenerationHand = Hand | "both";
export type Finger = 1 | 2 | 3 | 4 | 5;
export interface Fingering {
  hand: Hand;
  finger: Finger;
}

export interface SongFingering {
  manual: Map<string, Fingering | null>;
  automatic: Map<string, Fingering>;
  written?: Map<string, Fingering>;
  trackOf?: Map<string, number>;
  // Solo es seguro regenerar una pista completa si conocemos la mano elegida.
  wholeTracks?: Map<number, KeyRange & { hand: GenerationHand }>;
}

export const DEMO_FINGERING_KEY = "demo-1";

export function midiFingeringKey(data: ArrayBuffer): string {
  return fileKey(data, "midi");
}

export function fileKey(data: ArrayBuffer, format: "midi" | "score"): string {
  // FNV-1a de 64 bits sobre el archivo, independiente de su nombre.
  let hash = 0xcbf29ce484222325n;
  for (const byte of new Uint8Array(data)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return `${format}-${hash.toString(16)}`;
}

export function indexFingeringNotes(tracks: readonly ParsedTrack[]): void {
  for (const track of tracks) {
    track.notes.forEach((note, index) => {
      note.sourceId = `${track.index}:${index}`;
    });
  }
}

export const DEMO_FINGERING: ReadonlyMap<string, Fingering> = new Map([
  ["0:0", { hand: "right", finger: 3 }],
  ["0:1", { hand: "right", finger: 3 }],
  ["0:2", { hand: "right", finger: 4 }],
  ["0:3", { hand: "right", finger: 5 }],
  ["1:0", { hand: "left", finger: 5 }],
  ["1:1", { hand: "left", finger: 3 }],
  ["1:2", { hand: "left", finger: 1 }],
]);

export function fingeringStorageKey(songKey: string, version: 1 | 2 = 2): string {
  return `midicoach:fingering:v${version}:${songKey}`;
}

export function parseFinger(value: string): Finger | null {
  const finger = Number(value);
  return finger === 1 || finger === 2 || finger === 3 || finger === 4 || finger === 5 ? finger : null;
}

export function parseFingering(raw: string | null): Map<string, Fingering> | null {
  return fingeringEntries(parseJson(raw), false);
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function fingeringEntries(data: unknown, allowEmpty: false): Map<string, Fingering> | null;
function fingeringEntries(data: unknown, allowEmpty: true): Map<string, Fingering | null> | null;
function fingeringEntries(data: unknown, allowEmpty: boolean): Map<string, Fingering | null> | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const assignments = new Map<string, Fingering | null>();
  for (const [id, value] of Object.entries(data)) {
    if (!/^\d+:\d+$/.test(id)) continue;
    if (value === null && allowEmpty) assignments.set(id, null);
    if (!value || typeof value !== "object") continue;
    const { hand, finger } = value as Partial<Fingering>;
    if ((hand === "left" || hand === "right") && typeof finger === "number") {
      const validFinger = parseFinger(String(finger));
      if (validFinger) assignments.set(id, { hand, finger: validFinger });
    }
  }
  return assignments;
}

export function readSongFingering(raw: string | null, legacy: string | null, demo: boolean): SongFingering {
  const data = parseJson(raw);
  if (data && typeof data === "object" && "manual" in data && "automatic" in data) {
    const manual = fingeringEntries(data.manual, true);
    const automatic = fingeringEntries(data.automatic, false);
    if (manual && automatic) {
      const state: SongFingering = { manual, automatic };
      if ("wholeTracks" in data && data.wholeTracks && typeof data.wholeTracks === "object") {
        for (const [track, config] of Object.entries(data.wholeTracks)) {
          if (!/^\d+$/.test(track) || !config || typeof config !== "object") continue;
          const { lo, hi, hand } = config;
          if (!isUsableRange({ lo, hi }) || !["left", "right", "both"].includes(hand)) continue;
          state.wholeTracks ??= new Map();
          state.wholeTracks.set(Number(track), { lo, hi, hand });
        }
      }
      return state;
    }
  }
  const saved = parseFingering(legacy);
  const manual = new Map<string, Fingering | null>(saved ?? (demo ? DEMO_FINGERING : undefined));
  // En v1, quitar un dedo de la canción de prueba se guardaba como una ausencia.
  if (demo && saved) {
    for (const id of DEMO_FINGERING.keys()) if (!manual.has(id)) manual.set(id, null);
  }
  return { manual, automatic: new Map() };
}

export function serializeSongFingering({ manual, automatic, wholeTracks }: SongFingering): string {
  return JSON.stringify({
    manual: Object.fromEntries(manual), automatic: Object.fromEntries(automatic),
    wholeTracks: wholeTracks && Object.fromEntries(wholeTracks),
  });
}

export function visibleFingering({ manual, automatic, written }: SongFingering): Map<string, Fingering> {
  const visible = new Map(automatic);
  written?.forEach((value, id) => visible.set(id, value));
  for (const [id, edit] of manual) {
    if (edit) visible.set(id, edit);
    else visible.delete(id);
  }
  return visible;
}
