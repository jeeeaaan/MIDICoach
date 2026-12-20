import type { BeatMap } from "../motor/beatMap";
import { COUNT_IN_BEATS } from "../motor/engine";
import type { EngineState } from "../motor/types";
import { LOOKAHEAD_SEC } from "./backing";

export interface ClickSink {
  play(accent: boolean, delaySec: number): void;
  stop(): void;
}

export interface ClickTrack {
  beats: BeatMap;
  from: number;
  to: number;
  countInBeatSec?: number;
}

const EPS = 1e-6;

/** Programa solo el futuro inmediato del reloj musical. No usa un temporizador propio. */
export class Metronome {
  private readonly sink: ClickSink;
  private readonly track: ClickTrack;
  private through = -Infinity;
  private lastTime = -Infinity;
  private rate = 1;
  private state: EngineState = "idle";

  constructor(track: ClickTrack, sink: ClickSink) {
    this.track = track;
    this.sink = sink;
  }

  seek(time: number) {
    this.sink.stop();
    this.lastTime = time;
    this.through = time - 2 * EPS;
  }

  tick(state: EngineState, time: number, ceiling: number | null, rate: number) {
    const previous = this.state;
    this.state = state;
    if (time < this.lastTime - EPS) this.seek(time);
    this.lastTime = time;
    if (state === "idle" || state === "finished") {
      if (previous !== state) this.sink.stop();
      this.through = -Infinity;
      return;
    }
    if (state === "paused" || rate !== this.rate) {
      if (previous === "running") this.sink.stop();
      // Los pulsos futuros cancelados se volverán a programar con la nueva posición o velocidad.
      this.through = Math.min(this.through, time);
      this.rate = rate;
      if (state === "paused") return;
    }
    if (state === "waiting") {
      // Al llegar al techo puede sonar el clic de esa nota, nunca el siguiente.
      this.through = time;
      return;
    }
    const { beats, from, to, countInBeatSec } = this.track;
    const start = Math.max(time - 0.05 * rate, this.through);
    const end = Math.min(time + LOOKAHEAD_SEC * rate, ceiling ?? Infinity, to);
    if (end <= this.through + EPS) return;
    const schedule = (at: number, accent: boolean) => {
      if (at > this.through + EPS && at >= start - EPS && at <= end + EPS) {
        this.sink.play(accent, Math.max(0, (at - time) / rate));
      }
    };
    if (countInBeatSec && start < from) {
      for (let i = COUNT_IN_BEATS; i > 0; i--) schedule(from - i * countInBeatSec, i === COUNT_IN_BEATS);
    }
    if (end >= from - EPS) {
      for (const beat of beats.between(Math.max(start, from), end)) schedule(beat.time, beat.accent);
    }
    this.through = end;
  }
}

/** El clic tiene su propia salida de volumen y no necesita muestras ni instrumentos MIDI. */
export class ClickOutput implements ClickSink {
  private readonly ctx: AudioContext;
  private readonly gain: GainNode;
  private readonly voices = new Set<OscillatorNode>();

  constructor(ctx: AudioContext, volume: number) {
    this.ctx = ctx;
    this.gain = ctx.createGain();
    this.gain.gain.value = volume;
    this.gain.connect(ctx.destination);
  }

  setVolume(volume: number) {
    this.gain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.005);
  }

  play(accent: boolean, delaySec: number) {
    const at = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    osc.frequency.value = accent ? 1600 : 1000;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(accent ? 0.45 : 0.3, at + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
    osc.connect(envelope);
    envelope.connect(this.gain);
    this.voices.add(osc);
    osc.onended = () => {
      this.voices.delete(osc);
      osc.disconnect();
      envelope.disconnect();
    };
    osc.start(at);
    osc.stop(at + 0.05);
  }

  stop() {
    for (const osc of this.voices) osc.stop();
    this.voices.clear();
  }
}
