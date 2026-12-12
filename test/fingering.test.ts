import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fingeringGroups, generateTrackFingering, refreshTrackFingerings, suggestBothHands, suggestFingering,
} from "../src/automaticFingering";
import { demoSong } from "../src/demo";
import {
  DEMO_FINGERING, indexFingeringNotes, midiFingeringKey, parseFingering,
  readSongFingering, serializeSongFingering, visibleFingering,
} from "../src/fingering";
import type { Fingering } from "../src/fingering";
import { adaptNotesToRange } from "../src/motor";
import type { NoteEvent } from "../src/motor";

test("distingue notas repetidas y conserva los dedos al transponer un acorde", () => {
  const song = demoSong();
  indexFingeringNotes(song.tracks);
  const [lead, bass] = song.tracks;
  assert.equal(lead!.notes[0]!.midi, lead!.notes[1]!.midi);
  assert.notEqual(lead!.notes[0]!.sourceId, lead!.notes[1]!.sourceId);

  const { notes } = adaptNotesToRange(bass!.notes, { lo: 48, hi: 72 });
  assert.deepEqual(notes.slice(0, 3).map((note) => note.midi), [60, 64, 67]);
  assert.deepEqual(
    notes.slice(0, 3).map((note) => DEMO_FINGERING.get(note.sourceId!)),
    [
      { hand: "left", finger: 5 },
      { hand: "left", finger: 3 },
      { hand: "left", finger: 1 },
    ],
  );
});

test("usa el contenido del MIDI como clave y restaura las asignaciones válidas", () => {
  const file = Uint8Array.of(77, 84, 104, 100);
  assert.equal(midiFingeringKey(file.buffer), midiFingeringKey(file.slice().buffer));
  assert.notEqual(midiFingeringKey(file.buffer), midiFingeringKey(Uint8Array.of(77, 84, 104, 101).buffer));
  assert.deepEqual(parseFingering(JSON.stringify(Object.fromEntries(DEMO_FINGERING))), DEMO_FINGERING);
  assert.deepEqual(parseFingering("{}"), new Map());
  assert.deepEqual(parseFingering('{"1:0":{"hand":"left","finger":7}}'), new Map());
  assert.equal(parseFingering("{"), null);
});

const melody = (midis: number[]): NoteEvent[] => midis.map((midi, index) => ({
  midi, sourceId: `0:${index}`, time: index * 0.25, duration: 0.2,
}));

test("al omitir Sol#1, la izquierda sostiene Sol#2 y la derecha conserva el arpegio", () => {
  const passage = melody([56, 60, 66, 56, 61, 64, 56, 61, 63, 54, 60, 63]);
  for (const time of [0, 1.5]) {
    for (const midi of [32, 44]) passage.push({ midi, time, duration: 1.5 });
  }
  // El extremo agudo impide que se transponga la pista entera.
  passage.push({ midi: 96, time: 5, duration: 0.2 });
  const track = passage.map((n, i) => ({ ...n, track: 0, sourceId: `0:${i}` }));
  const wide = { lo: 21, hi: 108 };
  const small = { lo: 36, hi: 96 };
  const { notes, omitted } = adaptNotesToRange(track, small);
  assert.deepEqual(omitted.map(n => n.midi), [32, 32]);
  const state = readSongFingering(null, null, false);
  generateTrackFingering(state, track, 0, wide, "both");
  assert.equal(state.automatic.get("0:13")?.finger, 1);
  const restored = readSongFingering(serializeSongFingering(state), null, false);
  const selected = new Set([0]);
  assert.equal(refreshTrackFingerings(restored, notes, selected, small), true);
  assert.equal(refreshTrackFingerings(restored, notes, selected, small), false);
  for (const note of omitted) assert.equal(restored.automatic.has(note.sourceId!), false);
  for (const id of ["0:13", "0:15"]) {
    assert.equal(restored.automatic.get(id)?.hand, "left");
    assert.ok([2, 3, 4].includes(restored.automatic.get(id)!.finger));
  }
  for (const note of track.slice(0, 12)) assert.equal(restored.automatic.get(note.sourceId)?.hand, "right");
  refreshTrackFingerings(restored, track, selected, wide);
  assert.deepEqual(restored.automatic, state.automatic);
});

