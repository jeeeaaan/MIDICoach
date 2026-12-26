import type { EngineSnapshot, NoteEvent } from "../motor/types";
import type { ImportedScore, Occurrence } from "./model";

export type Highlight = "pending" | "matched" | "playing";
export interface Position {
  visitIndex: number;
  anchor?: string;
  highlights: Map<string, Highlight>;
  finished: boolean;
}

function lastAt<T extends { time: number }>(items: T[], time: number): number {
  let lo = 0, hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Proyecta el reloj del motor sobre la escritura, sin un segundo temporizador.
 * En una ligadura se pide solo el ataque, pero se iluminan sus tramos al escuchar. */
export function scoreFollower(score: Pick<ImportedScore, "visits" | "occurrences">,
  notes: readonly NoteEvent[], omitted: readonly NoteEvent[], continuous: boolean, visits?: [number, number]) {
  const attacks = new Map<string, Occurrence>();
  const byVisit = score.visits.map((): Occurrence[] => []);
  const shifts = new Map<string, number | "omitted">();
  const adaptation = new Map<string, number | "omitted">();
  for (const note of notes) {
    if (note.originalMidi !== undefined) shifts.set(note.sourceId!, (note.midi - note.originalMidi) / 12);
  }
  for (const note of omitted) shifts.set(note.sourceId!, "omitted");
  for (const occurrence of score.occurrences) {
    const { sourceId, writtenId, visitIndex } = occurrence;
    byVisit[visitIndex].push(occurrence);
    if (!attacks.has(sourceId)) attacks.set(sourceId, occurrence);
    const shift = shifts.get(sourceId);
    if (shift !== undefined) adaptation.set(writtenId, shift);
  }

  let previous: Position | undefined;
  let previousKey = "";
  let expires = Infinity;
  let previousTime = -Infinity;
  function locate(snap: EngineSnapshot): Position {
    const { time, currentGroup, matchedMidis } = snap;
    const finished = snap.state === "finished";
    const group = continuous || finished ? null : currentGroup;
    const visitIndex = Math.min(visits?.[1] ?? Infinity, Math.max(visits?.[0] ?? 0, lastAt(score.visits, time)));
    const events = byVisit[visitIndex];
    const index = lastAt(events, time);
    const key = [visitIndex, index, group?.index, matchedMidis.join(","), snap.state].join("/");
    if (previous && previousKey === key && time >= previousTime && time < expires) return previous;
    previousKey = key;
    previousTime = time;
    expires = Infinity;
    const position: Position = { visitIndex, highlights: new Map(), finished };
    if (!finished && index >= 0) position.anchor = events[index].writtenId;
    if (group) {
      // El siguiente acorde puede estar en otro sistema. Anticipar su color, pero
      // dejar el cursor en el compás que aún suena hasta alcanzar el ataque.
      let atAttack = time >= group.time || matchedMidis.length > 0;
      for (const note of group.notes) {
        const attack = attacks.get(note.sourceId!);
        if (!attack) continue;
        if (atAttack) {
          position.visitIndex = attack.visitIndex;
          position.anchor = attack.writtenId;
          atAttack = false;
        }
        position.highlights.set(attack.writtenId, matchedMidis.includes(note.midi) ? "matched" : "pending");
      }
    } else if (!finished && index >= 0) {
      for (let i = 0; i <= index; i++) {
        const event = events[i];
        const end = event.time + event.duration;
        if (end <= time) continue;
        expires = Math.min(expires, end);
        position.highlights.set(event.writtenId, "playing");
      }
    }
    previous = position;
    return position;
  }
  return { adaptation, locate };
}
