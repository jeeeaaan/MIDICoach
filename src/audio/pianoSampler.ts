import { msg } from "../i18n";
import { banks, byBank, defaultBank, indexPitches, manifests, type PianoBank, type PianoFile } from "./pianoCatalog";
export { banks, type PianoBank, type PianoFile } from "./pianoCatalog";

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
const rows = byBank(p => indexPitches(banks[p.id]));
const intensity = (velocity: number) => Math.min(127, Math.max(1, Math.round(velocity * 127)));
const center = (s: PianoFile) => s.anchor ?? (s.min + s.max) / 2;

function closest(row: PianoFile[], velocity: number) {
  const v = intensity(velocity);
  return row.find(s => s.min <= v && v <= s.max) ??
    row.reduce((a, b) => Math.abs(center(a) - v) <= Math.abs(center(b) - v) ? a : b);
}

// Interpolar el ataque medido evita aplicar la dinámica dos veces.
function sampleGain(row: PianoFile[], chosen: PianoFile, velocity: number) {
  const gain = manifests[chosen.bank].gain;
  if (chosen.attackDb === undefined) {
    const vel = Math.min(1, Math.max(0.05, velocity));
    return gain * (0.2 + 0.8 * vel ** 1.5);
  }
  const v = intensity(velocity);
  const upper = row.findIndex(s => s.anchor! >= v);
  let target: number;
  if (upper <= 0) {
    const edge = upper === 0 ? row[0] : row[row.length - 1];
    target = edge.attackDb! + (v - edge.anchor!) * (upper === 0 ? 0.3 : 0.1);
  } else {
    const a = row[upper - 1], b = row[upper];
    const t = (v - a.anchor!) / (b.anchor! - a.anchor!);
    target = a.attackDb! + t * (b.attackDb! - a.attackDb!);
  }
  return gain * 10 ** (Math.min(10, target - chosen.attackDb) / 20);
}

export interface SamplerOptions {
  baseUrl: string;
  bank?: PianoBank;
  fallbackBank?: () => PianoBank;
  fetchFn?: (url: string) => Promise<Response>;
  read?: (file: PianoFile) => Promise<ArrayBuffer>;
  cached?: (file: PianoFile) => boolean;
  onState?: (state: PianoState, message: string) => void;
  onMemory?: (bytes: number) => void;
}

export const SCREEN_VELOCITY = 0.75;
export interface PianoNote { midi: number; velocity?: number; time: number; live?: boolean }

