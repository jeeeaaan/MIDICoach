import type { Finger } from "../fingering";
import type { ParsedSong } from "../midiFile";

export const limits = {
  input: 8 * 1024 * 1024, extracted: 12 * 1024 * 1024, container: 64 * 1024, files: 64,
  nodes: 200_000, depth: 64, measures: 5_000, events: 20_000, passes: 8,
  visits: 10_000, occurrences: 50_000,
};

export type Problem = "extension" | "empty" | "read" | "size" | "archive" | "unsafe" | "xml"
  | "format" | "piano" | "invalid" | "silent" | "notation" | "jumps" | "tie" | "complex";

export class ScoreError extends Error {
  readonly reason: Problem;
  constructor(reason: Problem) {
    super(reason);
    this.reason = reason;
  }
}

export function requireScore(condition: unknown, reason: Problem = "invalid"): asserts condition {
  if (!condition) throw new ScoreError(reason);
}

export interface WrittenNote {
  id: string;
  staff: number;
  voice: string;
  /** Posición dentro del compás y duración en negras, antes de aplicar el tempo. */
  offset: number;
  length: number;
  pitch: { step: string; alter: number; octave: number; midi: number } | null;
  chordWith?: string;
  tieStart: boolean;
  tieStop: boolean;
  fingers: Finger[];
}

export interface WrittenMeasure {
  number: string;
  implicit: boolean;
  meter: [number, number];
  length: number;
  events: WrittenNote[];
  tempos: { offset: number; bpm: number }[];
  repeatStart: boolean;
  repeatTimes?: number;
}

export interface WrittenPart {
  id: string;
  name: string;
  staves: number;
  measures: WrittenMeasure[];
}

export interface MeasureVisit {
  measureIndex: number;
  pass: number;
  quarter: number;
  time: number;
  duration: number;
}

/** Cada tramo escrito de una ligadura apunta al mismo ataque de la secuencia. */
export interface Occurrence {
  writtenId: string;
  sourceId: string;
  visitIndex: number;
  time: number;
  duration: number;
}

export interface ImportedScore {
  original: File;
  xml: string;
  part: WrittenPart;
  song: ParsedSong;
  visits: MeasureVisit[];
  occurrences: Occurrence[];
  defaultTempo: boolean;
}
