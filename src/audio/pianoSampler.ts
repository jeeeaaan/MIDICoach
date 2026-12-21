import { msg } from "../i18n";
import expressive from "./expressive.json";
import lightSizes from "./lightSizes.json";
/**
 * Piano de muestras (Salamander Grand Piano V3, Alexander Holm, CC BY 3.0:
 * https://creativecommons.org/licenses/by/3.0/). Las mismas 30 alturas para el
 * banco de Tone.js y las cuatro capas originales. Ver public/samples/salamander/.
 */

export interface SampleSpec {
  /** Nombre de archivo sin extensión: "A0", "C4", "Ds3", "Fs5"... */
  name: string;
  midi: number;
}

export const SAMPLE_SPECS: readonly SampleSpec[] = (() => {
  const out: SampleSpec[] = [{ name: "A0", midi: 21 }];
  const pitches: Array<[string, number]> = [["C", 0], ["Ds", 3], ["Fs", 6], ["A", 9]];
  for (let oct = 1; oct <= 7; oct++) {
    for (const [name, offset] of pitches) out.push({ name: `${name}${oct}`, midi: 12 * (oct + 1) + offset });
  }
  out.push({ name: "C8", midi: 108 });
  return out.sort((a, b) => a.midi - b.midi);
})();

export interface PickedSample<T> {
  sample: T;
  /** Velocidad de reproducción: 1 = tal cual; 2^(1/12) = un semitono más agudo. */
  rate: number;
}

/** Elige la muestra disponible más cercana a `midi` (a igual distancia, la grave: sube de tono). */
export function pickSample<T>(midi: number, available: ReadonlyMap<number, T>): PickedSample<T> | null {
  let best: number | null = null;
  for (const m of available.keys()) {
    if (best === null || Math.abs(m - midi) < Math.abs(best - midi) || (Math.abs(m - midi) === Math.abs(best - midi) && m < best)) {
      best = m;
    }
  }
  if (best === null) return null;
  return { sample: available.get(best)!, rate: 2 ** ((midi - best) / 12) };
}

export type PianoState = "idle" | "loading" | "ready" | "error";
export type PianoBank = "light" | "expressive";

const light = SAMPLE_SPECS.map(({ midi, name }) => ({
  midi, path: name + ".mp3", bytes: lightSizes[name as keyof typeof lightSizes],
}));
export const banks = { light, expressive };
export type PianoFile = { midi: number; path: string; bytes: number };
export function bankOf(file: PianoFile): PianoBank {
  return file.path.includes("/") ? "expressive" : "light";
}
type Strike = typeof expressive[number];
// Intensidades de referencia del pasaje de prueba, en orden ascendente.
const anchors: Record<number, number> = { 1: 20, 6: 50, 11: 85, 15: 120 };
const strikes = new Map(SAMPLE_SPECS.map(({ midi }) => [midi, expressive.filter(s => s.midi === midi)]));

// Interpolar la energía del ataque en dB conserva la dinámica grabada y evita
// aplicar encima la curva del piano ligero al cambiar de timbre.
function targetDb(row: Strike[], velocity: number): number {
  const upper = row.findIndex(s => anchors[s.layer] >= velocity);
  // Una pendiente suave conserva la respuesta en los extremos del teclado MIDI.
  if (upper < 0) return row[row.length - 1].attackDb + (velocity - 120) * 0.1;
  if (upper === 0) return row[0].attackDb + (velocity - 20) * 0.3;
  const a = row[upper - 1], b = row[upper];
  const t = (velocity - anchors[a.layer]) / (anchors[b.layer] - anchors[a.layer]);
  return a.attackDb + t * (b.attackDb - a.attackDb);
}

export interface SamplerOptions {
  baseUrl: string;
  bank?: PianoBank;
  fetchFn?: (url: string) => Promise<Response>;
  read?: (file: PianoFile) => Promise<ArrayBuffer>;
  cached?: (file: PianoFile) => boolean;
  onState?: (state: PianoState, message: string) => void;
  onMemory?: (bytes: number) => void;
}

export const SCREEN_VELOCITY = 0.75;
export interface PianoNote { midi: number; velocity?: number; time: number; live?: boolean }

