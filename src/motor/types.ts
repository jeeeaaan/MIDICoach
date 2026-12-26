/**
 * Nota de entrada al motor. Es compatible estructuralmente con las notas de
 * @tonejs/midi (`track.notes[i]`: midi, time en segundos, duration, velocity),
 * así que se pueden pasar directamente sin adaptador.
 */
export interface NoteEvent {
  /** Número MIDI (60 = Do central). */
  midi: number;
  /** Inicio en segundos, ya con los cambios de tempo aplicados. */
  time: number;
  duration: number;
  /** Solo para reproducir el archivo con CC64. La duración visual sigue siendo la de la tecla. */
  soundingDuration?: number;
  /** Intervalos de CC64 en segundos desde el ataque, para la resonancia del archivo. */
  pedal?: [number, number][];
  velocity?: number;
  /** Índice de la pista de origen (opcional, útil para la interfaz). */
  track?: number;
  /** Identificador de la aparición original, estable al adaptar el teclado. */
  sourceId?: string;
  /** Nota del archivo original, solo si fue movida de octava para el teclado del usuario. */
  originalMidi?: number;
}

/** Conjunto de notas que comienzan "al mismo tiempo" y se tocan como una unidad. */
export interface NoteGroup {
  index: number;
  /** Tiempo musical del grupo (inicio de la primera nota), en segundos. */
  time: number;
  /** Alturas MIDI únicas del grupo, ordenadas. */
  midis: number[];
  notes: NoteEvent[];
}

export type EngineState = "idle" | "running" | "waiting" | "paused" | "finished";
export type Timing = "onTime" | "early" | "late" | "missed";
export type RhythmTotals = Record<Timing, number>;

export type EngineEvent =
  | { type: "stateChange"; state: EngineState; previous: EngineState }
  | { type: "waiting"; group: NoteGroup }
  | { type: "groupCompleted"; group: NoteGroup; timing?: Timing; played?: number }
  /** Una tecla del grupo actual se acertó (aún pueden faltar otras del acorde). */
  | { type: "noteMatched"; midi: number; group: NoteGroup }
  | { type: "wrongNote"; midi: number; group: NoteGroup }
  | { type: "chordWindowExpired"; group: NoteGroup; missing: number[] }
  | { type: "loopRestarted" }
  | { type: "finished" };

export interface EngineSnapshot {
  state: EngineState;
  /** Tiempo musical actual en segundos. Fuente única para visuales y audio. */
  time: number;
  groupIndex: number;
  totalGroups: number;
  completedNotes: number;
  totalNotes: number;
  /** Avance de 0 a 1 por notas completadas. */
  progress: number;
  errors: number;
  currentGroup: NoteGroup | null;
  /** Notas del grupo actual que aún faltan por tocar. */
  pendingMidis: number[];
  /** Notas del grupo actual ya acertadas dentro de la ventana. */
  matchedMidis: number[];
  /** Pulsos de la cuenta de entrada que faltan, cuando está activa. */
  countInBeats?: number;
}

export interface EngineOptions {
  /** Límites de la partitura en segundos. Incluyen los silencios y el acompañamiento. */
  passage?: { from: number; to: number };
  /** Avanzar y evaluar por pulso sin detenerse ante cada grupo. */
  rhythm?: boolean;
  /** Tolerancia para agrupar notas del archivo en un mismo acorde (ms). Por defecto 30. */
  groupToleranceMs?: number;
  /** Ventana de acorde en ms (150 por defecto). Infinity conserva los aciertos incluso al pausar. */
  chordWindowMs?: number;
  /** Cuánto antes de llegar a una nota se acepta la pulsación (ms). Por defecto 200. */
  earlyWindowMs?: number;
  /** Segundos de silencio previos a la primera nota que se muestran antes de esperar. Por defecto 2. */
  leadInSec?: number;
  /** Duración musical en segundos de cada uno de los cuatro pulsos de entrada. */
  countInBeatSec?: number;
  /** Repite los grupos de la sesión después del último acorde. */
  repeat?: boolean;
  /** Fuente de tiempo en ms. Por defecto performance.now(). Inyectable para pruebas. */
  now?: () => number;
}
