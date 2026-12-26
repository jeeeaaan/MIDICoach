import { groupNotes } from "./chords";
import { PausableClock } from "./clock";
import { RhythmJudge } from "./rhythm";
import type {
  EngineEvent,
  EngineOptions,
  EngineSnapshot,
  EngineState,
  NoteEvent,
  NoteGroup,
} from "./types";

type Listener = (event: EngineEvent) => void;
const REPEAT_TAIL_SEC = 0.5;
export const COUNT_IN_BEATS = 4;
const RHYTHM_LEAD_SEC = 1;

/**
 * Motor de práctica. Por defecto espera la nota. En Ritmo el reloj avanza sin techo.
 *
 * Uso típico en la interfaz:
 *   - llamar `update()` en cada frame (requestAnimationFrame);
 *   - llamar `noteOn(midi, event.timeStamp)` desde la Web MIDI API;
 *   - leer `getSnapshot().time` para dibujar notas y sincronizar audio.
 *
 * En la práctica habitual el techo es el tiempo de la nota pendiente, de
 * modo que el congelamiento es exacto y no depende de la frecuencia de `update()`.
 */
export class PracticeEngine {
  readonly groups: NoteGroup[];
  readonly totalNotes: number;

  private readonly clock: PausableClock;
  private readonly now: () => number;
  private readonly chordWindowMs: number;
  private readonly earlyWindowMs: number;
  private readonly leadInSec: number;
  private readonly countInBeatSec: number;
  private readonly repeat: boolean;
  private readonly passage?: EngineOptions["passage"];
  private readonly rhythm?: RhythmJudge;
  private readonly listeners = new Set<Listener>();

  private state: EngineState = "idle";
  private stateBeforePause: "running" | "waiting" = "running";
  private index = 0;
  private completedNotes = 0;
  private errors = 0;
  /** midi -> marca de tiempo (ms) de la pulsación acertada del grupo actual. */
  private matched = new Map<number, number>();
  private chordStart: number | null = null;
  private sequentialChord = false;
  private playingTail = false;
  private rate = 1;