test("la izquierda puede tomar el arpegio si la derecha tendría que abrir más de una octava", () => {
  const notes = [59, 62, 66, 59, 62, 66, 59, 63, 66, 59, 63, 66, 59, 64, 67]
    .map((midi, i) => ({ midi, time: i * 0.39, duration: 0.39, sourceId: `0:${i}` }));
  notes.push(
    { midi: 47, time: 0, duration: 5.85, sourceId: "0:15" },
    { midi: 71, time: 9 * 0.39, duration: 1.17, sourceId: "0:16" },
    { midi: 72, time: 12 * 0.39, duration: 3.5, sourceId: "0:17" },
  );
  const { suggestions, skipped } = suggestBothHands(notes, new Map());
  assert.equal(skipped, 0);
  assert.equal(suggestions.get("0:9")?.hand, "right");
  assert.deepEqual(suggestions.get("0:12"), { hand: "left", finger: 1 });
  assert.deepEqual(suggestions.get("0:15"), { hand: "left", finger: 5 });
});

test("cambiar el rango preserva correcciones, borrados, otras pistas y tramos personalizados", () => {
  const track = melody([32, 44, 46, 96]).map(n => ({ ...n, track: 0 }));
  const wide = { lo: 21, hi: 108 };
  const small = { lo: 36, hi: 96 };
  const { notes } = adaptNotesToRange(track, small);
  const state = readSongFingering(null, null, false);
  const edit = { hand: "left", finger: 4 } as const;
  state.manual.set("0:0", edit);
  state.manual.set("0:1", edit);
  state.manual.set("0:2", null);
  state.automatic.set("1:0", edit);
  generateTrackFingering(state, track, 0, wide, "left");
  refreshTrackFingerings(state, notes, new Set([0]), small);
  const visible = visibleFingering(state);
  assert.deepEqual(visible.get("0:0"), edit);
  assert.deepEqual(visible.get("0:1"), edit);
  assert.equal(visible.has("0:2"), false);
  assert.deepEqual(visible.get("1:0"), edit);
  generateTrackFingering(state, notes, 0, small, "right", { start: 0.75, end: 0.75 });
  assert.equal(refreshTrackFingerings(state, track, new Set([0]), wide), false);
  assert.equal(state.automatic.get("0:3")?.hand, "right");
});

test("elige el dedo de una nota larga teniendo en cuenta los ataques hasta que termina", () => {
  const notes = melody([48, 52, 60]);
  notes[0].duration = 1;
  for (const hand of ["right", "left"] as const) {
    const result = suggestFingering(notes, hand, new Map());
    assert.equal(result.skipped, 0);
    assert.equal(result.suggestions.get("0:0")?.finger, hand === "right" ? 1 : 5);
    const manual = new Map<string, Fingering>([["0:0", { hand, finger: 3 }]]);
    const fixed = suggestFingering(notes, hand, manual);
    assert.deepEqual(fixed.suggestions.get("0:0"), manual.get("0:0"));
    assert.equal(fixed.suggestions.has("0:2"), false);
  }
});

test("un intervalo demasiado amplio conserva la voz larga y permite seguir el arpegio", () => {
  const notes = melody([59, 72, 64, 67]);
  notes[1].time = 0;
  notes[1].duration = 2;
  const result = suggestFingering(notes, "right", new Map());
  assert.equal(result.skipped, 1);
  assert.equal(result.suggestions.has("0:0"), false);
  assert.ok(result.suggestions.get("0:1")!.finger > result.suggestions.get("0:2")!.finger);
  assert.ok(result.suggestions.get("0:1")!.finger > result.suggestions.get("0:3")!.finger);
  const pinned = new Map<string, Fingering>([["0:0", { hand: "right", finger: 2 }]]);
  assert.equal(suggestFingering(notes, "right", pinned).suggestions.has("0:1"), false);
});

test("un nuevo ataque en la misma tecla reemplaza la nota MIDI aún sostenida", () => {
  const notes = melody([64, 64, 67]);
  notes[0].duration = 1;
  assert.equal(suggestFingering(notes, "right", new Map()).skipped, 0);
});

