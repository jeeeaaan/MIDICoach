import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { generateTrackFingering } from "../src/automaticFingering";
import { decodeBackup, encodeBackup } from "../src/backup";
import { visibleFingering } from "../src/fingering";
import { PracticeEngine } from "../src/motor";
import { importScore } from "../src/musicxml/import";
import { ScorePractice, visitAt, visitLabel } from "../src/musicxml/practice";

const xml = readFileSync(new URL("../examples/piano.musicxml", import.meta.url), "utf8");
const read = (text = xml) => importScore(new File([text], "obra.xml"));

it("mantiene por separado los dedos de un acorde y aplica edición, archivo y sugerencia en ese orden", async () => {
  const imported = await read();
  const practice = new ScorePractice(imported);
  const state = practice.fingering;
  assert.deepEqual(practice.copies("0:5"), ["0:2", "0:5"]);
  const visible = () => visibleFingering(state);
  assert.equal(visible().get("0:1")?.finger, 1);
  assert.equal(visible().get("0:2")?.finger, 4);
  assert.equal(visible().has("0:3"), false);
  generateTrackFingering(state, practice.song.tracks[0].notes, 0, { lo: 36, hi: 96 }, "right");
  practice.unifySuggestions();
  assert.ok(visible().get("0:3"));
  assert.deepEqual(visible().get("0:3"), visible().get("0:6"));
  state.automatic.set("0:2", { hand: "right", finger: 2 });
  assert.equal(visible().get("0:2")?.finger, 4);
  for (const id of practice.copies("0:5")) state.manual.set(id, { hand: "right", finger: 5 });
  assert.equal(visible().get("0:5")?.finger, 5);
  assert.equal(practice.writtenFingers(visible()).get("m1n1")?.finger, 5);
  assert.equal(visible().get("0:1")?.finger, 1);
  for (const id of practice.copies("0:2")) state.manual.delete(id);
  assert.equal(visible().get("0:2")?.finger, 4);
  assert.equal(await imported.original.text(), xml);
  assert.deepEqual(imported.part.measures[1].events[1].fingers, [4]);
});

it("ofrece voces independientes en un pentagrama sin inferir la mano de la altura", async () => {
  const origin = await read('<score-partwise><part-list><score-part id="P"><part-name>Piano</part-name>' +
    '</score-part></part-list><part id="P"><measure number="1">' +
    '<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice></note>' +
    '<backup><duration>1</duration></backup>' +
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice>' +
    '<notations><technical><fingering>5</fingering></technical></notations></note></measure></part></score-partwise>');
  const practice = new ScorePractice(origin);
  assert.deepEqual(practice.voices.map(v => v.hand), [undefined, undefined]);
  assert.equal(origin.song.tracks.length, 1);
  assert.deepEqual(practice.song.tracks.map(t => t.notes.map(n => n.sourceId)), [["0:0"], ["0:1"]]);
  practice.voices[1].hand = "left";
  practice.refreshWritten();
  assert.deepEqual(visibleFingering(practice.fingering).get("0:1"), { hand: "left", finger: 5 });
  assert.equal(origin.song.tracks[0].notes[1].track, 0);
});

it("distingue compases con igual número, la anacrusa y cada pasada sin depender del nombre de archivo", async () => {
  const source = xml.replace('measure number="2"', 'measure number="1"');
  const score = await read(source);
  const practice = new ScorePractice(score);
  assert.notEqual(visitLabel(score, 1), visitLabel(score, 2));
  assert.match(visitLabel(score, 0), /Anacrusa/);
  assert.equal(visitAt(score, 4.499), 2);
  assert.equal(visitAt(score, 4.5), 3);
  assert.equal(practice.visitFor(1, 3), 3);
  assert.equal(practice.visitFor(2, 3), 4);
  assert.notEqual(practice.id, new ScorePractice(await read()).id);
  assert.equal(practice.id, new ScorePractice(await importScore(new File([source], "otra.musicxml"))).id);
});

for (const repeat of [false, true]) {
  it("respeta silencios y acompañamiento en los extremos del tramo " + (repeat ? "repetido" : "único"), () => {
    let now = 0;
    const engine = new PracticeEngine([{ time: 6.5, midi: 55, duration: 1 }], {
      passage: { from: 4.5, to: 8.5 }, repeat, now: () => now,
    });
    engine.start();
    assert.equal(engine.getSnapshot().time, 4.5);
    now = 2000;
    engine.update();
    engine.noteOn(55);
    now = 3900;
    engine.update();
    assert.equal(engine.getSnapshot().state, "running");
    assert.equal(engine.getSnapshot().time, 8.4);
    now = 4000;
    engine.update();
    assert.equal(engine.getSnapshot().state, repeat ? "running" : "finished");
    assert.equal(engine.getSnapshot().time, repeat ? 4.5 : 8.5);
  });
}

it("conserva el recorrido del historial al exportar sin tratar el XML como un archivo MIDI", async () => {
  const practice = new ScorePractice(await read());
  const session = {
    id: "score.test", songId: practice.id, name: "Dos vueltas", date: 1, scope: "repeat" as const,
    completed: 3, wrong: 0, timeouts: 0, laps: 1,
    progress: { mode: "self" as const, elapsedMs: 4000, tracks: [1], input: "screen" as const,
      section: { from: 4.5, to: 8.5, visits: [3, 4] as [number, number] },
      countIn: false, rate: 1, tolerance: null, range: { lo: 36, hi: 96 }, lapErrors: 0 },
  };
  const backup = () => encodeBackup({ songs: [], sessions: [session], fingers: [], points: [] });
  assert.deepEqual(decodeBackup(backup()).sessions, [session]);
  session.progress.section.visits = [4, 3];
  assert.throws(() => decodeBackup(backup()));
});