// Solo se conservan las próximas tomas distintas. El límite en bytes se aplica
// a los búferes retenidos, no a las voces que aún estén terminando de sonar.
const MEMORY_LIMIT = 48 * 1024 * 1024;
export function upcoming(bank: PianoBank, notes: readonly PianoNote[], time: number, sampleRate: number,
  targets?: Map<number, Set<number>>) {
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
    const live = new Set<PianoFile[]>();
    while (lo < end && notes[lo].time <= until && files.size < limit) {
      const note = notes[lo++];
      const row = rows[bank][note.midi];
      if (!row) continue; // Vecinas fuera de 0–127 en la vista previa.
      if (targets) {
        const pitches = targets.get(row[0].midi) ?? new Set();
        pitches.add(note.midi);
        targets.set(row[0].midi, pitches);
      }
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
  private previous = defaultBank;
  private readonly targets = new Map<number, Set<number>>();

  constructor(ctx: BaseAudioContext, opts: SamplerOptions) {
    this.ctx = ctx;
    this.opts = opts;
    this.bank = opts.bank ?? defaultBank;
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
    if (bank !== this.bank && banks[this.bank].some(s => this.buffers.has(s))) this.previous = this.bank;
    const saved = this.opts.fallbackBank?.();
    if (saved && saved !== bank) this.previous = saved;
    this.bank = bank;
    this.targets.clear();
    const plan = upcoming(bank, notes, time, this.ctx.sampleRate, this.targets);
    // Si se perdió la red, conservar en la ventana las alternativas que sí
    // pueden sonar aunque las notas originales ya se intentaran antes.
    const missing = plan.filter(file => this.failed.has(file));
    for (const file of missing) this.addAlternatives(file, plan);
    return this.schedule(plan);
  }

  private schedule(plan: readonly PianoFile[]) {
    this.wanted = plan;
    this.queue = plan.filter(file => !this.buffers.has(file) && !this.active.has(file) && !this.failed.has(file));
    if (!this.loading && this.queue.length) {
      if (!this.buffers.size) this.set("loading", msg("Cargando sonido de piano…"));
      this.loading = this.run().finally(() => { this.loading = null; });
    } else if (!this.loading && this.current === "error" && plan.length && plan.every(s => this.buffers.has(s))) {
      // Volver a un piano ya decodificado no inicia otra descarga.
      this.set("ready", msg("Sonido de piano listo"));
    }
    return this.loading ?? Promise.resolve();
  }

  pick(midi: number, velocity = 0.8): (PickedSample<AudioBuffer> & { gain: number }) | null {
    for (const bank of new Set([this.bank, this.previous, defaultBank])) {
      const row = rows[bank][midi];
      if (!row) return null;
      const available = row.filter(s => this.buffers.has(s));
      if (available.length) {
        const chosen = closest(available, velocity);
        return {
          sample: this.buffers.get(chosen)!, rate: 2 ** ((midi - chosen.midi) / 12),
          gain: sampleGain(row, chosen, velocity),
        };
      }
    }
    // Última alternativa para un hueco aislado en el banco por defecto.
    const nearby = banks[defaultBank].filter(s => this.buffers.has(s) && Math.abs(midi - s.midi) <= 3);
    if (!nearby.length) return null;
    const nearest = pickSample(midi, new Map(nearby.map(s => [s.midi, s])))!;
    const row = rows[defaultBank][nearest.sample.midi];
    const chosen = closest(row.filter(s => this.buffers.has(s)), velocity);
    return { sample: this.buffers.get(chosen)!, rate: nearest.rate, gain: sampleGain(row, chosen, velocity) };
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

  private addAlternatives(file: PianoFile, plan: PianoFile[]) {
    if (!this.streaming || file.bank !== this.bank) return;
    const velocity = center(file) / 127;
    // Las alturas de referencia de otro piano pueden ser distintas. Recuperar
    // las teclas reales de la partitura, incluso si compartían una grabación.
    for (const midi of this.targets.get(file.midi) ?? []) {
      for (const bank of new Set([file.bank, this.previous, defaultBank])) {
        const row = rows[bank][midi].filter(s => !this.failed.has(s));
        const available = row.filter(s => this.buffers.has(s) || this.opts.cached?.(s));
        const choices = available.length || bank === file.bank ? available : row;
        if (!choices.length) continue;
        const next = closest(choices, velocity);
        if (!plan.includes(next)) plan.push(next);
        break;
      }
    }
  }

  private fallback(file: PianoFile) {
    if (!this.wanted.includes(file)) return;
    if (rows[file.bank][file.midi].some(s => s !== file && (this.active.has(s) || this.queue.includes(s)))) return;
    const extra: PianoFile[] = [];
    this.addAlternatives(file, extra);
    for (const next of extra) {
      if (!this.buffers.has(next) && !this.active.has(next) && !this.queue.includes(next)) this.queue.push(next);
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
    const selected = this.wanted.filter(s => s.bank === this.bank);
    const missing = selected.filter(s => !this.buffers.has(s)).length;
    if (missing && missing === selected.length) {
      this.set("error", msg("Piano no disponible. Se usará el piano anterior o el sonido básico."));
      return;
    }
    if (this.current === "ready" && !missing) return;
    this.set("ready", missing === 0 ? msg("Sonido de piano listo") :
      missing === 1 ? msg("Sonido de piano listo (falta 1 muestra)") : msg("Sonido de piano listo (faltan {0} muestras)", missing));
  }

  private set(state: PianoState, message: string): void {
    this.current = state;
    this.opts.onState?.(state, message);
  }
}
