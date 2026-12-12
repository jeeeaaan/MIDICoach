import { NoteTracker } from "./noteTracker";
import type { TrackerOptions } from "./noteTracker";
import { detectPitch, freqToMidi, rms } from "./pitch";
import { matchesChord, octaveBalance } from "./chordDetector";

export type MicState = "off" | "starting" | "listening" | "calibrating" | "error";

export interface MicHandlers {
  /** Una pulsación confirmada (número MIDI). */
  onNote(midi: number): void;
  onState(state: MicState, message: string): void;
  /** Nota o acorde detectado para la pantalla. Sin señal se envía null. */
  onDetected(midi: number | null, chord?: readonly number[]): void;
  expectedChord?(): readonly number[] | null;
  onChord?(midis: readonly number[]): void;
}

/** Dependencias del navegador, inyectables para pruebas. */
export interface MicEnv {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  createContext(): AudioContext;
}

const browserEnv = (): MicEnv => ({
  getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
  createContext: () => new AudioContext({ latencyHint: "interactive" }),
});

/** Cada cuántos ms se analiza el audio (≈ 25 veces por segundo). */
const FRAME_MS = 40;

/** Errores de getUserMedia traducidos a mensajes comprensibles. */
export function describeMicError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "No se obtuvo permiso para usar el micrófono. Permítelo en el navegador para usar este modo.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No se encontró ningún micrófono. Conecta uno y vuelve a intentarlo.";
    case "NotReadableError":
    case "AbortError":
      return "No se pudo abrir el micrófono: puede que otro programa lo esté usando.";
    default:
      return "No se pudo iniciar el micrófono.";
  }
}

/**
 * Captura el micrófono, estima la nota con YIN y avisa de cada pulsación.
 * El audio nunca se conecta a la salida (no hay eco) y `stop()` libera pistas y contexto.
 */
export class MicInput {
  private readonly handlers: MicHandlers;
  private readonly env: MicEnv | null;
  private readonly tracker: NoteTracker;
  private token = 0;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastDetected: number | readonly number[] | null = null;
  private starting = false;
  private calibration: { levels: number[]; floor?: number; attempts: number; midi: number | null; tone: number[] } | null = null;
  private readonly initialMinRms: number;
  private target: readonly number[] | null = null;
  private matchingFrames = 0;
  private heldChordLevel = 0;
  private readonly octaveReferences = new Map<number, number>();

  constructor(handlers: MicHandlers, options: Partial<TrackerOptions> = {}, env?: MicEnv) {
    this.handlers = handlers;
    this.env = env ?? null;
    this.tracker = new NoteTracker(options);
    this.initialMinRms = this.tracker.options.minRms;
  }

  static supported(): boolean {
    return (
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function" &&
      typeof AudioContext !== "undefined"
    );
  }

  get active(): boolean {
    return this.stream !== null;
  }

  setToleranceCents(cents: number): void {
    this.tracker.options.toleranceCents = Math.min(50, Math.max(5, cents));
  }

  get calibrating(): boolean {
    return this.calibration !== null;
  }

  calibrate(): void {
    if (this.timer === null || this.calibrating) return;
    this.calibration = { levels: [], attempts: 0, midi: null, tone: [] };
    this.setDetected(null);
    this.resetChord();
    this.tracker.reset();
    this.handlers.onState("calibrating", "Guarda silencio durante dos segundos.");
  }

  cancelCalibration(): void {
    if (this.calibrating) this.finishCalibration("Calibración cancelada. Micrófono escuchando.");
  }

  private finishCalibration(message: string): void {
    this.calibration = null;
    this.tracker.reset();
    this.handlers.onState("listening", message);
  }

  private measureSensitivity(level: number, buf: Float32Array, sampleRate: number): void {
    const measurement = this.calibration!;
    if (measurement.floor === undefined) {
      measurement.levels.push(level);
      if (measurement.levels.length >= 2000 / FRAME_MS) {
        measurement.levels.sort((a, b) => a - b);
        // El percentil 90 descarta picos aislados durante la medición del ambiente.
        measurement.floor = Math.max(0.0005, measurement.levels[Math.floor(measurement.levels.length * 0.9)]);
        this.handlers.onState("calibrating", "Toca una nota suave y mantenla un momento.");
      }
      return;
    }
    measurement.attempts++;
    const pitch = level >= 2 * measurement.floor ? detectPitch(buf, sampleRate) : null;
    const midi = pitch && pitch.clarity >= this.tracker.options.minClarity ? freqToMidi(pitch.freq) : null;
    if (midi !== measurement.midi || midi === null) measurement.tone.length = 0;
    measurement.midi = midi;
    if (midi !== null) measurement.tone.push(level);
    if (measurement.tone.length >= 5) {
      const softLevel = Math.min(...measurement.tone);
      this.tracker.options.minRms = Math.sqrt(measurement.floor * softLevel);
      this.finishCalibration("Sensibilidad ajustada. Micrófono escuchando.");
    } else if (measurement.attempts >= 6000 / FRAME_MS) {
      this.finishCalibration("La nota no se distinguió del ambiente. Acerca el micrófono y vuelve a calibrar.");
    }
  }

