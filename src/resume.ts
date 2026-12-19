import type { PracticeReport } from "./practiceReport";

export interface ResumePoint {
  time: number;
  errors: number;
  tracks: number[];
  rate: number;
  section?: { from: number; to: number; repeat: boolean };
  countIn: boolean;
  sessionId: string;
  report: ReturnType<PracticeReport["snapshot"]>;
}

const key = (id: string) => "midicoach:resume:v1:" + id;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const time = (n: number) => Number.isFinite(n) && n >= 0;

export function readPoint(id: string): ResumePoint | null {
  try {
    const p: ResumePoint = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    if (!p || !time(p.time) || !count(p.errors) || ![0.5, 0.75, 1].includes(p.rate) ||
      typeof p.sessionId !== "string" || !p.sessionId || typeof p.countIn !== "boolean" ||
      !Array.isArray(p.tracks) || !p.tracks.length || !p.tracks.every(count)) return null;
    const s = p.section;
    if (s && (!time(s.from) || !time(s.to) || s.to < s.from || typeof s.repeat !== "boolean")) return null;
    const r = p.report;
    if (![r.laps, r.completed, r.wrong, r.timeouts].every(count) || !Array.isArray(r.passages) ||
      !r.passages.every(a => time(a.from) && time(a.to) && count(a.wrong) && count(a.timeouts))) return null;
    return p;
  } catch {
    return null;
  }
}

export function writePoint(id: string, point: ResumePoint | null): boolean {
  try {
    if (point) localStorage.setItem(key(id), JSON.stringify(point));
    else localStorage.removeItem(key(id));
    return true;
  } catch {
    return false;
  }
}
