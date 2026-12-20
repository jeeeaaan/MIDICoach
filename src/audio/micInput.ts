import { msg } from "../i18n";
import { NoteTracker } from "./noteTracker";
import type { TrackerOptions } from "./noteTracker";
import { detectPitch, freqToMidi, MIC_HIGH, MIC_LOW, rms } from "./pitch";
import { analyzeChord, isChordUndertone, octaveBalance } from "./chordDetector";

export type MicState = "off" | "starting" | "listening" | "calibrating" | "error";

export interface MicHandlers {
  /** Una pulsación confirmada (número MIDI). */
  onNote(midi: number): void;
  onState(state: MicState, message: string): void;
  /** Nota o acorde detectado para la pantalla. Sin señal se envía null. */
  onDetected(midi: number | null, chord?: readonly number[]): void;
  expectedChord?(): readonly number[] | null;
  onChord?(midis: readonly number[]): void;
  onLevel?(level: number, noisy: boolean): void;
  onUncertain?(): void;
  onFeedback?(heard: number[], missing: number[], extra: number | null): void;
  onDisconnect?(device: string): void;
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

const FRAME_MS = 25;

/** Errores de getUserMedia traducidos a mensajes comprensibles. */
export function describeMicError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return msg("No se obtuvo permiso para usar el micrófono. Permítelo en el navegador para usar este modo.");
    case "NotFoundError":
    case "OverconstrainedError":
      return msg("No se encontró ningún micrófono. Conecta uno y vuelve a intentarlo.");
    case "NotReadableError":
    case "AbortError":
      return msg("No se pudo abrir el micrófono: puede que otro programa lo esté usando.");
    default:
      return msg("No se pudo iniciar el micrófono.");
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
  private previousSpectrum?: Float32Array;
  private previousChord: readonly number[] = [];
  private noisyFrames = 0;
  private device = "";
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

  get deviceId(): string {
    return this.device;
  }

  private get storageKey(): string {
    return "midicoach.mic.v1." + this.device;
  }

