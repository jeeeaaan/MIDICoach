interface Meter {
  ticks: number;
  timeSignature: number[];
  /** Pulsos que faltan al comienzo de una anacrusa. */
  beatOffset?: number;
}

interface Tempo {
  ticks: number;
  bpm: number;
}

interface Segment {
  ticks: number;
  secondsPerTick: number;
  time: number;
  seconds: number;
  beat: number;
  numerator: number;
}

export interface Pulse {
  time: number;
  accent: boolean;
}

const EPS = 1e-8;

/** Cada segmento conserva la fase del compás aunque el tempo cambie entre dos pulsos. */
export class BeatMap {
  private readonly segments: Segment[] = [];

  constructor(ppq: number, tempos: readonly Tempo[], meters: readonly Meter[]) {
    const changes = new Map<number, { bpm?: number; signature?: number[]; beatOffset?: number }>([[0, {}]]);
    for (const { ticks, bpm } of tempos) {
      if (Number.isFinite(bpm) && bpm > 0) changes.set(ticks, { ...changes.get(ticks), bpm });
    }
    for (const { ticks, timeSignature, beatOffset } of meters) {
      const [n, d] = timeSignature;
      if (Number.isInteger(n) && n > 0 && Number.isInteger(d) && d > 0) {
        changes.set(ticks, { ...changes.get(ticks), signature: timeSignature, beatOffset });
      }
    }
    let bpm = 120;
    let numerator = 4;
    let denominator = 4;
    let barStart = 0;
    let previous = 0;
    let time = 0;
    for (const [ticks, change] of [...changes].sort(([a], [b]) => a - b)) {
      time += (ticks - previous) / ppq * 60 / bpm;
      previous = ticks;
      if (change.bpm) bpm = change.bpm;
      if (change.signature) {
        [numerator, denominator] = change.signature;
        barStart = ticks - (change.beatOffset ?? 0) * ppq * 4 / denominator;
      }
      this.segments.push({
        ticks, secondsPerTick: 60 / bpm / ppq,
        time, seconds: 60 / bpm * 4 / denominator, numerator,
        beat: (ticks - barStart) / ppq * denominator / 4,
      });
    }
  }

  /** Usa los mismos cambios de tempo que el metrónomo para ambos extremos de cada nota. */
  secondsAtTick(ticks: number) {
    let lo = 0, hi = this.segments.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.segments[mid].ticks <= ticks) lo = mid;
      else hi = mid;
    }
    const s = this.segments[lo];
    return s.time + (ticks - s.ticks) * s.secondsPerTick;
  }

  private indexAt(time: number) {
    let lo = 0;
    let hi = this.segments.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.segments[mid].time <= time + EPS) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  beatSecondsAt(time: number) {
    return this.segments[this.indexAt(time)].seconds;
  }

  /** Solo calcula los pulsos de la ventana de audio, incluso al saltar en un MIDI largo. */
  between(from: number, to: number): Pulse[] {
    const pulses: Pulse[] = [];
    for (let i = this.indexAt(from); i < this.segments.length; i++) {
      const s = this.segments[i];
      if (s.time > to + EPS) break;
      const end = this.segments[i + 1]?.time ?? Infinity;
      // Evita programar miles de clics simultáneos por un tempo o denominador corrupto.
      if (s.seconds < 0.01 || !Number.isFinite(s.seconds)) continue;
      const start = Math.max(from, s.time);
      let beat = Math.ceil(s.beat + (start - s.time) / s.seconds - EPS);
      for (; Number.isSafeInteger(beat); beat++) {
        const time = s.time + (beat - s.beat) * s.seconds;
        if (time > to + EPS || time >= end - EPS) break;
        pulses.push({ time, accent: beat % s.numerator === 0 });
      }
    }
    return pulses;
  }
}
