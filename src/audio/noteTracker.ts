import { centsFrom, freqToMidi } from "./pitch";
import type { PitchEstimate } from "./pitch";

export interface TrackerOptions {
  /** Volumen mínimo (rms, 0 a 1) para considerar que suena algo. */
  minRms: number;
  /** Claridad mínima de YIN (0 a 1) para fiarse de la frecuencia. */
  minClarity: number;
  /** Desafinación máxima respecto a la nota más cercana, en cents (máx. útil: 50). */
  toleranceCents: number;
  /** Fotogramas consecutivos con la misma nota para darla por estable. */
  stableFrames: number;
  /** Subida de volumen entre fotogramas que indica una nueva pulsación. */
  onsetRatio: number;
  /** Tiempo tras una pulsación durante el que se acepta una nota estable (ms). */
  armWindowMs: number;
}

export const DEFAULT_TRACKER_OPTIONS: TrackerOptions = {
  minRms: 0.01,
  minClarity: 0.85,
  toleranceCents: 35,
  stableFrames: 3,
  onsetRatio: 1.6,
  armWindowMs: 450,
};

export interface TrackerFrame {
  rms: number;
  /** Estimación de tono, o null si no se calculó (silencio) o no hubo resultado. */
  pitch: PitchEstimate | null;
}

export interface TrackerResult {
  /** Nota MIDI confirmada en este fotograma (una sola vez por pulsación), o null. */
  emit: number | null;
  /** Nota que suena ahora según el último fotograma fiable, solo para mostrar. */
  detected: number | null;
}

// Una cuarta cubre el movimiento melódico cercano y excluye saltos de quinta y octava
// que pueden aparecer al decaer una sola tecla. Para saltos mayores se exige otro ataque.
const MAX_LEGATO_SEMITONES = 5;

/**
 * Convierte una secuencia de fotogramas de audio en pulsaciones discretas de nota.
 * No depende del navegador, así que se prueba con fotogramas simulados.
 *
 *  - Silencio, baja claridad o desafinación excesiva: el fotograma se descarta.
 *  - Una nota se confirma tras `stableFrames` fotogramas seguidos con el mismo número MIDI.
 *  - Un ataque permite cualquier intervalo o repetición. Dentro de un sonido continuo,
 *    un cambio estable a una tecla cercana también permite avanzar.
 */
export class NoteTracker {
  readonly options: TrackerOptions;
  private lastRms = 0;
  private peak = 0;
  private valley = 0;
  private confirmedAt = -Infinity;
  private armedUntil = -Infinity;
  private candidate: number | null = null;
  private lastConfirmed: number | null = null;
  private count = 0;

  constructor(options: Partial<TrackerOptions> = {}) {
    this.options = { ...DEFAULT_TRACKER_OPTIONS, ...options };
  }

  reset(): void {
    this.peak = 0;
    this.valley = 0;
    this.confirmedAt = -Infinity;
    this.lastConfirmed = null;
    this.lastRms = 0;
    this.armedUntil = -Infinity;
    this.candidate = null;
    this.count = 0;
  }

  process(frame: TrackerFrame, nowMs: number): TrackerResult {
    const o = this.options;
    const loud = frame.rms >= o.minRms;
    // Una segunda pulsación puede subir gradualmente durante varios fotogramas.
    const rebound = this.lastConfirmed !== null && this.valley < this.peak * 0.55 &&
      frame.rms > this.valley * o.onsetRatio && nowMs - this.confirmedAt >= 100;
    const onset = loud && (this.lastRms < o.minRms || frame.rms > this.lastRms * o.onsetRatio || rebound);
    this.lastRms = frame.rms;

    if (!loud) {
      this.lastConfirmed = null;
      this.candidate = null;
      this.count = 0;
      return { emit: null, detected: null };
    }
    if (onset) {
      this.peak = frame.rms;
      this.lastConfirmed = null;
      this.armedUntil = nowMs + o.armWindowMs;
      this.candidate = null;
      this.count = 0;
    }
    if (frame.rms > this.peak) {
      this.peak = frame.rms;
      this.valley = frame.rms;
    } else {
      this.valley = Math.min(this.valley, frame.rms);
    }

    const p = frame.pitch;
    if (!p || !(p.freq > 0) || p.clarity < o.minClarity) {
      this.candidate = null;
      this.count = 0;
      return { emit: null, detected: null };
    }
    const midi = freqToMidi(p.freq);
    if (Math.abs(centsFrom(p.freq, midi)) > o.toleranceCents) {
      this.candidate = null;
      this.count = 0;
      return { emit: null, detected: null };
    }

    if (this.candidate === midi) this.count++;
    else {
      this.candidate = midi;
      this.count = 1;
    }
    const interval = this.lastConfirmed === null ? Infinity : Math.abs(midi - this.lastConfirmed);
    const legato = interval > 0 && interval <= MAX_LEGATO_SEMITONES;
    if ((nowMs <= this.armedUntil || legato) && this.count >= o.stableFrames) {
      this.lastConfirmed = midi;
      this.confirmedAt = nowMs;
      this.valley = frame.rms;
      this.armedUntil = -Infinity;
      return { emit: midi, detected: midi };
    }
    return { emit: null, detected: midi };
  }
}
