import type { EngineEvent, NoteGroup } from "./motor";
import { PassageRecorder } from "./passageLog";

const PASSAGE_SECONDS = 4;

interface Passage {
  from: number;
  to: number;
  wrong: number;
  timeouts: number;
  rhythm?: number;
}

export function passageErrors(p: Passage) {
  return p.wrong + p.timeouts + (p.rhythm ?? 0);
}

export class PracticeReport {
  private readonly passages = new Map<number, Passage>();
  private recorder: PassageRecorder | undefined = new PassageRecorder();
  laps = 0;
  completed = 0;
  wrong = 0;
  timeouts = 0;

  groupErrors() {
    return this.recorder?.snapshot();
  }

  finishLap() {
    this.laps++;
    this.recorder?.finishLap();
  }

  snapshot() {
    return { laps: this.laps, completed: this.completed, wrong: this.wrong, timeouts: this.timeouts,
      passages: Array.from(this.passages.values(), p => ({ ...p })),
      ...(this.recorder && { groupErrors: this.groupErrors() }) };
  }

  restore(data: ReturnType<PracticeReport["snapshot"]>): void {
    this.reset();
    this.laps = data.laps;
    this.completed = data.completed;
    this.wrong = data.wrong;
    this.timeouts = data.timeouts;
    this.recorder = data.groupErrors ? new PassageRecorder(data.groupErrors) : undefined;
    for (const p of data.passages) this.passages.set(Math.floor(p.from / PASSAGE_SECONDS), { ...p });
  }

  record(event: EngineEvent): void {
    if (event.type === "groupCompleted") {
      this.completed += event.played ?? event.group.notes.length;
      if (!event.timing || event.timing === "onTime") return;
    } else if (event.type !== "wrongNote" && event.type !== "chordWindowExpired") return;
    const time = event.group.time;
    this.recorder?.add(time, event.type === "wrongNote" ? "wrong" :
      event.type === "chordWindowExpired" ? "timeouts" : "rhythm");
    const index = Math.floor(time / PASSAGE_SECONDS);
    const passage: Passage = this.passages.get(index) ?? { from: time, to: time, wrong: 0, timeouts: 0 };
    passage.from = Math.min(passage.from, time);
    passage.to = Math.max(passage.to, time);
    if (event.type === "groupCompleted") passage.rhythm = (passage.rhythm ?? 0) + 1;
    else {
      const kind = event.type === "wrongNote" ? "wrong" : "timeouts";
      passage[kind]++;
      this[kind]++;
    }
    this.passages.set(index, passage);
  }

  hardestPassages(): Passage[] {
    return [...this.passages.values()]
      .sort((a, b) => passageErrors(b) - passageErrors(a) || a.from - b.from)
      .slice(0, 5);
  }

  /** El contexto se limita a los grupos de la sesión, incluso en un tramo A–B. */
  reviewRange(groups: readonly NoteGroup[], focus?: number): { from: number; to: number } | null {
    const hardest = focus === undefined ? this.hardestPassages()[0] : { from: focus, to: focus };
    if (!hardest) return null;
    const first = groups.findIndex(group => group.time === hardest.from);
    const last = groups.findIndex(group => group.time === hardest.to);
    if (first < 0 || last < first) return null;
    return {
      from: groups[Math.max(0, first - 1)].time,
      to: groups[Math.min(groups.length - 1, last + 1)].time,
    };
  }

  reset(): void {
    this.recorder = new PassageRecorder();
    this.laps = 0;
    this.completed = 0;
    this.wrong = 0;
    this.timeouts = 0;
    this.passages.clear();
  }
}