function reference(midi: number) {
  return light[Math.max(0, Math.min(29, Math.round((midi - 21) / 3)))];
}

function closest(row: Strike[], velocity: number) {
  const v = Math.round(velocity * 127);
  const distance = (s: Strike) => Math.abs(anchors[s.layer] - v);
  return row.reduce((a, b) => distance(a) <= distance(b) ? a : b);
}

// Solo se conservan las próximas tomas distintas. El límite en bytes se aplica
// a los búferes retenidos, no a las voces que aún estén terminando de sonar.
const MEMORY_LIMIT = 48 * 1024 * 1024;
export function upcoming(bank: PianoBank, notes: readonly PianoNote[], time: number, sampleRate: number) {
  let lo = 0, hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid].time < time - 0.25) lo = mid + 1;
    else hi = mid;
  }
  const files = new Set<PianoFile>();
  const limit = Math.max(1, Math.floor(MEMORY_LIMIT / (sampleRate * 6 * 8)));
  const end = Math.min(notes.length, lo + 256);
  while (lo < end && files.size < limit) {
    // Cubrir primero cada altura del acorde y el acompañamiento cercano.
    // La intensidad real de una tecla MIDI solo se conoce al pulsarla.
    const until = notes[lo].time + 0.12;
    const live = new Set<Strike[]>();
    while (lo < end && notes[lo].time <= until && files.size < limit) {
      const note = notes[lo++];
      const key = reference(note.midi);
      if (bank === "light") {
        files.add(key);
        continue;
      }
      const row = strikes.get(key.midi)!;
      files.add(closest(row, note.velocity ?? SCREEN_VELOCITY));
      if (note.live) live.add(row);
    }
    for (const row of live) {
      for (const strike of row) {
        if (files.size >= limit) return [...files];
        files.add(strike);
      }
    }
  }
  return [...files];
}

export class PianoSampler {
  private readonly ctx: BaseAudioContext;
  private readonly opts: SamplerOptions;
  private readonly buffers = new Map<PianoFile, AudioBuffer>();
  private readonly failed = new Set<PianoFile>();
  private readonly active = new Set<PianoFile>();
  private queue: PianoFile[] = [];
  private wanted: readonly PianoFile[] = [];
  private loading: Promise<void> | null = null;
  private current: PianoState = "idle";
  private bank: PianoBank;
  private streaming = false;

  constructor(ctx: BaseAudioContext, opts: SamplerOptions) {
    this.ctx = ctx;
    this.opts = opts;
    this.bank = opts.bank ?? "light";
  }

  get state() { return this.current; }
  get loaded() { return this.buffers.size; }
  get memory() {
    let bytes = 0;
    for (const buffer of this.buffers.values()) bytes += buffer.length * buffer.numberOfChannels * 4;
    return bytes;
  }

