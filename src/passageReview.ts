import { msg } from "./i18n";
import { practiceKey } from "./history";
import type { Session } from "./libraryStore";
import type { ErrorKind, GroupErrors } from "./passageLog";

export const errorLabels = {
  get wrong() { return msg("Teclas equivocadas"); },
  get timeouts() { return msg("Acordes fuera de tiempo"); },
  get rhythm() { return msg("Errores de ritmo"); },
};

export interface PassageTrend {
  time: number;
  kind: ErrorKind;
  sessions: number;
  before: number;
  current: number;
}

interface Attempt {
  laps: number;
  from: number;
  to: number;
  errors: Map<number, GroupErrors>;
}

function attempt(s: Session): Attempt {
  const section = s.progress?.section;
  return {
    laps: s.laps, from: section?.from ?? 0, to: section?.to ?? Infinity,
    errors: new Map(s.groupErrors!.complete.map(row => [row.time, row])),
  };
}

/** Se compara el mismo ataque, aunque el repaso A–B solo cubra parte de la sesión original. */
export function passageTrends(current: Session, history: Session[], groups: readonly { time: number }[]) {
  const key = practiceKey(current);
  const suggestions: PassageTrend[] = [];
  const improvements: PassageTrend[] = [];
  if (!key || !current.groupErrors) return { suggestions, improvements };
  const seen = new Set([current.id]);
  const past: Attempt[] = [];
  const times = new Set<number>();
  const now = attempt(current);
  for (const s of history.filter(s => s.date <= current.date && s.groupErrors && practiceKey(s) === key)
    .sort((a, b) => b.date - a.date)) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const prior = attempt(s);
    past.push(prior);
    for (const time of prior.errors.keys()) if (now.from <= time && time <= now.to) times.add(time);
  }
  if (!times.size) return { suggestions, improvements };
  for (const { time } of groups) {
    if (!times.has(time)) continue;
    // Una sesión que no contenía el grupo no demuestra ni un fallo ni una mejora.
    const covered = past.filter(s => s.from <= time && time <= s.to);
    const previous = covered[0];
    const last = previous?.errors.get(time);
    if (!last) continue;
    for (const kind of ["wrong", "timeouts", "rhythm"] as const) {
      if (!last[kind]) continue;
      const average = (now.errors.get(time)?.[kind] ?? 0) / now.laps;
      const before = last[kind] / previous.laps;
      let consecutive = 0;
      for (const prior of covered) {
        if (!prior.errors.get(time)?.[kind]) break;
        consecutive++;
      }
      const trend = { time, kind, before, current: average, sessions: consecutive + (average > 0 ? 1 : 0) };
      if (average > 0) suggestions.push(trend);
      if (average < before && trend.sessions >= 2) improvements.push(trend);
    }
  }
  suggestions.sort((a, b) => b.sessions - a.sessions || b.current - a.current || a.time - b.time);
  improvements.sort((a, b) => (b.before - b.current) - (a.before - a.current) || a.time - b.time);
  return { suggestions, improvements };
}
