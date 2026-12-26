import { msg } from "./i18n";
import type { EngineSnapshot, KeyRange, RhythmTotals, Timing } from "./motor";
import { isUsableRange } from "./motor/octaves";

export type PracticeInput = "midi" | "screen" | "mic" | "micSequential";

export interface Progress {
  mode: "self" | "rhythm";
  rhythm?: RhythmTotals;
  tracks: number[];
  section: { from: number; to: number; visits?: [number, number] } | null;
  countIn: boolean;
  range: KeyRange | null;
  rate: number | null;
  input: PracticeInput | "mixed" | null;
  tolerance: number | null;
  elapsedMs: number;
  lapErrors: number;
}

type Settings = Pick<Progress, "tracks" | "section" | "countIn"> & { range: KeyRange; rhythm?: boolean };

export function rhythmErrors(t?: RhythmTotals) {
  return t ? t.early + t.late + t.missed : 0;
}

export function rhythmSummary(t: RhythmTotals) {
  return msg("A tiempo {0} · Anticipaciones {1} · Retrasos {2} · Omisiones {3}", t.onTime, t.early, t.late, t.missed);
}

// Una misma instancia acompaña al motor hasta que se cambia de canción, pistas o tramo.
export class ProgressTracker {
  private readonly settings: Settings;
  private data?: Progress;
  private since: number | null = null;
  private started = false;
  private readonly now: () => number;

  constructor(settings: Settings, now = () => performance.now()) {
    this.settings = settings;
    this.now = now;
    this.reset();
  }

  reset() {
    this.since = null;
    this.started = false;
    this.data = {
      mode: this.settings.rhythm ? "rhythm" : "self",
      ...(this.settings.rhythm && { rhythm: { onTime: 0, early: 0, late: 0, missed: 0 } }),
      tracks: [...this.settings.tracks].sort((a, b) => a - b),
      section: this.settings.section, countIn: this.settings.countIn, range: this.settings.range,
      rate: null, input: null, tolerance: null, elapsedMs: 0, lapErrors: 0,
    };
  }

  restore(saved?: Progress) {
    // La parte de un intento anterior a esta versión no se puede reconstruir.
    this.data = saved && structuredClone(saved);
    this.since = null;
    this.started = true;
    const range = this.settings.range;
    if (this.data && (this.data.range?.lo !== range.lo || this.data.range.hi !== range.hi)) {
      this.data.range = null;
      this.data.section = this.settings.section;
    }
  }

  // El reloj musical se congela al esperar un acorde. El tiempo de práctica sigue corriendo.
  sync(snap: EngineSnapshot, rate: number) {
    if (snap.state === "idle") return this.reset();
    if (!this.data) return;
    const now = this.now();
    if (this.since !== null) this.data.elapsedMs += Math.max(0, now - this.since);
    this.since = null;
    if (snap.state !== "running" && snap.state !== "waiting") return;
    const delay = snap.countInBeats && snap.currentGroup ? (snap.currentGroup.time - snap.time) * 1000 / rate : 0;
    this.since = now + delay;
    if (!this.started) this.data.rate = rate;
    else if (this.data.rate !== rate) this.data.rate = null;
    this.started = true;
  }

  recordInput(input: PracticeInput, tolerance: number | null) {
    const data = this.data;
    if (!data) return;
    if (data.input === null) {
      data.input = input;
      data.tolerance = tolerance;
    } else if (data.input !== input || data.tolerance !== tolerance) {
      data.input = "mixed";
      data.tolerance = null;
    }
  }

  recordTiming(timing: Timing) {
    if (this.data?.rhythm) this.data.rhythm[timing]++;
  }

  completeLap(errors: number) {
    // Congelar el acumulado al llegar a B. Los errores de la siguiente vuelta son parciales.
    if (this.data) this.data.lapErrors = errors + rhythmErrors(this.data.rhythm);
  }

  snapshot(): Progress | undefined {
    if (!this.data) return;
    const active = this.since === null ? 0 : Math.max(0, this.now() - this.since);
    const { rhythm } = this.data;
    return { ...this.data, ...(rhythm && { rhythm: { ...rhythm } }), elapsedMs: Math.round(this.data.elapsedMs + active) };
  }
}

export function parseProgress(p: Progress, totals: { laps: number; wrong: number; timeouts: number },
  hasSection: boolean): Progress | null {
  const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (!p || (p.mode !== "self" && p.mode !== "rhythm")) return null;
  const t = p.rhythm;
  if (p.mode === "rhythm") {
    if (!t || ![t.onTime, t.early, t.late, t.missed].every(count) || totals.timeouts ||
      p.input === "mic" || p.input === "micSequential") return null;
  } else if (t !== undefined) return null;
  if (!Array.isArray(p.tracks) || !p.tracks.length ||
    !p.tracks.every(count) || new Set(p.tracks).size !== p.tracks.length ||
    typeof p.countIn !== "boolean" || (!hasSection && p.countIn) ||
    (p.range !== null && (!p.range || !isUsableRange(p.range))) ||
    (p.rate !== null && ![0.5, 0.75, 1].includes(p.rate)) ||
    ![null, "midi", "screen", "mic", "micSequential", "mixed"].includes(p.input) ||
    !count(p.elapsedMs) || !count(p.lapErrors) || p.lapErrors > totals.wrong + totals.timeouts + rhythmErrors(t) ||
    (!totals.laps && p.lapErrors !== 0)) return null;
  const mic = p.input === "mic" || p.input === "micSequential";
  if (mic ? ![20, 35, 45].includes(p.tolerance ?? 0) : p.tolerance !== null) return null;
  const s = p.section;
  const visits = s?.visits;
  if (visits !== undefined && (!Array.isArray(visits) || visits.length !== 2 ||
    !visits.every(count) || visits[0] > visits[1] || visits[1] >= 10000)) return null;
  if (hasSection ? !s || !Number.isFinite(s.from) || !Number.isFinite(s.to) || s.from < 0 || s.to < s.from
    : s !== null) return null;
  return {
    mode: p.mode, ...(t && { rhythm: { onTime: t.onTime, early: t.early, late: t.late, missed: t.missed } }),
    tracks: [...p.tracks].sort((a, b) => a - b), section: s && { from: s.from, to: s.to, ...(visits && { visits }) },
    countIn: p.countIn, range: p.range && { lo: p.range.lo, hi: p.range.hi }, rate: p.rate,
    input: p.input, tolerance: p.tolerance, elapsedMs: p.elapsedMs, lapErrors: p.lapErrors,
  };
}