  private restoreSensitivity(): boolean {
    if (!this.device) return false;
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? "null");
      if (!Number.isFinite(saved?.threshold) || saved.threshold <= 0 || saved.threshold > 1) return false;
      this.tracker.options.minRms = saved.threshold;
      if (Array.isArray(saved.octaves)) {
        for (const pair of saved.octaves) {
          if (Array.isArray(pair) && Number.isInteger(pair[0]) && Number.isFinite(pair[1])) {
            this.octaveReferences.set(pair[0], pair[1]);
          }
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  resetSensitivity(): void {
    if (!this.active || this.starting) return;
    this.tracker.options.minRms = this.initialMinRms;
    this.octaveReferences.clear();
    this.resetChord();
    try {
      if (this.device) localStorage.removeItem(this.storageKey);
    } catch {
      this.finishCalibration(msg("Restablecida solo para esta sesión."));
      return;
    }
    this.finishCalibration(msg("Sensibilidad predeterminada. Micrófono escuchando."));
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
    this.handlers.onState("calibrating", msg("Guarda silencio durante dos segundos."));
  }

  cancelCalibration(): void {
    if (this.calibrating) this.finishCalibration(msg("Calibración cancelada. Micrófono escuchando."));
  }

  private finishCalibration(message: string): void {
    this.calibration = null;
    this.tracker.reset();
    this.handlers.onState("listening", message);
  }

  private measureSensitivity(level: number, buf: Float32Array, sampleRate: number, analyser: AnalyserNode,
    spectrum: Float32Array<ArrayBuffer>): void {
    const measurement = this.calibration!;
    if (measurement.floor === undefined) {
      measurement.levels.push(level);
      if (measurement.levels.length >= 2000 / FRAME_MS) {
        measurement.levels.sort((a, b) => a - b);
        // El percentil 90 descarta picos aislados durante la medición del ambiente.
        measurement.floor = Math.max(0.0005, measurement.levels[Math.floor(measurement.levels.length * 0.9)]);
        this.handlers.onState("calibrating", measurement.floor > 0.025
          ? msg("Hay mucho ruido. Toca una nota suave y mantenla un momento.") : msg("Toca una nota suave y mantenla un momento."));
      }
      return;
    }
    measurement.attempts++;
    const pitch = level >= 2 * measurement.floor ? detectPitch(buf, sampleRate) : null;
    const midi = pitch && pitch.clarity >= this.tracker.options.minClarity ? freqToMidi(pitch.freq) : null;
    if (midi !== measurement.midi || midi === null) measurement.tone.length = 0;
    measurement.midi = midi;
    if (midi !== null) measurement.tone.push(level);
    if (measurement.tone.length >= 200 / FRAME_MS && midi !== null) {
      const softLevel = Math.min(...measurement.tone);
      this.tracker.options.minRms = Math.sqrt(measurement.floor * softLevel);
      analyser.getFloatFrequencyData(spectrum);
      this.rememberOctave(spectrum, sampleRate / analyser.fftSize, midi);
      let saved = false;
      if (this.device) {
        try {
          localStorage.setItem(this.storageKey, JSON.stringify({
            threshold: this.tracker.options.minRms, octaves: [...this.octaveReferences],
          }));
          saved = true;
        } catch { /* El ajuste sigue disponible en memoria. */ }
      }
      this.finishCalibration(saved ? msg("Sensibilidad ajustada y guardada.") : msg("Sensibilidad ajustada para esta sesión."));
    } else if (measurement.attempts >= 6000 / FRAME_MS) {
      this.finishCalibration(msg("La nota no se distinguió del ambiente. Acerca el micrófono y vuelve a calibrar."));
    }
  }

  /** Debe llamarse desde un gesto del usuario. Pide el permiso en este momento, no antes. */
  async start(deviceId = ""): Promise<void> {
    if (this.active && (!deviceId || this.device === deviceId)) return;
    if (this.active) this.release();
    const token = ++this.token;
    this.starting = true;
    const env = this.env ?? browserEnv();
    this.handlers.onState("starting", msg("Micrófono: pidiendo permiso…"));

    let stream: MediaStream;
    try {
      // Sin procesamiento del navegador: cancelar eco o ruido distorsiona las notas del piano.
      stream = await env.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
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

    this.stream = stream;
    const settings = stream.getAudioTracks()[0]?.getSettings?.();
    this.device = settings?.deviceId || deviceId;
    if (this.device === "default" || this.device === "communications") {
      // El alias del sistema puede apuntar a otro micrófono en la próxima sesión.
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (token !== this.token) return;
      const physical = devices.find(d => d.kind === "audioinput" && settings?.groupId &&
        d.groupId === settings.groupId && d.deviceId !== "default" && d.deviceId !== "communications");
      this.device = physical?.deviceId ?? "";
    }
    const restored = this.restoreSensitivity();
    try {
      const ctx = env.createContext();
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
          const lost = this.device;
          this.stop();
          if (this.handlers.onDisconnect) return this.handlers.onDisconnect(lost);
          this.handlers.onState("error", msg("Se perdió la conexión con el micrófono."));
        };
      }

      const buf = new Float32Array(analyser.fftSize);
      const spectrum = new Float32Array(analyser.frequencyBinCount);
      this.tracker.reset();
      this.timer = setInterval(() => this.frame(analyser, buf, spectrum, ctx.sampleRate), FRAME_MS);
      this.starting = false;
      this.handlers.onState("listening", restored ? msg("Micrófono escuchando · Calibrado") : msg("Micrófono: escuchando"));
    } catch {
      if (token === this.token) {
        this.release();
        this.starting = false;
        this.handlers.onState("error", msg("No se pudo iniciar el audio del micrófono en este navegador."));
      }
    }
  }

  /** Detiene la captura y libera el micrófono. Es seguro llamarlo varias veces. */
  stop(): void {
    const wasActive = this.active || this.starting;
    this.starting = false;
    this.token++;
    this.release();
    if (wasActive) this.handlers.onState("off", msg("Micrófono desactivado"));
  }

  private release(): void {
    this.device = "";
    this.noisyFrames = 0;
    this.handlers.onLevel?.(0, false);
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
    this.previousSpectrum = undefined;
    this.previousChord = [];
    this.target = null;
    this.matchingFrames = 0;
    this.heldChordLevel = 0;
  }

  private frame(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>, spectrum: Float32Array<ArrayBuffer>, sampleRate: number): void {
    analyser.getFloatTimeDomainData(samples);
    const buf = samples.subarray(-Math.ceil(sampleRate * 0.075));
    // Una ventana corta para el ataque conserva las repeticiones rápidas.
    const level = rms(samples.subarray(-Math.ceil(sampleRate * 0.025)));
    const binHz = sampleRate / analyser.fftSize;
    this.handlers.onLevel?.(level, this.noisyFrames >= 1000 / FRAME_MS);
    if (this.calibrating) {
      this.measureSensitivity(level, buf, sampleRate, analyser, spectrum);
      return;
    }
    const options = this.tracker.options;
    const target = this.handlers.expectedChord?.() ?? null;
    const loud = level >= options.minRms;
    if (target !== this.target || !loud) {
      this.target = target;
      this.matchingFrames = 0;
      this.handlers.onFeedback?.([], [], null);
    }
    if (!loud) this.resetChord();
    const tail = this.heldChordLevel > 0 && level < this.heldChordLevel * options.onsetRatio;
    this.heldChordLevel = tail ? level : 0;
    if (target && loud) {
      analyser.getFloatFrequencyData(spectrum);
      const result = analyzeChord(spectrum, binHz, target, options.toleranceCents, options.minRms,
        this.octaveReferences.get(target[0]), this.previousSpectrum);
      const missing = target.filter(midi => !result.heard.includes(midi));
      this.noisyFrames = result.heard.length ? 0 : this.noisyFrames + 1;
      if (!result.complete || (tail && !result.rising)) {
        this.matchingFrames = 0;
        this.lastDetected = result.heard;
        this.handlers.onFeedback?.(result.heard, missing, result.extra);
        return;
      }
      this.matchingFrames++;
      if (this.matchingFrames < options.stableFrames) return;
      const interval = target[1] - target[0];
      if (target.length === 2 && interval >= 3 && interval <= 9) {
        this.rememberOctave(spectrum, binHz, target[0]);
      }
      this.heldChordLevel = level;
      this.previousSpectrum = spectrum.slice();
      this.previousChord = target;
      this.matchingFrames = 0;
      this.tracker.reset();
      this.lastDetected = target;
      this.handlers.onFeedback?.([], [], null);
      this.handlers.onDetected(null, target);
      this.handlers.onChord?.(target);
      return;
    }

    const pitch = loud ? detectPitch(buf, sampleRate) : null;
    const midi = pitch ? freqToMidi(pitch.freq) : null;
    this.noisyFrames = loud && !tail && (!pitch || pitch.clarity < options.minClarity) ? this.noisyFrames + 1 : 0;
    if (this.noisyFrames === 5) this.handlers.onUncertain?.();
    if (tail && (midi === null || this.previousChord.includes(midi) || !pitch || pitch.clarity < 0.93)) return;
    if (midi !== null && this.previousChord.length && midi < this.previousChord[0]) {
      analyser.getFloatFrequencyData(spectrum);
      if (isChordUndertone(spectrum, binHz, this.previousChord, midi, options.toleranceCents, options.minRms)) {
        this.tracker.reset();
        return;
      }
    }
    if (tail) this.heldChordLevel = 0;
    const inRange = midi !== null && midi >= MIC_LOW && midi <= MIC_HIGH;
    const { emit, detected } = this.tracker.process({ rms: level, pitch: inRange ? pitch : null }, performance.now());
    this.setDetected(detected);
    if (emit !== null) {
      this.resetChord();
      this.handlers.onNote(emit);
    }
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
