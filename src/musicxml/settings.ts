import type { Hand, SongFingering } from "../fingering";
import type { ResumePoint } from "../resume";
import type { ScorePractice } from "./practice";
import { limits } from "./model";

export interface ScoreSettings {
  display: "sheet" | "falling" | "both";
  hands: (Hand | null)[];
  tracks: number[];
  accompaniment: boolean;
  rhythm: boolean;
  rate: number;
  countIn: boolean;
  section: { first: number; last: number; repeat: boolean } | null;
  listen: number | null;
  resume: boolean;
}

export const settingsKey = (id: string) => "midicoach:score:v1:" + id;
const index = (n: number, length: number) => Number.isSafeInteger(n) && n >= 0 && n < length;

export function validSettings(s: ScoreSettings, practice?: ScorePractice) {
  if (!s || !["sheet", "falling", "both"].includes(s.display) ||
    !Array.isArray(s.hands) || !s.hands.length || s.hands.length > limits.events ||
    (practice && s.hands.length !== practice.voices.length) ||
    !s.hands.every(hand => hand === null || hand === "left" || hand === "right") ||
    !Array.isArray(s.tracks) || !s.tracks.length || new Set(s.tracks).size !== s.tracks.length ||
    !s.tracks.every(t => index(t, s.hands.length)) || ![0.5, 0.75, 1].includes(s.rate) ||
    ![s.accompaniment, s.rhythm, s.countIn, s.resume].every(b => typeof b === "boolean") ||
    !(s.listen === null || (Number.isFinite(s.listen) && s.listen >= 0 &&
      s.listen <= (practice?.song.durationSec ?? Infinity)))) return false;
  const max = practice?.score.visits.length ?? limits.visits;
  const p = s.section;
  return p === null || !!p && index(p.first, max) && index(p.last, max) &&
    p.first <= p.last && typeof p.repeat === "boolean";
}

export function readSettings(id: string, practice?: ScorePractice): ScoreSettings | undefined {
  try {
    const settings = JSON.parse(localStorage.getItem(settingsKey(id)) ?? "null");
    if (validSettings(settings, practice)) return settings;
  } catch { /* El almacenamiento puede estar bloqueado. */ }
}

export function validFingers(practice: ScorePractice, fingers: SongFingering) {
  for (const map of [fingers.manual, fingers.automatic]) {
    for (const [id, value] of map) {
      if (!practice.attacks.has(id)) return false;
      for (const copy of practice.copies(id)) {
        const other = map.get(copy);
        if (other === undefined || other?.hand !== value?.hand || other?.finger !== value?.finger) return false;
      }
    }
  }
  return [...(fingers.wholeTracks?.keys() ?? [])].every(i => index(i, practice.voices.length));
}

export function validPoint(practice: ScorePractice, point: ResumePoint) {
  const { section, tracks, time } = point;
  const { visits } = practice.score;
  if (section && (time < section.from || time >= section.to ||
    !visits.some(v => v.time === section.from) ||
    !(section.to === practice.song.durationSec || visits.some(v => v.time === section.to)))) return false;
  return tracks.every(t => index(t, practice.voices.length)) &&
    tracks.some(t => practice.song.tracks[t].notes.some(n => n.time === time));
}

export function canResume(practice: ScorePractice, s: ScoreSettings, point: ResumePoint) {
  if (!s.resume || !validPoint(practice, point) || point.tracks.length !== s.tracks.length ||
    !point.tracks.every(t => s.tracks.includes(t)) || s.rate !== point.rate ||
    s.rhythm !== (point.progress?.mode === "rhythm")) return false;
  const { visits } = practice.score;
  if (!s.section) return !point.section;
  return point.section?.from === visits[s.section.first].time &&
    point.section.to === (visits[s.section.last + 1]?.time ?? practice.song.durationSec) &&
    point.section.repeat === s.section.repeat;
}
