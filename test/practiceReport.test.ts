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