  /** Carga explícita para probar un banco completo. En reproducción se usa prepare. */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    this.failed.clear();
    return this.schedule(banks[this.bank]);
  }

  prepare(bank: PianoBank, notes: readonly PianoNote[], time: number, retry = false) {
    this.streaming = true;
    if (retry || bank !== this.bank) this.failed.clear();
    this.bank = bank;
    const plan = upcoming(bank, notes, time, this.ctx.sampleRate);
    // Si se perdió la red, conservar en la ventana las alternativas que sí
    // pueden sonar aunque las notas originales ya se intentaran antes.
    for (const file of plan) {
      if (this.failed.has(file)) {
        const alternative = this.alternative(file);
        if (alternative && !plan.includes(alternative)) plan.push(alternative);
      }
    }
    return this.schedule(plan);
  }

  private schedule(plan: readonly PianoFile[]) {
    this.wanted = plan;
    this.queue = plan.filter(file => !this.buffers.has(file) && !this.active.has(file) && !this.failed.has(file));
    if (!this.loading && this.queue.length) {
      if (!this.buffers.size) this.set("loading", msg("Cargando sonido de piano…"));
      this.loading = this.run().finally(() => { this.loading = null; });
    }
    return this.loading ?? Promise.resolve();
  }

  pick(midi: number, velocity = 0.8): (PickedSample<AudioBuffer> & { gain: number }) | null {
    const key = reference(midi);
    if (this.bank === "expressive") {
      const row = strikes.get(key.midi)!;
      const available = row.filter(s => this.buffers.has(s));
      if (available.length) {
        const chosen = closest(available, velocity);
        const v = Math.min(127, Math.max(1, Math.round(velocity * 127)));
        const correction = targetDb(row, v) - chosen.attackDb;
        const gain = 0.21 * 10 ** (Math.min(10, correction) / 20);
        return { sample: this.buffers.get(chosen)!, rate: 2 ** ((midi - key.midi) / 12), gain };
      }
    }
    const vel = Math.min(1, Math.max(0.05, velocity));
    const gain = 0.5 * (0.2 + 0.8 * vel ** 1.5);
    const buffer = this.buffers.get(key);
    if (buffer) return { sample: buffer, rate: 2 ** ((midi - key.midi) / 12), gain };
    if (this.bank === "expressive") return null;
    const nearby = light.filter(s => this.buffers.has(s) && Math.abs(midi - s.midi) <= 3);
    const pitch = pickSample(midi, new Map(nearby.map(s => [s.midi, this.buffers.get(s)!])));
    return pitch && { ...pitch, gain };
  }

  private async read(file: PianoFile) {
    if (this.opts.read) return this.opts.read(file);
    const res = await (this.opts.fetchFn ?? fetch)(this.opts.baseUrl + file.path);
    if (!res.ok) throw new Error(msg("HTTP {0} en {1}", res.status, file.path));
    return res.arrayBuffer();
  }

  private retain(file: PianoFile, buffer: AudioBuffer) {
    this.buffers.set(file, buffer);
    if (this.streaming) {
      while (this.memory > MEMORY_LIMIT && this.buffers.size > 1) {
        const files = [...this.buffers.keys()];
        const victim = files.find(s => !this.wanted.includes(s)) ??
          this.wanted.findLast(s => this.buffers.has(s))!;
        this.buffers.delete(victim);
      }
    }
    this.opts.onMemory?.(this.memory);
  }

  private alternative(file: PianoFile) {
    if (!this.streaming || this.bank !== "expressive" || bankOf(file) === "light") return;
    const row = strikes.get(file.midi)!;
    const other = row.filter(s => !this.failed.has(s) && (this.buffers.has(s) || this.opts.cached?.(s)));
    return other.length ? closest(other, anchors[(file as Strike).layer] / 127) : reference(file.midi);
  }

  private fallback(file: PianoFile) {
    const next = this.alternative(file);
    if (!next || !this.wanted.some(s => s.midi === file.midi)) return;
    if (strikes.get(file.midi)!.some(s => s !== file && (this.active.has(s) || this.queue.includes(s)))) return;
    if (!this.failed.has(next) && !this.buffers.has(next) && !this.active.has(next) && !this.queue.includes(next)) {
      this.queue.push(next);
    }
  }

  private async run(): Promise<void> {
    let firstError: unknown;
    const worker = async () => {
      for (let file; (file = this.queue.shift());) {
        this.active.add(file);
        try {
          const buffer = await this.ctx.decodeAudioData(await this.read(file));
          this.retain(file, buffer);
        } catch (error) {
          firstError ??= error;
          this.failed.add(file);
          this.fallback(file);
        } finally {
          this.active.delete(file);
        }
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    if (!this.buffers.size) {
      const why = firstError instanceof Error ? ` (${firstError.message})` : "";
      this.set("error", msg("No se pudo cargar el sonido de piano{0}. Se usa el sonido básico.", why));
      return;
    }
    const missing = this.wanted.filter(s => bankOf(s) === this.bank && !this.buffers.has(s)).length;
    if (this.current === "ready" && !missing) return;
    this.set("ready", missing === 0 ? msg("Sonido de piano listo") :
      missing === 1 ? msg("Sonido de piano listo (falta 1 muestra)") : msg("Sonido de piano listo (faltan {0} muestras)", missing));
  }

  private set(state: PianoState, message: string): void {
    this.current = state;
    this.opts.onState?.(state, message);
  }
}
