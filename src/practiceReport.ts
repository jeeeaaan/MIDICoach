import type { EngineEvent } from "./motor";

const PASSAGE_SECONDS = 4;

interface Passage {
  from: number;
  to: number;
  wrong: number;
  timeouts: number;
}

export class PracticeReport {
  private readonly passages = new Map<number, Passage>();
  laps = 0;
  wrong = 0;
  timeouts = 0;

  record(event: EngineEvent): void {
    if (event.type !== "wrongNote" && event.type !== "chordWindowExpired") return;
    const time = event.group.time;
    const index = Math.floor(time / PASSAGE_SECONDS);
    const passage = this.passages.get(index) ?? { from: time, to: time, wrong: 0, timeouts: 0 };
    passage.from = Math.min(passage.from, time);
    passage.to = Math.max(passage.to, time);
    const kind = event.type === "wrongNote" ? "wrong" : "timeouts";
    passage[kind]++;
    this[kind]++;
    this.passages.set(index, passage);
  }

  hardestPassages(): Passage[] {
    return [...this.passages.values()]
      .sort((a, b) => (b.wrong + b.timeouts) - (a.wrong + a.timeouts) || a.from - b.from)
      .slice(0, 5);
  }

  reset(): void {
    this.laps = 0;
    this.wrong = 0;
    this.timeouts = 0;
    this.passages.clear();
  }
}