test("la escala de Do usa el paso del pulgar en ambas manos", () => {
  const notes = melody([60, 62, 64, 65, 67, 69, 71, 72]);
  const right = suggestFingering(notes, "right", new Map()).suggestions;
  const left = suggestFingering(notes, "left", new Map()).suggestions;
  assert.deepEqual(notes.map((note) => right.get(note.sourceId!)?.finger), [1, 2, 3, 1, 2, 3, 4, 5]);
  assert.deepEqual(notes.map((note) => left.get(note.sourceId!)?.finger), [5, 4, 3, 2, 1, 3, 2, 1]);
});

test("mantiene 1-3-5 desde el primer tresillo con la octava grave asignada a la izquierda", () => {
  const notes = melody([56, 61, 64, 56, 61, 64, 56, 61, 64]);
  const bass = [37, 49].map(midi => ({ midi, time: 0, duration: 3, sourceId: String(midi) }));
  const manual = new Map<string, Fingering>([
    ["37", { hand: "left", finger: 5 }], ["49", { hand: "left", finger: 1 }],
  ]);
  const { suggestions, skipped } = suggestFingering([...bass, ...notes], "right", manual);
  assert.equal(skipped, 0);
  assert.deepEqual(notes.map(n => suggestions.get(n.sourceId!)?.finger), [1, 3, 5, 1, 3, 5, 1, 3, 5]);
});

test("propaga un dedo manual compatible y conserva los cambios intencionales entre vueltas", () => {
  const notes = melody([64, 60, 55, 64, 60, 55]);
  const manual = new Map<string, Fingering>([["0:4", { hand: "left", finger: 2 }]]);
  const first = suggestFingering(notes, "left", manual).suggestions;
  assert.deepEqual(notes.slice(0, 3).map(n => first.get(n.sourceId!)), notes.slice(3).map(n => first.get(n.sourceId!)));
  assert.equal(first.get("0:1")?.finger, 2);
  manual.set("0:1", { hand: "left", finger: 3 });
  const conflicting = suggestFingering(notes, "left", manual).suggestions;
  assert.equal(conflicting.get("0:1")?.finger, 3);
  assert.equal(conflicting.get("0:4")?.finger, 2);
});

test("ambas manos separa una octava sostenida y un arpegio repetido en una sola pista", () => {
  const arpeggio = melody([56, 61, 64, 56, 61, 64, 56, 61, 64]);
  const bass = [37, 49].map(midi => ({ midi, time: 0, duration: 2.25, sourceId: String(midi) }));
  const { suggestions, skipped } = suggestBothHands([...bass, ...arpeggio], new Map());
  assert.equal(skipped, 0);
  assert.deepEqual(bass.map(note => suggestions.get(note.sourceId)), [
    { hand: "left", finger: 5 }, { hand: "left", finger: 1 },
  ]);
  assert.deepEqual(arpeggio.map(note => suggestions.get(note.sourceId!)),
    [1, 3, 5, 1, 3, 5, 1, 3, 5].map(finger => ({ hand: "right", finger })));
});

test("ambas manos conserva la mano y el dedo de una tecla sostenida desde antes del fragmento", () => {
  const notes = melody([48, 52, 67]);
  notes[0].duration = 1;
  notes[2].time = notes[1].time + 0.01;
  const previous = new Map<string, Fingering>([["0:0", { hand: "left", finger: 3 }]]);
  const manual = new Map<string, Fingering>([["0:1", { hand: "left", finger: 1 }]]);
  const { suggestions, skipped } = suggestBothHands(notes, manual, { start: 0.25, end: 0.25 }, previous);
  assert.equal(skipped, 0);
  assert.deepEqual([...suggestions.keys()], ["0:1", "0:2"]);
  assert.deepEqual(suggestions.get("0:1"), manual.get("0:1"));
  assert.equal(suggestions.get("0:2")?.hand, "right");
});

test("usa la corrección vecina como restricción y conserva el dedo en notas repetidas", () => {
  const notes = melody([60, 60, 62, 64]);
  const manual = new Map<string, Fingering>([["0:1", { hand: "right", finger: 2 }]]);
  const { suggestions } = suggestFingering(notes, "right", manual);
  assert.deepEqual(notes.map((note) => suggestions.get(note.sourceId!)?.finger), [2, 2, 3, 4]);
  assert.equal(suggestFingering(notes, "left", manual).suggestions.has("0:1"), false);
});

