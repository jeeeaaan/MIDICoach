import assert from "node:assert/strict";
import { test } from "node:test";
import { fingeringGroups } from "../src/automaticFingering";
import { previewRepetitions } from "../src/fingeringRepetitions";
import type { Fingering, SongFingering } from "../src/fingering";

const thumb: Fingering = { hand: "right", finger: 1 };
const little: Fingering = { hand: "left", finger: 5 };
const passage = (pitches: number[], times = pitches.map((_, i) => i / 4)) =>
  pitches.map((midi, i) => ({ midi, time: times[i], duration: 0.2, sourceId: String(i) }));

test("la vista previa respeta el tramo, la digitación existente y las omisiones manuales", () => {
  const notes = passage([56, 61, 56, 61, 56, 61, 56, 61]);
  const groups = fingeringGroups(notes, { start: 0, end: 1.25 });
  const saved: SongFingering = {
    manual: new Map([["1", null], ["2", little], ["5", null]]),
    automatic: new Map([["0", thumb], ["3", little]]),
  };
  const plan = previewRepetitions(groups, 0.25, saved);
  assert.equal(plan.matched, 2);
  assert.equal(plan.changed, 2);
  assert.deepEqual([...plan.edits], [["3", null], ["4", thumb]]);
  assert.equal(saved.manual.size, 3);
  for (const [id, edit] of plan.edits) saved.manual.set(id, edit);
  assert.equal(previewRepetitions(groups, 0.25, saved).changed, 0);
});

test("compara los acordes por altura y descarta otro ritmo o un acorde distinto", () => {
  const groups = fingeringGroups(passage([60, 64, 67, 64, 60, 67, 60, 64, 67, 60, 65, 67],
    [0, 0, 0.25, 1, 1, 1.26, 2, 2, 2.5, 3, 3, 3.25]));
  const plan = previewRepetitions(groups, 0.25, { manual: new Map([["0", thumb]]), automatic: new Map() });
  assert.equal(plan.matched, 1);
  assert.deepEqual([...plan.edits], [["4", thumb]]);
});
