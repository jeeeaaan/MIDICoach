import type { Finger, Fingering, Hand } from "./fingering";
import { groupNotes } from "./motor/chords";
import type { NoteEvent, NoteGroup } from "./motor/types";
import { isBlackKey } from "./noteNames";

const FINGERS: readonly Finger[] = [1, 2, 3, 4, 5];
const KEY_POSITIONS = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
const LEGATO_OVERLAP_SEC = 0.08;
const PHRASE_REST_SEC = 0.75;

interface MelodyNote {
  id: string;
  position: number;
  black: boolean;
  gap: number;
  fixed: Finger | undefined;
}

interface ChordNote extends MelodyNote {
  held: boolean;
}

function makeNote(note: NoteEvent, id: string, hand: Hand, gap: number, fixed?: Finger): MelodyNote {
  const position = Math.floor(note.midi / 12) * 7 + KEY_POSITIONS[note.midi % 12];
  return { id, position: hand === "right" ? position : -position, black: isBlackKey(note.midi), gap, fixed };
}

function placementCost(note: MelodyNote, finger: Finger): number {
  if (note.fixed !== undefined && note.fixed !== finger) return Infinity;
  return note.black && (finger === 1 || finger === 5) ? 1.2 : 0;
}

function transitionCost(previous: MelodyNote, note: MelodyNote, from: Finger, to: Finger): number {
  const distance = note.position - previous.position;
  if (distance === 0) return from === to ? 0 : 0.9;

  // Invertir ambos desplazamientos al retroceder permite usar la misma regla en los dos sentidos.
  const goingOut = distance > 0;
  const reach = Math.abs(distance);
  const low = goingOut ? from : to;
  const high = goingOut ? to : from;
  if (high > low) {
    const stretch = reach - (high - low);
    return (stretch > 0 ? 0.65 : 0.45) * stretch ** 2;
  }

  if (high === 1 && low > 1 && low < 5 && reach <= 2) {
    const thumbOnBlack = goingOut ? note.black : previous.black;
    return 0.8 + 0.35 * Math.abs(3 - low) + (thumbOnBlack ? 1.5 : 0);
  }

  // Permite recolocar toda la mano en saltos y silencios, con menor costo si hay tiempo.
  return 1.1 + 2.5 * Math.max(0, 1 - note.gap / 0.35) + reach * 0.2;
}

function solveMelody(notes: MelodyNote[], hand: Hand, output: Map<string, Fingering>): void {
  if (notes.length === 0) return;
  fixRepeatedArpeggios(notes, hand);

  // Para cada nota y dedo guardamos el costo acumulado y el dedo anterior óptimo.
  let costs = FINGERS.map((finger) => placementCost(notes[0], finger) + Math.abs(finger - 3) * 0.03);
  const previousFingers: number[][] = [];
  for (let index = 1; index < notes.length; index++) {
    const note = notes[index];
    const previous = notes[index - 1];
    const parents: number[] = [];
    costs = FINGERS.map((finger) => {
      let best = Infinity;
      let parent = 0;
      for (const [candidateIndex, candidate] of FINGERS.entries()) {
        const score = costs[candidateIndex] + transitionCost(previous, note, candidate, finger);
        if (score < best) {
          best = score;
          parent = candidateIndex;
        }
      }
      parents.push(parent);
      return best + placementCost(note, finger);
    });
    previousFingers.push(parents);
  }

  let chosen = costs.indexOf(Math.min(...costs));
  for (let index = notes.length - 1; index >= 0; index--) {
    const { id } = notes[index];
    output.set(id, { hand, finger: FINGERS[chosen] });
    if (index > 0) chosen = previousFingers[index - 1][chosen];
  }
}

function solveChord(
  notes: ChordNote[],
  hand: Hand,
  suggestions: Map<string, Fingering>,
  broken = false,
): boolean {
  if (notes.length > FINGERS.length || notes.some((note) => note.held && note.fixed === undefined)) return false;
  notes.sort((a, b) => a.position - b.position);
  if (notes.some((note, i) => i > 0 && note.position === notes[i - 1].position)) return false;
  const wideArpeggio = broken && notes[notes.length - 1].position - notes[0].position >= 4;

  let bestCost = Infinity;
  let best: Finger[] = [];
  const chosen: Finger[] = [];
  function place(index: number, cost: number): void {
    if (cost >= bestCost) return;
    if (index === notes.length) {
      bestCost = cost;
      best = [...chosen];
      return;
    }
    const note = notes[index];
    for (const finger of FINGERS) {
      const previousFinger = chosen[index - 1] ?? 0;
      if (finger <= previousFinger) continue;
      // El pulgar puede abrirse más que los otros dedos. Acotamos la apertura total a una octava.
      const fits = chosen.every((earlier, i) => {
        const reach = note.position - notes[i].position;
        const limit = (finger - earlier) * 1.5 + (earlier === 1 ? 1.5 : 0);
        return reach <= Math.min(7, limit);
      });
      if (!fits) continue;
      // En un arpegio la apertura entre pulgar e índice permite abarcar más teclas.
      const thumbSpace = broken && previousFinger === 1 ? 1 : 0;
      const spacing = index ? note.position - notes[index - 1].position - (finger - previousFinger) - thumbSpace : 0;
      chosen.push(finger);
      const edgeCost = wideArpeggio && ((index === 0 && finger !== 1) ||
        (index === notes.length - 1 && finger !== 5)) ? 1 : 0;
      place(index + 1, cost + placementCost(note, finger) + edgeCost + 0.7 * spacing ** 2 + 0.03 * Math.abs(finger - 3));
      chosen.pop();
    }
  }

  place(0, 0);
  if (best.length !== notes.length) return false;
  notes.forEach((note, index) => {
    if (!note.held) suggestions.set(note.id, { hand, finger: best[index] });
  });
  return true;
}