  /** Debe llamarse desde un gesto del usuario. Pide el permiso en este momento, no antes. */
  async start(): Promise<void> {
    if (this.active) return;
    const token = ++this.token;
    this.starting = true;
    const env = this.env ?? browserEnv();
    this.handlers.onState("starting", "Micrófono: pidiendo permiso…");

    let stream: MediaStream;
    try {
      // Sin procesamiento del navegador: cancelar eco o ruido distorsiona las notas del piano.
      stream = await env.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (err) {
      if (token === this.token) {
        this.starting = false;
        this.handlers.onState("error", describeMicError(err));
      }
      return;
    }
    if (token !== this.token) {
      // Se canceló mientras se esperaba el permiso.
      for (const t of stream.getTracks()) t.stop();
      return;
    }

    try {
      const ctx = env.createContext();
      this.stream = stream;
      this.ctx = ctx;
      await ctx.resume();
      if (token !== this.token) return; // stop() ya liberó todo
      const analyser = ctx.createAnalyser();
      analyser.fftSize = ctx.sampleRate > 50000 ? 16384 : 8192;
      analyser.smoothingTimeConstant = 0;
      this.source = ctx.createMediaStreamSource(stream);
      this.source.connect(analyser);
      for (const t of stream.getAudioTracks()) {
        t.onended = () => {
          if (token !== this.token) return;
          this.stop();
          this.handlers.onState("error", "Se perdió la conexión con el micrófono.");
        };
      }

      const buf = new Float32Array(analyser.fftSize);
      const spectrum = new Float32Array(analyser.frequencyBinCount);
      this.tracker.reset();
      this.timer = setInterval(() => this.frame(analyser, buf, spectrum, ctx.sampleRate), FRAME_MS);
      this.starting = false;
      this.handlers.onState("listening", "Micrófono: escuchando");
    } catch {
      this.release();
      if (token === this.token) {
        this.starting = false;
        this.handlers.onState("error", "No se pudo iniciar el audio del micrófono en este navegador.");
      }
    }
  }

  /** Detiene la captura y libera el micrófono. Es seguro llamarlo varias veces. */
  stop(): void {
    const wasActive = this.active || this.starting;
    this.starting = false;
    this.token++;
    this.release();
    if (wasActive) this.handlers.onState("off", "Micrófono desactivado");
  }

  private release(): void {
    this.octaveReferences.clear();
    this.calibration = null;
    this.tracker.options.minRms = this.initialMinRms;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.source?.disconnect();
    this.source = null;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
    this.setDetected(null);
    this.resetChord();
    this.tracker.reset();
  }

  private resetChord(): void {
    this.target = null;
    this.matchingFrames = 0;
    this.heldChordLevel = 0;
  }

  private frame(analyser: AnalyserNode, samples: Float32Array, spectrum: Float32Array, sampleRate: number): void {
    analyser.getFloatTimeDomainData(samples as Float32Array<ArrayBuffer>);
    const buf = samples.subarray(-4096);
    const level = rms(buf);
    const binHz = sampleRate / analyser.fftSize;
    if (this.calibrating) {
      const measurement = this.calibration!;
      this.measureSensitivity(level, buf, sampleRate);
      if (measurement.tone.length >= 5 && measurement.midi !== null) {
        analyser.getFloatFrequencyData(spectrum as Float32Array<ArrayBuffer>);
        this.rememberOctave(spectrum, binHz, measurement.midi);
      }
      return;
    }
    const options = this.tracker.options;
    const target = this.handlers.expectedChord?.() ?? null;
    if (target !== this.target) {
      this.target = target;
      this.matchingFrames = 0;
    }
    // La cola de un acorde ya aceptado tampoco debe disparar la siguiente nota suelta.
    if (this.heldChordLevel > 0) {
      if (level >= options.minRms && level < this.heldChordLevel * options.onsetRatio) {
        this.heldChordLevel = level;
        return;
      }
      this.heldChordLevel = 0;
      this.setDetected(null);
    }
    if (target && level >= options.minRms) {
      analyser.getFloatFrequencyData(spectrum as Float32Array<ArrayBuffer>);
      const matches = matchesChord(spectrum, binHz, target, options.toleranceCents, options.minRms,
        this.octaveReferences.get(target[0]));
      if (matches) {
        this.matchingFrames++;
        if (this.matchingFrames < options.stableFrames) return;
        // En una tercera o quinta, el pico de la octava pertenece a la tecla grave.
        const interval = target[1] - target[0];
        if (target.length === 2 && interval >= 3 && interval <= 9) {
          this.rememberOctave(spectrum, binHz, target[0]);
        }
        this.heldChordLevel = level;
        this.matchingFrames = 0;
        this.tracker.reset();
        this.lastDetected = target;
        this.handlers.onDetected(null, target);
        this.handlers.onChord?.(target);
        return;
      }
    }
    this.matchingFrames = 0;
    // YIN solo se calcula si hay señal suficiente: en silencio no se gasta CPU.
    const pitch = level >= this.tracker.options.minRms ? detectPitch(buf, sampleRate) : null;
    const { emit, detected } = this.tracker.process({ rms: level, pitch }, performance.now());
    this.setDetected(detected);
    if (emit !== null && !target) this.handlers.onNote(emit);
  }

  private rememberOctave(spectrum: Float32Array, binHz: number, midi: number): void {
    const balance = octaveBalance(spectrum, binHz, midi, this.tracker.options.toleranceCents);
    if (Number.isFinite(balance)) this.octaveReferences.set(midi, balance);
  }

  private setDetected(midi: number | null): void {
    if (midi === this.lastDetected) return;
    this.lastDetected = midi;
    this.handlers.onDetected(midi);
  }
}
