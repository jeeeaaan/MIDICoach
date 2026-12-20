import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupNotes } from "../src/motor";
import type { Session } from "../src/libraryStore";
import type { Progress } from "../src/practiceProgress";
import { PracticeReport } from "../src/practiceReport";
import { passageTrends } from "../src/passageReview";
import type { GroupErrors } from "../src/passageLog";
import { parsePoint } from "../src/resume";

const groups = groupNotes([0, 0.5, 1, 1.5, 2].flatMap(time => [60, 64].map(midi => ({ time, midi, duration: 0.25 }))));
const error = (time: number, wrong = 1, timeouts = 0, rhythm = 0) => ({ time, wrong, timeouts, rhythm });

function session(id: number, complete: GroupErrors[], laps = 1, changes: Partial<Progress> = {}): Session {
  const wrong = complete.reduce((sum, row) => sum + row.wrong, 0);
  const timeouts = complete.reduce((sum, row) => sum + row.timeouts, 0);
  return {
    id: String(id), date: id, songId: "demo-1", name: "Demo", scope: "song",
    completed: 10 * laps, wrong, timeouts, laps, groupErrors: { complete, partial: [] },
    progress: {
      mode: "self", range: { lo: 36, hi: 96 }, tracks: [0], rate: 0.75, section: null,
      countIn: false, input: "midi", tolerance: null, elapsedMs: 7000, lapErrors: wrong + timeouts, ...changes,
    },
  };
}

describe("Repaso entre sesiones", () => {
  it("distingue dos acordes del mismo bloque y da prioridad al recurrente aunque el otro acumule más fallos", () => {
    const first = session(1, [error(0.5)]);
    const second = session(2, [error(0.5), error(1.5, 7)]);
    const { suggestions } = passageTrends(second, [first, second], groups);
    assert.deepEqual(suggestions, [{ time: 0.5, sessions: 2, kind: "wrong", before: 1, current: 1 }]);
    assert.deepEqual(new PracticeReport().reviewRange(groups, suggestions[0].time), { from: 0, to: 1 });
  });

  it("varias vueltas, pausas, registros antiguos o una vuelta parcial no crean recurrencias", () => {
    const current = session(4, [error(1, 4)], 4);
    const old = { ...session(1, [error(1)]), groupErrors: undefined };
    const partial = session(2, [], 2);
    partial.groupErrors!.partial.push(error(1));
    const previousPause = { ...current, date: 3 };
    assert.deepEqual(passageTrends(current, [previousPause, current, old, partial], groups).suggestions, []);
    assert.deepEqual(passageTrends({ ...current, laps: 0 }, [session(1, [error(1)])], groups).suggestions, []);
  });

  it("no mezcla canciones, entradas, tolerancias, pistas, velocidades, rangos ni modos", () => {
    const first = session(1, [error(1)]);
    const current = session(2, [error(1)]);
    const rows: Partial<Progress>[] = [
      { tracks: [1] }, { input: "screen" }, { input: "mixed" }, { input: null }, { rate: 1 }, { rate: null },
      { mode: "rhythm" }, { countIn: true }, { range: null }, { range: { lo: 21, hi: 108 } },
    ];
    for (const change of rows) assert.deepEqual(passageTrends(session(2, [error(1)], 1, change), [first], groups).suggestions, []);
    assert.deepEqual(passageTrends(current, [{ ...first, songId: "otra" }], groups).suggestions, []);
    const mic = (id: number, tolerance: number) => session(id, [error(1)], 1, { input: "mic", tolerance });
    assert.deepEqual(passageTrends(mic(2, 20), [mic(1, 35)], groups).suggestions, []);
    assert.equal(passageTrends(mic(2, 35), [mic(1, 35)], groups).suggestions.length, 1);
  });

  it("mantiene separados los fallos de tecla, de acorde y de ritmo", () => {
    const wrong = session(1, [error(1)]);
    const timeout = session(2, [error(1, 0, 1)]);
    assert.deepEqual(passageTrends(timeout, [wrong], groups).suggestions, []);
    const rhythm = session(3, [error(1, 0, 0, 2)], 1, { mode: "rhythm" });
    const previous = { ...rhythm, id: "2", date: 2 };
    assert.equal(passageTrends(rhythm, [previous], groups).suggestions[0].kind, "rhythm");
    assert.deepEqual(passageTrends(rhythm, [{ ...previous, groupErrors: wrong.groupErrors }], groups).suggestions, []);
  });

  it("mide el progreso por vuelta al reducir el tramo y no interpreta un acorde fuera de A–B como acierto", () => {
    const first = session(1, [error(1), error(2)]);
    const second = session(2, [error(1, 4), error(2)], 2);
    const elsewhere = session(3, [], 1, { section: { from: 1.5, to: 2 } });
    const review = session(4, [], 3, { section: { from: 0.5, to: 1.5 } });
    review.scope = "repeat";
    const result = passageTrends(review, [second, first, elsewhere], groups.slice(1, 4));
    assert.deepEqual(result.suggestions, []);
    assert.deepEqual(result.improvements, [{ time: 1, kind: "wrong", sessions: 2, before: 2, current: 0 }]);
    const next = session(5, [error(1)]);
    assert.deepEqual(passageTrends(next, [review, first, second], groups).suggestions, []);
  });

  it("conserva los errores de la vuelta en curso al reanudar y solo los suma al llegar a B", () => {
    const r = new PracticeReport();
    r.record({ type: "wrongNote", midi: 71, group: groups[1] });
    r.finishLap();
    r.record({ type: "wrongNote", midi: 71, group: groups[1] });
    const saved = r.snapshot();
    const progress = session(1, [error(0.5)]).progress;
    const point = parsePoint(JSON.stringify({ time: 0.5, errors: 1, tracks: [0], rate: 0.75,
      sessionId: "abc", countIn: false, report: saved, progress }));
    assert.ok(point);
    const restored = new PracticeReport();
    restored.restore(point.report);
    assert.deepEqual(restored.groupErrors(), { complete: [error(0.5)], partial: [error(0.5)] });
    restored.finishLap();
    assert.deepEqual(restored.groupErrors(), { complete: [error(0.5, 2)], partial: [] });
    restored.restore({ ...saved, groupErrors: undefined });
    assert.equal(restored.groupErrors(), undefined);
    restored.reset();
    assert.deepEqual(restored.groupErrors(), { complete: [], partial: [] });
  });
});
