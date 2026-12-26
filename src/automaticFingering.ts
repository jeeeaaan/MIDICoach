import { visibleFingering, type Finger, type Fingering, type GenerationHand, type Hand, type SongFingering } from "./fingering";
import type { KeyRange } from "./motor/octaves";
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
  overlapCosts?: number[];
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
  return (note.black && (finger === 1 || finger === 5) ? 1.2 : 0) + (note.overlapCosts?.[finger - 1] ?? 0);
}

function fitsTogether(low: Finger, high: Finger, distance: number): boolean {
  return high > low && distance <= Math.min(7, (high - low) * 1.5 + (low === 1 ? 1.5 : 0));
}

// Penaliza los dedos que bloquearían ataques posteriores mientras esta tecla sigue pulsada.
function scoreHeldNote(note: MelodyNote, event: NoteEvent, groups: NoteGroup[], index: number,
  hand: Hand, manual: ReadonlyMap<string, Fingering | null>): void {
  const end = event.time + event.duration - LEGATO_OVERLAP_SEC;
  for (let i = index + 1; i < groups.length && groups[i].time < end; i++) {
    const attacks = groups[i].notes.filter(n => {
      const edit = manual.get(n.sourceId ?? "");
      return !edit || edit.hand === hand;
    });
    if (attacks.some(n => n.midi === event.midi)) break;
    for (const next of attacks) {
      const other = makeNote(next, next.sourceId ?? "", hand, 0, manual.get(next.sourceId ?? "")?.finger);
      const distance = other.position - note.position;
      note.overlapCosts ??= FINGERS.map(() => 0);
      for (const finger of FINGERS) {
        const reachable = FINGERS.some(f => (!other.fixed || f === other.fixed) && (distance > 0
          ? fitsTogether(finger, f, distance) : fitsTogether(f, finger, -distance)));
        if (!reachable) note.overlapCosts[finger - 1] += 12;
      }
    }
  }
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
        return fitsTogether(earlier, finger, reach);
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

export function generateTrackFingering(
  state: SongFingering, playable: readonly NoteEvent[], track: number, range: KeyRange,
  hand: GenerationHand, fragment?: FingeringFragment,
): { applied: number; skipped: number } {
  const notes = playable.filter(note => note.track === track);
  const previous = fragment ? visibleFingering(state) : undefined;
  const fixed = state.written ? new Map([...state.written, ...state.manual]) : state.manual;
  const { suggestions, skipped } = hand === "both"
    ? suggestBothHands(notes, fixed, fragment, previous)
    : suggestFingering(notes, hand, fixed, fragment, previous);
  if (fragment) {
    // Una pista editada por tramos puede mezclar varias elecciones de mano.
    state.wholeTracks?.delete(track);
    for (const group of fingeringGroups(notes, fragment)) {
      for (const note of group.notes) if (note.sourceId) state.automatic.delete(note.sourceId);
    }
  } else {
    state.wholeTracks ??= new Map();
    state.wholeTracks.set(track, { lo: range.lo, hi: range.hi, hand });
    // También se descartan las propuestas de teclas que ya no caben.
    for (const id of state.automatic.keys()) {
      if (state.trackOf ? state.trackOf.get(id) === track : id.startsWith(`${track}:`)) state.automatic.delete(id);
    }
  }
  let applied = 0;
  for (const [id, suggestion] of suggestions) {
    if (fixed.get(id)) continue;
    state.automatic.set(id, suggestion);
    if (!state.manual.has(id)) applied++;
  }
  return { applied, skipped };
}

export function refreshTrackFingerings(
  state: SongFingering, playable: readonly NoteEvent[], tracks: ReadonlySet<number>, range: KeyRange,
): boolean {
  let changed = false;
  for (const track of tracks) {
    const saved = state.wholeTracks?.get(track);
    if (!saved || (saved.lo === range.lo && saved.hi === range.hi)) continue;
    generateTrackFingering(state, playable, track, range, saved.hand);
    changed = true;
  }
  return changed;
}

interface HandPosition {
  sounding: readonly NoteEvent[];
  center: number;
  lastAttack: number;
}

interface HandSplit {
  left: HandPosition;
  right: HandPosition;
  leftAttacks: NoteEvent[];
  rightAttacks: NoteEvent[];
  cost: number;
  previous?: HandSplit;
}

const HAND_SEARCH_WIDTH = 12;

function updateHandPosition(previous: HandPosition, attacks: NoteEvent[], time: number): HandPosition {
  const sounding = previous.sounding.filter(note => note.time + note.duration > time + LEGATO_OVERLAP_SEC);
  if (!attacks.length) return { ...previous, sounding };
  sounding.push(...attacks);
  const pitches = sounding.map(note => note.midi);
  return { sounding, center: (Math.min(...pitches) + Math.max(...pitches)) / 2, lastAttack: time };
}

function handCost(previous: HandPosition, next: HandPosition, attacks: NoteEvent[], time: number): number {
  if (!attacks.length) return 0;
  const pitches = new Set(next.sounding.map(note => note.midi));
  const span = Math.max(...pitches) - Math.min(...pitches);
  const movement = Math.abs(next.center - previous.center);
  const rest = time - previous.lastAttack;
  // Favorece mantener la posición entre ataques cercanos y penaliza aperturas con teclas aún pulsadas.
  // Una apertura mayor de una octava no se puede resolver en solveChord.
  return 0.13 * span + 3 * Math.max(0, span - 12) ** 2
    + 12 * Math.max(0, pitches.size - FINGERS.length)
    + movement * (0.08 + 0.5 * Math.max(0, 1 - rest / PHRASE_REST_SEC));
}

// Al perder la octava grave, el bajo puede quedar solo. Evita abrir la
// izquierda una quinta o más por una nota breve que cabe en la derecha.
function bassStretchCost(left: HandPosition, right: HandPosition, attacks: NoteEvent[], time: number): number {
  let cost = 0;
  for (const attack of attacks) {
    if (right.sounding.length >= FINGERS.length ||
        right.sounding.some(note => Math.abs(note.midi - attack.midi) > 12)) continue;
    for (const bass of left.sounding) {
      if (bass.time + bass.duration - time >= 2 * attack.duration) {
        cost = Math.max(cost, attack.midi - bass.midi - 6);
      }
    }
  }
  return cost;
}

function splitHands(groups: NoteGroup[], fixed: ReadonlyMap<string, Fingering | null>): HandSplit[] {
  let beam: HandSplit[] = [{
    left: { sounding: [], center: 48, lastAttack: -Infinity },
    right: { sounding: [], center: 67, lastAttack: -Infinity },
    leftAttacks: [], rightAttacks: [], cost: 0,
  }];
  for (const group of groups) {
    const free: NoteEvent[] = [];
    const leftFixed: NoteEvent[] = [];
    const rightFixed: NoteEvent[] = [];
    for (const note of [...group.notes].sort((a, b) => a.midi - b.midi)) {
      const hand = fixed.get(note.sourceId ?? "")?.hand;
      if (hand === "left") leftFixed.push(note);
      else if (hand === "right") rightFixed.push(note);
      else free.push(note);
    }
    const candidates: HandSplit[] = [];
    // Cada corte asigna las notas libres más graves a la izquierda. Los dedos manuales pueden cruzar el corte.
    for (let cut = 0; cut <= free.length; cut++) {
      if (cut > 0 && free[cut - 1].midi === free[cut]?.midi) continue;
      const leftAttacks = [...leftFixed, ...free.slice(0, cut)];
      const rightAttacks = [...rightFixed, ...free.slice(cut)];
      for (const previous of beam) {
        const left = updateHandPosition(previous.left, leftAttacks, group.time);
        const right = updateHandPosition(previous.right, rightAttacks, group.time);
        const crossing = left.sounding.length && right.sounding.length ? Math.max(0, left.center - right.center) : 0;
        const cost = previous.cost + handCost(previous.left, left, leftAttacks, group.time)
          + handCost(previous.right, right, rightAttacks, group.time) + 0.5 * crossing
          + bassStretchCost(left, right, leftAttacks, group.time);
        candidates.push({ left, right, leftAttacks, rightAttacks, cost, previous });
      }
    }
    candidates.sort((a, b) => a.cost - b.cost);
    const seen = new Set<string>();
    beam = [];
    for (const candidate of candidates) {
      const key = [candidate.left, candidate.right].map(position => [
        position.center, position.lastAttack,
        ...position.sounding.map(note => `${note.midi}@${note.time + note.duration}`).sort(),
      ].join(",")).join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      beam.push(candidate);
      if (beam.length === HAND_SEARCH_WIDTH) break;
    }
  }
  const path: HandSplit[] = [];
  for (let split: HandSplit | undefined = beam[0]; split?.previous; split = split.previous) path.push(split);
  return path.reverse();
}

export function suggestBothHands(
  notes: readonly NoteEvent[],
  manual: ReadonlyMap<string, Fingering | null>,
  fragment?: FingeringFragment,
  previousSuggestions: ReadonlyMap<string, Fingering> = new Map(),
): { suggestions: Map<string, Fingering>; skipped: number } {
  const groups = fingeringGroups(notes);
  const fixed = new Map(manual);
  if (fragment) {
    for (const note of notes) {
      const id = note.sourceId;
      if (!id || fixed.has(id) || note.time >= fragment.start || note.time + note.duration <= fragment.start) continue;
      const previous = previousSuggestions.get(id);
      if (previous) fixed.set(id, previous);
    }
  }
  const path = splitHands(groups, fixed);
  const forHand = (hand: Hand) => groups.flatMap((group, index) => {
    const attacks = hand === "left" ? path[index].leftAttacks : path[index].rightAttacks;
    return attacks.length ? [{ ...group, notes: attacks }] : [];
  });
  const left = solveHand(forHand("left"), "left", fixed);
  const right = solveHand(forHand("right"), "right", fixed);
  const all = new Map([...left.suggestions, ...right.suggestions]);
  const suggestions = new Map<string, Fingering>();
  let skipped = 0;
  for (const group of groups) {
    if (fragment && (group.time < fragment.start || group.time > fragment.end)) continue;
    for (const note of group.notes) {
      const id = note.sourceId ?? "";
      const suggestion = all.get(id);
      if (suggestion) suggestions.set(id, suggestion);
      else if (!manual.has(id)) skipped++;
    }
  }
  return { suggestions, skipped };
}

/** Genera propuestas para una mano sobre las notas ya adaptadas al teclado. */
export function suggestFingering(
  notes: readonly NoteEvent[],
  hand: Hand,
  manual: ReadonlyMap<string, Fingering | null>,
  fragment?: FingeringFragment,
  previousSuggestions: ReadonlyMap<string, Fingering> = new Map(),
): { suggestions: Map<string, Fingering>; skipped: number } {
  const active = fragment ? notes.filter((note) => {
    const id = note.sourceId ?? "";
    const fingering = manual.get(id) ?? previousSuggestions.get(id);
    return note.time < fragment.start && note.time + note.duration > fragment.start && fingering?.hand === hand;
  }) : [];
  return solveHand(fingeringGroups(notes, fragment), hand, manual, active, previousSuggestions);
}

function solveHand(
  groups: NoteGroup[],
  hand: Hand,
  manual: ReadonlyMap<string, Fingering | null>,
  active: NoteEvent[] = [],
  previousSuggestions: ReadonlyMap<string, Fingering> = new Map(),
): { suggestions: Map<string, Fingering>; skipped: number } {
  const suggestions = new Map<string, Fingering>();
  const initialHeld = new Set(active);
  let phrase: MelodyNote[] = [];
  let previousEnd = -Infinity;
  let skipped = 0;

  for (const [index, group] of groups.entries()) {
    const gap = group.time - previousEnd;
    const attacks = group.notes.filter((note) => {
      const edit = manual.get(note.sourceId ?? "");
      return !edit || edit.hand === hand;
    });
    const attackedKeys = new Set(attacks.map(note => note.midi));
    active = active.filter(note => !attackedKeys.has(note.midi) && note.time + note.duration > group.time + LEGATO_OVERLAP_SEC);
    const newNotes = attacks.flatMap(note => {
      if (!note.sourceId) return [];
      const entry = makeNote(note, note.sourceId, hand, gap, manual.get(note.sourceId)?.finger);
      scoreHeldNote(entry, note, groups, index, hand, manual);
      return [entry];
    });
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
          ?? (initialHeld.has(note) ? previousSuggestions.get(id) : undefined))?.finger;
        return { ...makeNote(note, id, hand, gap, fixed), held: true };
      });
      const chord = [...held, ...newNotes.map((note): ChordNote => ({ ...note, held: false }))];
      if (newNotes.length !== attacks.length || !solveChord(chord, hand, suggestions)) {
        // Si el ataque excede la apertura, conserva la voz sostenida para los grupos siguientes.
        const sustained = chord.filter(note => note.held || note.overlapCosts || note.fixed !== undefined);
        const lastingAttacks = sustained.filter(note => !note.held).length;
        const partial = newNotes.length === attacks.length && newNotes.some(note => note.overlapCosts)
          && lastingAttacks < attacks.length
          && solveChord(sustained, hand, suggestions);
        skipped += attacks.length - (partial ? lastingAttacks : 0);
      }
    }
    active.push(...attacks);
    for (const note of group.notes) previousEnd = Math.max(previousEnd, note.time + note.duration);
  }

  solveMelody(phrase, hand, suggestions);
  return { suggestions, skipped };
}
