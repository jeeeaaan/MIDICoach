import type { ParsedTrack } from "../midiFile";
import type { NoteEvent } from "../motor/types";
import { BeatMap } from "../motor/beatMap";
import { limits, requireScore, type MeasureVisit, type Occurrence, type WrittenPart } from "./model";

const EPS = 1e-8;
const DEFAULT_BPM = 120;

function itinerary(part: WrittenPart) {
  const visits: MeasureVisit[] = [];
  const tempos: { ticks: number; bpm: number }[] = [];
  const meters: { ticks: number; timeSignature: number[]; beatOffset: number }[] = [];
  let quarter = 0;
  let begin = 0;
  let open = false;
  let count = 0;
  let bpm = DEFAULT_BPM;
  let entryTempo = DEFAULT_BPM;

  function visit(index: number, pass: number) {
    const bar = part.measures[index];
    count += bar.events.length + bar.tempos.length;
    requireScore(visits.length < limits.visits && count <= limits.occurrences, "complex");
    visits.push({ measureIndex: index, pass, quarter, time: 0, duration: 0 });
    const [n, d] = bar.meter;
    const pickup = index === 0 || bar.implicit;
    const missing = pickup ? Math.max(0, n - bar.length * d / 4) : 0;
    meters.push({ ticks: quarter, timeSignature: bar.meter, beatOffset: missing < EPS ? 0 : missing });
    // Al volver a la barra de repetición también vuelve el tempo de entrada.
    if (index === begin) {
      if (pass === 1) entryTempo = bpm;
      else bpm = entryTempo;
      tempos.push({ ticks: quarter, bpm });
    }
    for (const change of bar.tempos) {
      tempos.push({ ticks: quarter + change.offset, bpm: change.bpm });
      bpm = change.bpm;
    }
    quarter += bar.length;
  }

  for (const [i, bar] of part.measures.entries()) {
    if (bar.repeatStart) {
      requireScore(!open, "jumps");
      begin = i;
      open = true;
    }
    visit(i, 1);
    if (bar.repeatTimes) {
      for (let pass = 2; pass <= bar.repeatTimes; pass++) {
        for (let j = begin; j <= i; j++) visit(j, pass);
      }
      open = false;
      begin = i + 1;
    }
  }
  requireScore(!open, "jumps");
  // Una unidad de la cuadrícula es una negra. Las divisiones ya se normalizaron por compás.
  const beats = new BeatMap(1, tempos, meters);
  for (const visit of visits) {
    visit.time = beats.secondsAtTick(visit.quarter);
    visit.duration = beats.secondsAtTick(visit.quarter + part.measures[visit.measureIndex].length) - visit.time;
  }
  const initial = part.measures[0].tempos.filter(t => t.offset === 0).at(-1);
  return { visits, beats, durationSec: beats.secondsAtTick(quarter), bpm: initial?.bpm ?? DEFAULT_BPM, defaultTempo: !initial };
}

export function sequence(part: WrittenPart, name: string) {
  const { visits, beats, durationSec, bpm, defaultTempo } = itinerary(part);
  const tracks: ParsedTrack[] = Array.from({ length: part.staves }, (_, index) => ({
    index, name: part.name, program: 0, instrument: "acoustic grand piano",
    percussion: false, noteCount: 0, notes: [],
  }));
  const occurrences: Occurrence[] = [];
  const ties = new Map<string, { note: NoteEvent; end: number }>();
  let totalNotes = 0;
  for (const [visitIndex, visit] of visits.entries()) {
    const bar = part.measures[visit.measureIndex];
    const ordered = [...bar.events].sort((a, b) => a.offset - b.offset);
    for (const event of ordered) {
      if (!event.pitch) continue;
      const { midi } = event.pitch;
      const track = tracks[event.staff - 1];
      const start = visit.quarter + event.offset;
      const end = start + event.length;
      const time = beats.secondsAtTick(start);
      const off = beats.secondsAtTick(end);
      const key = [event.staff, event.voice, midi].join(":");
      const pending = ties.get(key);
      let note: NoteEvent;
      if (event.tieStop) {
        requireScore(pending && Math.abs(pending.end - start) < EPS, "tie");
        note = pending.note;
        note.duration = off - note.time;
        ties.delete(key);
      } else {
        requireScore(!pending, "tie");
        const sourceId = track.index + ":" + track.noteCount++;
        note = { time, duration: off - time, midi, track: track.index, sourceId, velocity: 0.8 };
        track.notes.push(note);
        totalNotes++;
      }
      occurrences.push({ writtenId: event.id, sourceId: note.sourceId!, visitIndex, time, duration: off - time });
      if (event.tieStart) ties.set(key, { note, end });
    }
  }
  requireScore(ties.size === 0, "tie");
  requireScore(totalNotes, "silent");
  const song = { name, beats, durationSec, bpm, totalNotes, tracks: tracks.filter(t => t.noteCount), percussion: [] };
  return { song, visits, occurrences, defaultTempo };
}
