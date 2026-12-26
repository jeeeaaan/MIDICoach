import { locale, msg } from "./i18n";
import type { Session } from "./libraryStore";
import { describeRange } from "./keyboardRange";
import { rhythmSummary } from "./practiceProgress";

function decimal(value: number) {
  return value.toLocaleString(locale(), { maximumFractionDigits: 2 });
}

export const inputs = {
  midi: "MIDI",
  get screen() { return msg("Teclado en pantalla"); },
  get mic() { return msg("Micrófono"); },
  get micSequential() { return msg("Micrófono nota por nota"); },
  get mixed() { return msg("Entrada o tolerancia variable"); },
};

export function practiceTime(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (ms > 0 && seconds === 0) return "< 1 s";
  return seconds < 60 ? seconds + " s" : Math.floor(seconds / 60) + " min " + seconds % 60 + " s";
}

export function sessionDetails({ progress: p, songId }: Session) {
  if (!p) return msg("Tiempo y condiciones de práctica desconocidos");
  const tracks = p.tracks.map(i => i + 1).join(", ");
  const section = p.section ? "A–B " + decimal(p.section.from) + "–" + decimal(p.section.to) + " s" : "";
  const visits = p.section?.visits;
  const input = p.input ? inputs[p.input] : p.rhythm ? msg("Sin pulsaciones") : msg("Entrada desconocida");
  return [
    practiceTime(p.elapsedMs), p.mode === "rhythm" ? msg("Ritmo") : msg("A tu ritmo"), section,
    visits && msg("Compases del recorrido {0}–{1}", visits[0] + 1, visits[1] + 1),
    songId.startsWith("score-") ? msg("MusicXML · Voces {0}", tracks) :
      (p.tracks.length === 1 ? msg("Pista ") : msg("Pistas ")) + tracks,
    p.rate ? msg("{0} %", p.rate * 100) : msg("Velocidad variable"), input + (p.tolerance ? " ±" + p.tolerance + " cents" : ""),
    p.range ? describeRange(p.range) : msg("Rango variable"), p.countIn && msg("Con cuenta de entrada"),
    p.rhythm && rhythmSummary(p.rhythm),
  ].filter(Boolean).join(" · ");
}

export function practiceKey(s: Session) {
  const p = s.progress;
  if (!p || !s.laps || !p.rate || !p.range || !p.input || p.input === "mixed") return null;
  return JSON.stringify([s.songId, p.mode, p.tracks,
    p.rate, p.range.lo, p.range.hi, p.input, p.tolerance, p.countIn]);
}

function comparisonKey(s: Session) {
  const key = practiceKey(s);
  const section = s.progress?.section;
  return key && JSON.stringify([key, s.scope, section?.from, section?.to]);
}

export function historyFor(sessions: Session[], songId: string, days: number, now = new Date()) {
  const start = new Date(now);
  start.setDate(start.getDate() - days + 1);
  start.setHours(0, 0, 0, 0);
  const filtered = sessions.filter(s => (!songId || s.songId === songId) &&
    (!days || (s.date >= start.getTime() && s.date <= now.getTime()))).sort((a, b) => a.date - b.date);
  let elapsedMs = 0;
  let unknown = 0;
  const previous = new Map<string, number>();
  const rows = filtered.map(session => {
    const { progress, laps } = session;
    if (!progress) {
      unknown++;
      return { session, trend: "" };
    }
    elapsedMs += progress.elapsedMs;
    if (!laps) return { session, trend: msg("Sin vueltas completas") };
    const key = comparisonKey(session);
    const average = progress.lapErrors / laps;
    const before = key ? previous.get(key) : undefined;
    if (key) previous.set(key, average);
    const label = msg("Errores por vuelta completa");
    const current = decimal(average);
    const trend = before !== undefined
      ? label + msg(" · Anterior ") + decimal(before) + msg(" → Actual ") + current
      : label + " · " + current + (key ? msg(" · Sin intento previo comparable") :
        !progress.input ? msg(" · Sin entrada para comparar") : msg(" · Condiciones variables"));
    return { session, trend };
  }).reverse();
  return { rows, elapsedMs, unknown };
}
