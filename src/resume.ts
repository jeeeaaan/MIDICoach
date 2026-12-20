import type { PracticeReport } from "./practiceReport";
import { parseProgress, type Progress } from "./practiceProgress";
import { parsePassageLog } from "./passageLog";

export interface ResumePoint {
  time: number;
  errors: number;
  tracks: number[];
  rate: number;
  section?: { from: number; to: number; repeat: boolean };
  countIn: boolean;
  sessionId: string;
  progress?: Progress;
  report: ReturnType<PracticeReport["snapshot"]>;
}

export const resumeKey = (id: string) => "midicoach:resume:v1:" + id;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const time = (n: number) => Number.isFinite(n) && n >= 0;

export function readPoint(id: string): ResumePoint | null {
  try {
    return parsePoint(localStorage.getItem(resumeKey(id)));
  } catch {
    return null;
  }
}

export function parsePoint(raw: string | null): ResumePoint | null {
  try {
    const p: ResumePoint = JSON.parse(raw ?? "null");
    if (!p || !time(p.time) || !count(p.errors) || ![0.5, 0.75, 1].includes(p.rate) ||
      typeof p.sessionId !== "string" || !p.sessionId || typeof p.countIn !== "boolean" ||
      !Array.isArray(p.tracks) || !p.tracks.length || !p.tracks.every(count) ||
      new Set(p.tracks).size !== p.tracks.length) return null;
    const s = p.section;
    if (s !== undefined && (!s || !time(s.from) || !time(s.to) || s.to < s.from || typeof s.repeat !== "boolean")) return null;
    const r = p.report;
    if (![r.laps, r.completed, r.wrong, r.timeouts].every(count) || !Array.isArray(r.passages) ||
      !r.passages.every(a => time(a.from) && time(a.to) && a.to >= a.from && count(a.wrong) && count(a.timeouts) &&
        (a.rhythm === undefined || count(a.rhythm)))) return null;
    const progress = p.progress === undefined ? undefined : parseProgress(p.progress, r, Boolean(s));
    if (progress === null) return null;
    const groupErrors = r.groupErrors === undefined ? undefined : parsePassageLog(r.groupErrors, r, progress);
    if (groupErrors === null) return null;
    if (progress && (progress.countIn !== Boolean(s && p.countIn) ||
      progress.section?.from !== s?.from || progress.section?.to !== s?.to ||
      progress.tracks.length !== p.tracks.length || !progress.tracks.every(id => p.tracks.includes(id)))) return null;
    return {
      time: p.time, errors: p.errors, tracks: p.tracks, rate: p.rate, sessionId: p.sessionId, countIn: p.countIn,
      report: { laps: r.laps, completed: r.completed, wrong: r.wrong, timeouts: r.timeouts,
        ...(groupErrors && { groupErrors }),
        passages: r.passages.map(({ from, to, wrong, timeouts, rhythm }) =>
          ({ from, to, wrong, timeouts, ...(rhythm !== undefined && { rhythm }) })) },
      ...(s && { section: { from: s.from, to: s.to, repeat: s.repeat } }),
      ...(progress && { progress }),
    };
  } catch {
    return null;
  }
}

export function writePoint(id: string, point: ResumePoint | null): boolean {
  try {
    if (point) localStorage.setItem(resumeKey(id), JSON.stringify(point));
    else localStorage.removeItem(resumeKey(id));
    return true;
  } catch {
    return false;
  }
}
