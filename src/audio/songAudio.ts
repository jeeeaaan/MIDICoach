import { msg } from "../i18n";
import type { EngineState } from "../motor";
import { BackingScheduler } from "./backing";
import type { PlayableNote } from "./backing";
import { PianoSampler } from "./pianoSampler";
import type { PianoState } from "./pianoSampler";
import { GmSynth } from "./synth";
import { ClickOutput, Metronome, type ClickTrack } from "./metronome";

export interface SongAudioOptions {
  /** Carpeta de las muestras de piano. Sin ella solo suena el sintetizador. */
  pianoBaseUrl?: string;
  /** Inyectable para pruebas. */
  fetchFn?: (url: string) => Promise<Response>;
  /** Avisa de la carga del piano de muestras (para mostrarlo en la interfaz). */
  onPianoState?: (state: PianoState, message: string) => void;
}

/**
 * Audio de la canción durante la práctica:
 *  - el acompañamiento (pistas que NO practicas y la batería) suena siguiendo el reloj
 *    del motor, así que se detiene cuando la canción espera tu nota;
 *  - las notas que tocas bien suenan con el instrumento de tu pista.
 */
const SUSPEND_DELAY_MS = 250;

export class SongAudio {
  private ctx: AudioContext | null = null;
  private synth: GmSynth | null = null;
  private scheduler: BackingScheduler | null = null;
  private backing: PlayableNote[] = [];
  private volume = 0.7;
  private on = false;
  private seq = 0;
  private clickOutput: ClickOutput | null = null;
  private clickTrack: ClickTrack | null = null;
  private metronome: Metronome | null = null;
  private clickVolume = 0.5;
  private clickOn = false;
  /** Instrumentos que se usarán en la práctica (acompañamiento y pistas del usuario). */
  private userPrograms = new Set<number>();
  private sampler: PianoSampler | null = null;
  private readonly options: SongAudioOptions;

  constructor(options: SongAudioOptions = {}) {
    this.options = options;
  }

  /** Estado del piano de muestras ("idle" si no está configurado o aún no se activó el audio). */
  get pianoState(): PianoState {
    return this.sampler?.state ?? "idle";
  }

  static supported(): boolean {
    return typeof AudioContext !== "undefined";
  }

  get enabled(): boolean {
    return this.on;
  }

  private context(): AudioContext {
    if (!SongAudio.supported()) throw new Error(msg("Web Audio no disponible"));
    return this.ctx ??= new AudioContext({ latencyHint: "interactive" });
  }

  /** Debe llamarse desde un gesto del usuario (clic): los navegadores bloquean el audio sin él. */
  async enable(): Promise<void> {
    const ctx = this.context();
    if (!this.synth) {
      this.synth = new GmSynth(ctx, this.volume);
      const { pianoBaseUrl, fetchFn, onPianoState } = this.options;
      if (pianoBaseUrl) {
        this.sampler = new PianoSampler(ctx, { baseUrl: pianoBaseUrl, fetchFn, onState: onPianoState });
        this.synth.setPiano(this.sampler);
      }
    }
    // La carga no bloquea: hasta que termina, el piano suena con el sintetizador.
    // Es idempotente, y tras un error se reintenta al volver a activar el audio.
    void this.sampler?.load();
    const seq = ++this.seq;
    await ctx.resume();
    // Si se desactivó (o se volvió a activar) mientras esperaba, esta llamada ya no vale.
    if (seq !== this.seq) return;
    this.on = true;
    this.rebuild();
    this.preload();
  }

  /** Instrumentos de las pistas que toca el usuario: se precargan para que su primera nota no se retrase. */
  setUserPrograms(programs: Iterable<number>): void {
    this.userPrograms = new Set(programs);
    this.preload();
  }

  disable(): void {
    this.seq++;
    this.on = false;
    this.synth?.stopAll();
    this.scheduler = null;
    this.suspendIfUnused();
  }

  private suspendIfUnused() {
    // Con el audio apagado el contexto no debe seguir consumiendo CPU. Se suspende cuando
    // termina el fundido de stopAll (suspender antes dejaría las voces sonando al reanudar).
    const ctx = this.ctx;
    setTimeout(() => {
      if (!this.on && !this.clickOn && ctx && ctx.state === "running") void ctx.suspend().catch(() => undefined);
    }, SUSPEND_DELAY_MS);
  }

  /** Reanuda el contexto si el navegador lo suspendió; llamar desde clics de la interfaz. */
  unlock(): void {
    if ((this.on || this.clickOn) && this.ctx?.state === "suspended") void this.ctx.resume();
  }

  setClickTrack(track: ClickTrack | null): void {
    this.clickOutput?.stop();
    this.clickTrack = track;
    this.metronome = this.clickOn && track && this.clickOutput ? new Metronome(track, this.clickOutput) : null;
  }

  async setMetronome(enabled: boolean): Promise<void> {
    this.clickOn = enabled;
    if (!enabled) {
      this.setClickTrack(this.clickTrack);
      this.suspendIfUnused();
      return;
    }
    const ctx = this.context();
    this.clickOutput ??= new ClickOutput(ctx, this.clickVolume);
    this.setClickTrack(this.clickTrack);
    await ctx.resume();
  }

  setClickVolume(volume: number): void {
    this.clickVolume = volume;
    this.clickOutput?.setVolume(volume);
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.synth?.setVolume(volume);
  }

  /** Acompañamiento de la canción actual (cambia al elegir otra pista o cargar otro archivo). */
  setBacking(notes: PlayableNote[]): void {
    this.backing = notes;
    this.synth?.stopAll();
    this.rebuild();
    this.preload();
  }

  tick(state: EngineState, time: number, ceiling: number | null, rate = 1, counting = false): void {
    this.scheduler?.tick(counting ? "idle" : state, time, ceiling, rate);
    this.metronome?.tick(state, time, ceiling, rate);
  }

  seek(time: number): void {
    this.scheduler?.seek(time);
    this.metronome?.seek(time);
  }

  /** Suena de inmediato una nota que el usuario tocó correctamente. */
  playUser(note: PlayableNote): void {
    if (!this.on || !this.synth || !this.ctx) return;
    this.synth.playNote(this.ctx.currentTime, note);
  }

  /** Calienta el sintetizador con todos los instrumentos de la canción (no repite lo ya calentado). */
  private preload(): void {
    if (!this.on || !this.synth) return;
    const programs = new Set(this.userPrograms);
    let percussion = false;
    for (const n of this.backing) {
      if (n.percussion) percussion = true;
      else programs.add(n.program);
    }
    this.synth.preload(programs, percussion);
  }

  private rebuild(): void {
    const { ctx, synth } = this;
    if (!this.on || !ctx || !synth) {
      this.scheduler = null;
      return;
    }
    this.scheduler = new BackingScheduler(this.backing, {
      play: (note, delay) => synth.playNote(ctx.currentTime + delay, note),
      stopAll: () => synth.stopAll(),
    });
  }
}
