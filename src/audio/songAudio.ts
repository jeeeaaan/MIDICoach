import { msg } from "../i18n";
import type { EngineState } from "../motor";
import { BackingScheduler } from "./backing";
import type { PlayableNote } from "./backing";
import { PianoSampler, SCREEN_VELOCITY } from "./pianoSampler";
import { defaultBank } from "./pianoCatalog";
import { dryPiano, type PianoMix } from "./pianoEffects";
import type { PianoBank, PianoNote, PianoState, SamplerOptions } from "./pianoSampler";
import { GmSynth, isSampledPiano } from "./synth";
import { ClickOutput, Metronome, type ClickTrack } from "./metronome";

export interface SongAudioOptions {
  /** Carpeta de las muestras de piano. Sin ella solo suena el sintetizador. */
  pianoBaseUrl?: string;
  pianoBank?: PianoBank;
  fallbackBank?: SamplerOptions["fallbackBank"];
  read?: SamplerOptions["read"];
  cached?: SamplerOptions["cached"];
  onMemory?: SamplerOptions["onMemory"];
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
  private pianoNotes: PianoNote[] = [{ midi: 60, time: 0, live: true }];
  private previewTimer?: ReturnType<typeof setTimeout>;
  private previewActive = false;
  private readonly pedals = new Set<number>();
  private mix = dryPiano;
  private position = 0;
  private preparedAt = -Infinity;
  private bank: PianoBank;
  private readonly options: SongAudioOptions;

  constructor(options: SongAudioOptions = {}) {
    this.options = options;
    this.bank = options.pianoBank ?? defaultBank;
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

  private instrument(ctx: AudioContext): GmSynth {
    if (!this.synth) {
      this.synth = new GmSynth(ctx, this.volume);
      this.synth.effects.setMix(this.mix);
      for (const channel of this.pedals) this.synth.effects.pedal(channel, true);
      const { pianoBaseUrl, fetchFn, onPianoState } = this.options;
      if (pianoBaseUrl) {
        this.sampler = new PianoSampler(ctx, {
          baseUrl: pianoBaseUrl, bank: this.bank, fetchFn, onState: onPianoState,
          fallbackBank: this.options.fallbackBank,
          read: this.options.read, cached: this.options.cached, onMemory: this.options.onMemory,
        });
        this.synth.setPiano(this.sampler);
      }
    }
    return this.synth;
  }

  /** Debe llamarse desde un gesto del usuario (clic): los navegadores bloquean el audio sin él. */
  async enable(): Promise<void> {
    const ctx = this.context();
    this.instrument(ctx);
    // La carga no bloquea: hasta que termina, el piano suena con el sintetizador.
    // Es idempotente, y tras un error se reintenta al volver a activar el audio.
    this.preparePiano(true);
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
    this.stopPreview();
    this.synth?.stopAll();
    this.clearPedals();
    this.scheduler = null;
    this.suspendIfUnused();
  }

  private suspendIfUnused() {
    // Con el audio apagado el contexto no debe seguir consumiendo CPU. Se suspende cuando
    // termina el fundido de stopAll (suspender antes dejaría las voces sonando al reanudar).
    const ctx = this.ctx;
    setTimeout(() => {
      if (!this.on && !this.clickOn && !this.previewActive && ctx && ctx.state === "running") void ctx.suspend().catch(() => undefined);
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
  setBacking(notes: PlayableNote[], practiced: PianoNote[] = [], time = 0): void {
    this.backing = notes;
    this.position = time;
    const live = practiced.map(({ midi, time }) => ({ midi, time, live: true }));
    this.pianoNotes = [...notes.filter(n => !n.percussion && isSampledPiano(n.program)), ...live]
      .sort((a, b) => a.time - b.time);
    if (this.on) this.preparePiano(true);
    this.synth?.stopAll();
    this.rebuild();
    this.preload();
  }

  tick(state: EngineState, time: number, ceiling: number | null, rate = 1, counting = false): void {
    // Puede no haber ninguna pista de acompañamiento que silencie el scheduler.
    if (state === "paused" || state === "idle") this.synth?.stopAll();
    this.position = time;
    if (this.on && (time < this.preparedAt || time >= this.preparedAt + 0.25)) this.preparePiano();
    this.scheduler?.tick(counting ? "idle" : state, time, ceiling, rate);
    this.metronome?.tick(state, time, ceiling, rate);
  }

  seek(time: number): void {
    this.synth?.stopAll();
    this.position = time;
    if (this.on) this.preparePiano();
    this.scheduler?.seek(time);
    this.metronome?.seek(time);
  }

  setPianoMix(mix: PianoMix) {
    this.mix = mix;
    this.synth?.effects.setMix(mix);
  }

  setPianoBank(bank: PianoBank) {
    this.bank = bank;
    if (this.on || this.previewActive || this.sampler?.state === "loading") this.preparePiano(true);
  }

  private preparePiano(retry = false) {
    this.preparedAt = this.position;
    void this.sampler?.prepare(this.bank, this.pianoNotes, this.position, retry);
  }

  /** La bienvenida comparte banco, volumen y contexto sin activar la canción. */
  preview(midi: number, midiVelocity?: number, channel?: number): void {
    const ctx = this.context();
    const synth = this.instrument(ctx);
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const velocity = midiVelocity ?? SCREEN_VELOCITY;
    // En la bienvenida no hay partitura. Anticipar también las teclas cercanas.
    this.pianoNotes = [0, -3, 3, -6, 6].map(offset => ({
      midi: midi + offset, time: 0, velocity, live: midiVelocity !== undefined,
    }));
    this.position = 0;
    this.preparePiano();
    const note = { midi, time: 0, duration: 0.45, velocity, program: 0, percussion: false };
    this.previewActive = true;
    clearTimeout(this.previewTimer);
    if (channel !== undefined) synth.playKey(note, channel);
    else {
      synth.playNote(ctx.currentTime, note);
      this.previewTimer = setTimeout(() => this.stopPreview(), 1000);
    }
  }

  stopPreview(): void {
    if (!this.previewActive) return;
    this.previewActive = false;
    clearTimeout(this.previewTimer);
    this.previewTimer = undefined;
    this.synth?.stopAll();
    this.suspendIfUnused();
  }

  /** Las teclas con canal esperan la liberación física. Los avisos conservan su duración. */
  playUser(note: PlayableNote, channel?: number): void {
    if (!this.on || !this.synth || !this.ctx) return;
    if (channel === undefined) this.synth.playNote(this.ctx.currentTime, note);
    else this.synth.playKey(note, channel);
  }

  releaseKey(channel: number, midi: number): void {
    this.synth?.releaseKey(channel, midi, this.pedals.has(channel));
    this.finishPreviewIfQuiet();
  }

  setSustain(channel: number, down: boolean): void {
    this.synth?.effects.pedal(channel, down);
    if (down) this.pedals.add(channel);
    else {
      this.pedals.delete(channel);
      this.synth?.releasePedal(channel);
      this.finishPreviewIfQuiet();
    }
  }

  private finishPreviewIfQuiet() {
    if (!this.previewActive || this.synth?.hasHeldVoices) return;
    clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => this.stopPreview(), 350);
  }

  private clearPedals() {
    for (const channel of this.pedals) this.synth?.effects.pedal(channel, false);
    this.pedals.clear();
  }

  disconnectInput(): void {
    this.clearPedals();
    this.synth?.stopKeys();
    this.finishPreviewIfQuiet();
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
      stopAll: () => synth.stopScheduled(),
    });
  }
}