  constructor(notes: readonly NoteEvent[], options: EngineOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.chordWindowMs = options.chordWindowMs ?? 150;
    this.earlyWindowMs = options.earlyWindowMs ?? 200;
    this.leadInSec = options.leadInSec ?? 2;
    const beat = options.countInBeatSec ?? 0;
    this.countInBeatSec = Number.isFinite(beat) && beat > 0 ? beat : 0;
    this.repeat = options.repeat ?? false;
    this.passage = options.passage;
    if (options.rhythm) this.rhythm = new RhythmJudge();
    this.groups = groupNotes(notes, (options.groupToleranceMs ?? 30) / 1000);
    this.totalNotes = this.groups.reduce((sum, g) => sum + g.notes.length, 0);
    this.clock = new PausableClock(this.now);
    this.arm();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setRate(rate: number): void {
    if (!Number.isFinite(rate) || rate <= 0 || rate === this.rate) return;
    if (this.rhythm) {
      this.update();
      this.rhythm.changingRate(this.groups, this.index, this.clock.getTime(), this.rate);
    }
    this.clock.setRate(rate);
    this.rate = rate;
  }

  setSequentialChord(enabled: boolean): void {
    if (this.sequentialChord === enabled) return;
    this.clearChord();
    this.sequentialChord = enabled;
  }

  // ---- Controles de sesión (RF-07) ----

  /** Sitúa un motor nuevo en el siguiente grupo tocable, sin emitir aciertos ni pausas. */
  restorePaused(time: number, errors: number): boolean {
    if (this.state !== "idle" || !this.groups.length || !Number.isFinite(time)) return false;
    const index = this.groups.findIndex(group => group.time >= time - 1e-9);
    this.index = index < 0 ? this.groups.length - 1 : index;
    this.completedNotes = this.groups.slice(0, this.index).reduce((n, g) => n + g.notes.length, 0);
    this.errors = errors;
    const target = this.groups[this.index].time;
    this.clock.setCeiling(this.rhythm ? Infinity : target);
    const lead = this.index === 0 && this.countInBeatSec ? COUNT_IN_BEATS * this.countInBeatSec : RHYTHM_LEAD_SEC;
    this.clock.seek(this.rhythm ? target - lead : target);
    this.stateBeforePause = this.rhythm ? "running" : "waiting";
    this.state = "paused";
    return true;
  }

  start(): void {
    if (this.state !== "idle") return;
    if (this.groups.length === 0) {
      this.setState("finished");
      this.emit({ type: "finished" });
      return;
    }
    this.clock.start();
    this.setState("running");
    this.update();
  }

  pause(): void {
    if (this.rhythm) this.update();
    if (this.state !== "running" && this.state !== "waiting") return;
    this.stateBeforePause = this.state;
    this.clock.pause();
    // Una ventana ilimitada permite continuar el acorde después de consultar la partitura.
    if (this.chordWindowMs !== Infinity) this.clearChord();
    this.setState("paused");
  }

  resume(): void {
    if (this.state !== "paused") return;
    this.clock.start();
    this.setState(this.stateBeforePause);
    this.update();
  }

  /** Vuelve a la primera nota y descarta el progreso y los errores. */
  reset(): void {
    this.clock.reset();
    this.resetProgress();
    this.setState("idle");
  }

  // ---- Bucle y entrada ----

  /** Llamar en cada frame. Detecta la llegada a la nota pendiente y expira ventanas de acorde. */
  update(): void {
    if (this.rhythm) {
      if (this.state === "running") this.updateRhythm(this.clock.getTime());
      return;
    }
    if (this.state === "running" && this.clock.atCeiling()) {
      if (this.playingTail) {
        if (!this.repeat) return this.finish();
        this.resetProgress();
        this.emit({ type: "loopRestarted" });
        if (!this.clock.atCeiling()) return;
      }
      this.setState("waiting");
      const group = this.groups[this.index];
      if (group) this.emit({ type: "waiting", group });
    }
    if (this.state === "running" || this.state === "waiting") {
      this.expireChordWindow(this.now());
    }
  }

  /** El micrófono y el teclado comparten la misma ventana de entrada. */
  acceptingGroup(): NoteGroup | null {
    if (this.state !== "running" && this.state !== "waiting") return null;
    const group = this.groups[this.index];
    if (!group || this.playingTail) return null;
    const time = this.clock.getTime();
    if (this.countInRemaining(time) > 0) return null;
    const msToGroup = (group.time - time) * 1000 / this.rate;
    return msToGroup <= this.earlyWindowMs ? group : null;
  }

  /** Registra una tecla presionada. `timestamp` en ms, mismo origen que `now` (performance.now). */
  noteOn(midi: number, timestamp: number = this.now()): void {
    if (this.rhythm) {
      if (this.state !== "running") return;
      // MIDI y PointerEvent comparten el origen temporal de performance.now().
      const delay = Math.max(0, this.now() - timestamp);
      const time = this.clock.getTime() - delay * this.rate / 1000;
      if (this.countInRemaining(time) || this.playingTail) return;
      const hit = this.rhythm.press(this.groups, this.index, midi, time, this.rate);
      if (hit) {
        if (hit.type === "wrongNote") this.errors++;
        this.emit(hit);
      }
      this.update();
      return;
    }
    if (this.playingTail) return;
    this.update();
    const group = this.acceptingGroup();
    if (!group) return;

    this.expireChordWindow(timestamp);

    if (group.midis.includes(midi)) {
      if (!this.matched.has(midi)) {
        this.matched.set(midi, timestamp);
        if (this.chordStart === null) this.chordStart = timestamp;
        this.emit({ type: "noteMatched", midi, group });
      }
      if (this.matched.size === group.midis.length) this.completeGroup(group);
    } else {
      this.errors++;
      this.emit({ type: "wrongNote", midi, group });
    }
  }

  // ---- Consulta ----

  getSnapshot(): EngineSnapshot {
    const group = this.groups[this.index] ?? null;
    const matchedMidis = this.rhythm?.matched(this.index) ?? [...this.matched.keys()].sort((a, b) => a - b);
    const time = this.clock.getTime();
    const countInBeats = this.state === "idle" ? 0 : this.countInRemaining(time);
    return {
      state: this.state,
      time,
      groupIndex: this.index,
      totalGroups: this.groups.length,
      completedNotes: this.completedNotes,
      totalNotes: this.totalNotes,
      progress: this.totalNotes === 0 ? 1 : this.completedNotes / this.totalNotes,
      errors: this.errors,
      currentGroup: group,
      pendingMidis: group ? group.midis.filter((m) => !matchedMidis.includes(m)) : [],
      matchedMidis,
      ...(countInBeats > 0 ? { countInBeats } : {}),
    };
  }

  /** Próximos grupos, para dibujar las notas que se acercan. */
  getUpcoming(count: number): NoteGroup[] {
    return this.groups.slice(this.index, this.index + count);
  }

  // ---- Internos ----

  private updateRhythm(time: number): void {
    if (!this.rhythm) return;
    if (this.playingTail) {
      if (time < this.endTime()) return;
      if (!this.repeat) return this.finish();
      this.resetProgress();
      this.emit({ type: "loopRestarted" });
      return;
    }
    // Un frame tardío puede cerrar varios grupos. No se mueve el reloj al evaluarlos.
    while (this.index < this.groups.length) {
      const group = this.groups[this.index];
      const result = this.rhythm.evaluate(group, time, this.rate);
      if (!result) return;
      if (result.timing !== "onTime") this.errors++;
      this.completedNotes += group.notes.length;
      this.index++;
      this.emit({ type: "groupCompleted", group, ...result });
    }
    if (this.repeat || (this.passage && time < this.endTime())) this.playingTail = true;
    else this.finish();
  }

  private endTime() {
    return this.passage?.to ?? this.groups[this.groups.length - 1].time + REPEAT_TAIL_SEC;
  }

  private finish() {
    this.clock.pause();
    this.setState("finished");
    this.emit({ type: "finished" });
  }

  private resetProgress(): void {
    this.index = 0;
    this.completedNotes = 0;
    this.errors = 0;
    this.playingTail = false;
    this.rhythm?.reset();
    this.clearChord();
    this.arm();
  }

  private arm(): void {
    const first = this.groups[0];
    // Evita esperar un silencio largo antes de la primera nota.
    let start = first ? Math.max(0, first.time - this.leadInSec) : 0;
    if (this.passage) start = this.passage.from;
    const entry = this.passage?.from ?? first?.time ?? 0;
    if (first && this.rhythm) start = entry - RHYTHM_LEAD_SEC;
    if (first && this.countInBeatSec > 0) start = entry - COUNT_IN_BEATS * this.countInBeatSec;
    this.clock.seek(start);
    this.clock.setCeiling(first && !this.rhythm ? first.time : Infinity);
  }

  private countInRemaining(time: number): number {
    const first = this.groups[0];
    if (!first || this.index !== 0 || this.countInBeatSec === 0) return 0;
    const entry = this.passage?.from ?? first.time;
    return Math.max(0, Math.min(COUNT_IN_BEATS, Math.ceil((entry - time) / this.countInBeatSec - 1e-9)));
  }

  private completeGroup(group: NoteGroup): void {
    this.completedNotes += group.notes.length;
    this.clearChord();
    this.index++;
    this.emit({ type: "groupCompleted", group });

    const next = this.groups[this.index];
    if (!next) {
      if (this.repeat || this.passage) {
        this.playingTail = true;
        this.clock.setCeiling(this.endTime());
        this.setState("running");
        return;
      }
      this.finish();
      return;
    }
    // Re-ancla en el punto exacto de la nota y libera hasta la siguiente.
    this.clock.setCeiling(next.time);
    if (this.state === "waiting") this.setState("running");
  }

  private expireChordWindow(at: number): void {
    if (this.sequentialChord || this.chordStart === null || at - this.chordStart <= this.chordWindowMs) return;
    const group = this.groups[this.index];
    const missing = group ? group.midis.filter((m) => !this.matched.has(m)) : [];
    this.clearChord();
    if (group) this.emit({ type: "chordWindowExpired", group, missing });
  }

  private clearChord(): void {
    this.matched.clear();
    this.chordStart = null;
  }

  private setState(next: EngineState): void {
    if (next === this.state) return;
    const previous = this.state;
    this.state = next;
    this.emit({ type: "stateChange", state: next, previous });
  }

  private emit(event: EngineEvent): void {
    for (const l of this.listeners) l(event);
  }
}
