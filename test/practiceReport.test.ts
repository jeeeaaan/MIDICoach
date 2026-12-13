import assert from "node:assert/strict";
import { test } from "node:test";
import { PracticeReport } from "../src/practiceReport";
import { groupNotes } from "../src/motor";

test("agrupa y ordena los pasajes difíciles; distingue notas erróneas y acordes fuera de tiempo", () => {
  const [early, late, chord] = groupNotes([
    { midi: 60, time: 1, duration: 0.5 },
    { midi: 62, time: 8.1, duration: 0.5 },
    { midi: 64, time: 9, duration: 0.5 },
    { midi: 67, time: 9, duration: 0.5 },
  ]);
  const report = new PracticeReport();
  report.record({ type: "wrongNote", midi: 66, group: early });
  report.record({ type: "wrongNote", midi: 66, group: late });
  report.record({ type: "chordWindowExpired", group: chord, missing: [67] });
  assert.equal(report.wrong, 2);
  assert.equal(report.timeouts, 1);
  assert.deepEqual(report.reviewRange([early, late, chord]), { from: 1, to: 9 });
  assert.deepEqual(report.hardestPassages(), [
    { from: 8.1, to: 9, wrong: 1, timeouts: 1 },
    { from: 1, to: 1, wrong: 1, timeouts: 0 },
  ]);
  report.laps = 2;
  report.reset();
  assert.equal(report.laps, 0);
  assert.equal(report.wrong, 0);
  assert.equal(report.timeouts, 0);
  assert.deepEqual(report.hardestPassages(), []);
});

const groups = groupNotes([
  { midi: 55, time: 1, duration: 0.3 },
  { midi: 60, time: 5.125, duration: 0.3 },
  { midi: 64, time: 5.14, duration: 0.3 },
  { midi: 67, time: 6, duration: 0.3 },
  { midi: 69, time: 7, duration: 0.3 },
  { midi: 71, time: 10, duration: 0.3 },
]);

test("un error incluye el grupo anterior y el siguiente sin salir del tramo original", () => {
  const report = new PracticeReport();
  report.record({ type: "wrongNote", midi: 65, group: groups[2] });
  assert.deepEqual(report.reviewRange(groups), { from: 5.125, to: 7 });
  assert.deepEqual(report.reviewRange(groups.slice(2)), { from: 6, to: 7 });
  assert.deepEqual(report.reviewRange(groups.slice(0, 3)), { from: 5.125, to: 6 });
  assert.deepEqual(report.reviewRange([groups[2]]), { from: 6, to: 6 });
});

test("los fallos del mismo pasaje amplían el repaso y un empate prioriza el primero", () => {
  const report = new PracticeReport();
  report.record({ type: "wrongNote", midi: 60, group: groups[4] });
  assert.deepEqual(report.reviewRange(groups), { from: 7, to: 10 });
  report.record({ type: "chordWindowExpired", group: groups[1], missing: [64] });
  assert.deepEqual(report.reviewRange(groups), { from: 1, to: 6 });
  report.record({ type: "wrongNote", midi: 62, group: groups[3] });
  assert.deepEqual(report.reviewRange(groups), { from: 1, to: 10 });
});

test("suma los acordes completos de cada vuelta, incluida la parcial, sin proponer fallos inexistentes", () => {
  const report = new PracticeReport();
  for (const group of [groups[1], groups[2], groups[1]]) report.record({ type: "groupCompleted", group });
  assert.equal(report.completed, 5);
  assert.equal(report.reviewRange(groups), null);
  report.reset();
  assert.equal(report.completed, 0);
});
