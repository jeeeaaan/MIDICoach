import { catalog } from "./catalog.ts";

export interface Recording {
  path: string;
  bytes: number;
  midi: number;
  min: number;
  max: number;
  /** Calibración opcional de la energía del ataque por intensidad. */
  anchor?: number;
  attackDb?: number;
  layer?: number;
}

export interface PianoManifest {
  id: string;
  version: number;
  name: string;
  nameEn?: string;
  author: string;
  license: string;
  attribution: string;
  source: string;
  bytes: number;
  gain: number;
  samples: Recording[];
}

export type PianoBank = string;
export type PianoFile = Recording & { bank: PianoBank };

export const pianos: readonly PianoManifest[] = catalog;
export const defaultBank = pianos[0]?.id;
export function isBank(id: string | null): id is PianoBank {
  return pianos.some(p => p.id === id);
}

export function byBank<T>(value: (p: PianoManifest) => T): Record<string, T> {
  return Object.fromEntries(pianos.map(p => [p.id, value(p)]));
}

// Conservar las dos cachés instaladas antes de introducir el catálogo.
export function cachePrefix(id: string) {
  const key = id === "light" ? "samples" : id === "expressive" ? "expressive" : "bank-" + id;
  return "mipiano-" + key + "-v";
}
export const cacheNames = byBank(p => cachePrefix(p.id) + p.version);
export const manifests = byBank(p => p);
export const banks = byBank(p => p.samples.map((s): PianoFile => ({ ...s, bank: p.id })));

export function indexPitches(files: PianoFile[]) {
  const rows = new Map<number, PianoFile[]>();
  for (const file of files) {
    const row = rows.get(file.midi) ?? [];
    row.push(file);
    rows.set(file.midi, row);
  }
  for (const row of rows.values()) row.sort((a, b) => a.min - b.min);
  const pitches = [...rows.keys()].sort((a, b) => a - b);
  // Resolver las 128 teclas una sola vez. En un empate se prefiere la más grave.
  return Array.from({ length: 128 }, (_, midi) => {
    const nearest = pitches.reduce((a, b) => Math.abs(midi - a) <= Math.abs(midi - b) ? a : b);
    return rows.get(nearest)!;
  });
}
