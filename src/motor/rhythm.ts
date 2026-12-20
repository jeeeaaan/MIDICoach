import type { NoteGroup, Timing } from "./types";

export const ON_TIME_MS = 80;
export const MATCH_MS = 200;
const EPS = 1e-6;

/** Puede haber varias ventanas abiertas, incluso para repeticiones de la misma tecla. */
export class RhythmJudge {
  private readonly hits = new Map<number, Map<number, number>>();
  private readonly elapsedBeforeChange = new Map<number, { position: number; ms: number }>();

  reset(): void {
    this.hits.clear();
    this.elapsedBeforeChange.clear();
  }

  private offset(group: NoteGroup, time: number, rate: number): number {
    const before = this.elapsedBeforeChange.get(group.index);
    return (before?.ms ?? 0) + (time - (before?.position ?? group.time)) * 1000 / rate;
  }

  // Al bajar la velocidad después del pulso, los milisegundos ya transcurridos siguen valiendo lo mismo.
  changingRate(groups: readonly NoteGroup[], index: number, time: number, oldRate: number) {
    for (let i = index; i < groups.length && groups[i].time <= time; i++) {
      const ms = this.offset(groups[i], time, oldRate);
      this.elapsedBeforeChange.set(i, { position: time, ms });
    }
  }

  matched(index: number): number[] {
    return [...(this.hits.get(index)?.keys() ?? [])].sort((a, b) => a - b);
  }

  press(groups: readonly NoteGroup[], index: number, midi: number, time: number, rate: number) {
    let target: NoteGroup | undefined;
    let offset = Infinity;
    let nearest: NoteGroup | undefined;
    let distance = Infinity;
    let duplicate = false;
    for (let i = index; i < groups.length; i++) {
      const group = groups[i];
      const ms = this.offset(group, time, rate);
      if (ms < -MATCH_MS - EPS) break;
      if (ms > MATCH_MS + EPS) continue;
      if (Math.abs(ms) < distance) {
        nearest = group;
        distance = Math.abs(ms);
      }
      if (!group.midis.includes(midi)) continue;
      if (this.hits.get(i)?.has(midi)) {
        duplicate = true;
        continue;
      }
      if (Math.abs(ms) + EPS < Math.abs(offset)) {
        target = group;
        offset = ms;
      }
    }
    if (!target) return nearest && !duplicate ? { type: "wrongNote" as const, group: nearest, midi } : null;
    const hits = this.hits.get(target.index) ?? new Map<number, number>();
    hits.set(midi, offset);
    this.hits.set(target.index, hits);
    return { type: "noteMatched" as const, group: target, midi };
  }

  /** Un acorde se evalúa una sola vez, según su ataque más alejado del pulso. */
  evaluate(group: NoteGroup, time: number, rate: number) {
    const hits = this.hits.get(group.index);
    const played = hits?.size ?? 0;
    const elapsed = this.offset(group, time, rate);
    if (elapsed < -EPS) return null;
    let timing: Timing = "missed";
    if (hits && played === group.midis.length) {
      let worst = 0;
      for (const ms of hits.values()) if (Math.abs(ms) > Math.abs(worst)) worst = ms;
      timing = Math.abs(worst) <= ON_TIME_MS + EPS ? "onTime" : worst < 0 ? "early" : "late";
    } else if (elapsed <= MATCH_MS + EPS) return null;
    this.hits.delete(group.index);
    this.elapsedBeforeChange.delete(group.index);
    return { timing, played };
  }
}