/** Fija una posición de mano para acordes desplegados que se repiten dentro de una frase. */
function fixRepeatedArpeggios(notes: MelodyNote[], hand: Hand): void {
  for (let start = 0; start + 5 < notes.length; start++) {
    for (let period = 3; period <= 5 && start + 2 * period <= notes.length; period++) {
      const shape = notes.slice(start, start + period);
      const direction = Math.sign(shape[1].position - shape[0].position);
      if (!direction || !shape.every((n, i) => !i || Math.sign(n.position - shape[i - 1].position) === direction)) continue;
      let end = start + period;
      while (end < notes.length && notes[end].position === shape[(end - start) % period].position) end++;
      if (end - start < 2 * period) continue;

      const chord = shape.map(note => ({ ...note, held: false }));
      let compatible = true;
      for (let i = start; i < end; i++) {
        const finger = notes[i].fixed;
        if (finger === undefined) continue;
        const slot = chord[(i - start) % period];
        if (slot.fixed !== undefined && slot.fixed !== finger) {
          compatible = false;
          break;
        }
        slot.fixed = finger;
      }
      const position = new Map<string, Fingering>();
      if (compatible && solveChord(chord, hand, position, true)) {
        for (let i = start; i < end; i++) {
          notes[i].fixed = position.get(shape[(i - start) % period].id)!.finger;
        }
      }
      start = end - 1;
      break;
    }
  }
}

export interface FingeringFragment {
  start: number;
  end: number;
}

export function fingeringGroups(notes: readonly NoteEvent[], fragment?: FingeringFragment): NoteGroup[] {
  const groups = groupNotes(notes);
  return fragment ? groups.filter((group) => group.time >= fragment.start && group.time <= fragment.end) : groups;
}

/** Genera propuestas para una mano sobre las notas ya adaptadas al teclado. */
export function suggestFingering(
  notes: readonly NoteEvent[],
  hand: Hand,
  manual: ReadonlyMap<string, Fingering | null>,
  fragment?: FingeringFragment,
  previousSuggestions: ReadonlyMap<string, Fingering> = new Map(),
): { suggestions: Map<string, Fingering>; skipped: number } {
  const suggestions = new Map<string, Fingering>();
  const groups = fingeringGroups(notes, fragment);
  let phrase: MelodyNote[] = [];
  let active = fragment ? notes.filter((note) => {
    const id = note.sourceId ?? "";
    const fingering = manual.get(id) ?? previousSuggestions.get(id);
    return note.time < fragment.start && note.time + note.duration > fragment.start && fingering?.hand === hand;
  }) : [];
  let previousEnd = -Infinity;
  let skipped = 0;

  for (const group of groups) {
    const gap = group.time - previousEnd;
    active = active.filter((note) => note.time + note.duration > group.time + LEGATO_OVERLAP_SEC);
    const attacks = group.notes.filter((note) => {
      const edit = manual.get(note.sourceId ?? "");
      return !edit || edit.hand === hand;
    });
    const newNotes = attacks.flatMap((note) => note.sourceId
      ? [makeNote(note, note.sourceId, hand, gap, manual.get(note.sourceId)?.finger)]
      : []);
    const single = active.length === 0 && attacks.length === 1 && newNotes.length === 1;
    if (!single || gap >= PHRASE_REST_SEC) {
      solveMelody(phrase, hand, suggestions);
      phrase = [];
    }
    if (single) {
      phrase.push(newNotes[0]);
    } else if (attacks.length > 0) {
      const held = active.map((note): ChordNote => {
        const id = note.sourceId ?? "";
        const fixed = (manual.get(id) ?? suggestions.get(id)
          ?? (fragment && note.time < fragment.start ? previousSuggestions.get(id) : undefined))?.finger;
        return { ...makeNote(note, id, hand, gap, fixed), held: true };
      });
      const chord = [...held, ...newNotes.map((note): ChordNote => ({ ...note, held: false }))];
      if (newNotes.length !== attacks.length || !solveChord(chord, hand, suggestions)) skipped += attacks.length;
    }
    active.push(...attacks);
    for (const note of group.notes) previousEnd = Math.max(previousEnd, note.time + note.duration);
  }

  solveMelody(phrase, hand, suggestions);
  return { suggestions, skipped };
}