test("genera acordes de una mano y reserva el dedo de una nota sostenida", () => {
  const notes = melody([60, 62, 64, 65, 67, 69, 71, 72]);
  notes[0].duration = 0.27;
  notes[3].time = notes[2].time;
  notes[4].duration = 0.45;
  const { suggestions, skipped } = suggestFingering(notes, "right", new Map());
  assert.equal(skipped, 0);
  assert.equal(suggestions.size, notes.length);
  assert.ok(suggestions.get("0:2")!.finger < suggestions.get("0:3")!.finger);
  assert.ok(suggestions.get("0:4")!.finger < suggestions.get("0:5")!.finger);
});

test("toca una tríada con dedos distintos y respeta las asignaciones manuales", () => {
  const chord = melody([48, 52, 55]).map((note) => ({ ...note, time: 0 }));
  const manual = new Map<string, Fingering>([["0:1", { hand: "left", finger: 3 }]]);
  const { suggestions } = suggestFingering(chord, "left", manual);
  assert.deepEqual(chord.map((note) => suggestions.get(note.sourceId!)?.finger), [5, 3, 1]);
  const tooWide = [...chord, { ...chord[0], midi: 65, sourceId: "0:3" }];
  assert.equal(suggestFingering(tooWide, "left", manual).skipped, 4);
  manual.set("0:0", { hand: "left", finger: 3 });
  assert.equal(suggestFingering(chord, "left", manual).skipped, 3);
});

test("limita la mano elegida al fragmento y mantiene los acordes en un solo grupo", () => {
  const notes = melody([48, 52, 55, 60, 62]);
  notes[1].time = 0;
  notes[2].time = 0.012;
  const left = suggestFingering(notes, "left", new Map(), { start: 0, end: 0 });
  const right = suggestFingering(notes, "right", new Map(), { start: 0.75, end: 1 });
  assert.deepEqual([...left.suggestions.keys()].sort(), ["0:0", "0:1", "0:2"]);
  assert.deepEqual([...right.suggestions.keys()].sort(), ["0:3", "0:4"]);
  assert.ok([...left.suggestions.values()].every((suggestion) => suggestion.hand === "left"));
  assert.ok([...right.suggestions.values()].every((suggestion) => suggestion.hand === "right"));
  assert.equal(fingeringGroups(notes).length, 3);
});

test("propone dedos para cada acorde de la canción de prueba", () => {
  const song = demoSong();
  indexFingeringNotes(song.tracks);
  const bass = song.tracks[1]!;
  const { suggestions, skipped } = suggestFingering(bass.notes, "left", DEMO_FINGERING);
  assert.equal(skipped, 0);
  assert.equal(suggestions.size, bass.noteCount);
});

test("respeta un dedo sugerido antes del fragmento si la nota sigue sonando", () => {
  const notes = melody([60, 64]);
  notes[0].duration = 0.5;
  const previous = new Map<string, Fingering>([["0:0", { hand: "right", finger: 3 }]]);
  const { suggestions } = suggestFingering(notes, "right", new Map(), { start: 0.25, end: 0.25 }, previous);
  assert.deepEqual([...suggestions], [["0:1", { hand: "right", finger: 5 }]]);
});

test("migra los dedos guardados y las omisiones de la demo, y restaura las sugerencias", () => {
  const legacy = '{"0:0":{"hand":"right","finger":2}}';
  const state = readSongFingering(null, legacy, true);
  assert.deepEqual(state.manual.get("0:0"), { hand: "right", finger: 2 });
  assert.equal(state.manual.get("0:1"), null);
  state.automatic.set("0:0", { hand: "right", finger: 3 });
  state.automatic.set("0:1", { hand: "right", finger: 3 });
  state.automatic.set("0:4", { hand: "right", finger: 5 });
  const restored = readSongFingering(serializeSongFingering(state), legacy, true);
  const visible = visibleFingering(restored);
  assert.equal(visible.get("0:0")?.finger, 2);
  assert.equal(visible.has("0:1"), false);
  assert.equal(visible.get("0:4")?.finger, 5);
  restored.manual.delete("0:1");
  assert.equal(visibleFingering(restored).get("0:1")?.finger, 3);
});
