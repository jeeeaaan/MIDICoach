import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PracticeEngine } from "../src/motor";
import { ProgressTracker, type Progress } from "../src/practiceProgress";
import { historyFor, sessionDetails } from "../src/history";
import type { Session } from "../src/libraryStore";

const settings = { range: { lo: 36, hi: 96 }, tracks: [2, 0], section: { from: 0, to: 1 }, countIn: true };

function practice() {
  let ms = 0;
  const now = () => ms;
  const tracker = new ProgressTracker(settings, now);
  const engine = new PracticeEngine([{ midi: 60, time: 0, duration: 1 }], { now, countInBeatSec: 0.5, repeat: true });
  let rate = 1;
  engine.subscribe(event => {
    if (event.type === "stateChange" || event.type === "loopRestarted") tracker.sync(engine.getSnapshot(), rate);
    if (event.type === "noteMatched") tracker.recordInput("midi", null);
  });
  return {
    engine, tracker,
    advance(delta: number) { ms += delta; engine.update(); },
    change(speed: number) { rate = speed; engine.setRate(rate); tracker.sync(engine.getSnapshot(), rate); },
  };
}

describe("Tiempo efectivo de práctica", () => {
  it("excluye la cuenta inicial y la de cada vuelta, incluso con pausas y a media velocidad", () => {
    const { engine, tracker, advance, change } = practice();
    change(0.5);
    engine.start();
    advance(1000);
    engine.pause();
    advance(9000);
    engine.resume();
    advance(3100);
    assert.equal(tracker.snapshot()?.elapsedMs, 100);
    advance(500);
    engine.noteOn(60);
    advance(1000);
    advance(3900);
    assert.equal(tracker.snapshot()?.elapsedMs, 1600);
    advance(200);
    engine.pause();
    advance(20000);
    assert.equal(tracker.snapshot()?.elapsedMs, 1700);
    assert.equal(tracker.snapshot()?.rate, 0.5);
    engine.reset();
    assert.equal(tracker.snapshot()?.elapsedMs, 0);
  });

  it("cuenta la espera ante el acorde y conserva el tiempo al continuar sin sumar la pausa", () => {
    const { engine, tracker, advance } = practice();
    engine.start();
    advance(2500);
    engine.pause();
    const saved = tracker.snapshot();
    advance(50000);
    tracker.restore(saved);
    engine.resume();
    advance(250);
    assert.equal(tracker.snapshot()?.elapsedMs, 750);
    const changed = new ProgressTracker({ ...settings, range: { lo: 21, hi: 108 } });
    changed.restore(saved);
    assert.equal(changed.snapshot()?.range, null);
    changed.restore(undefined);
    assert.equal(changed.snapshot(), undefined);
  });

  it("distingue entradas y velocidades variables y conserva solo los errores hasta B", () => {
    const { engine, tracker, advance, change } = practice();
    engine.start();
    advance(2200);
    engine.noteOn(60);
    tracker.completeLap(2);
    change(0.75);
    change(1);
    tracker.recordInput("screen", null);
    const saved = tracker.snapshot()!;
    assert.equal(saved.input, "mixed");
    assert.equal(saved.rate, null);
    assert.equal(saved.lapErrors, 2);
    assert.deepEqual(saved.tracks, [0, 2]);
  });
});

const info: Progress = {
  ...settings, tracks: [0, 2], mode: "self", rate: 0.75, input: "midi", tolerance: null, elapsedMs: 30000, lapErrors: 2,
};
function session(date: number, progress: Progress = info): Session {
  return { id: String(date), date, songId: "demo-1", name: "Demo", scope: "repeat", completed: 30,
    wrong: 3, timeouts: 1, laps: 2, progress };
}

describe("Historial por canción", () => {
  it("compara con el último intento equivalente del periodo y no penaliza las vueltas parciales", () => {
    const first = session(1);
    const other = session(2, { ...info, rate: 1 });
    const last = { ...session(3), laps: 4 };
    const { rows, elapsedMs } = historyFor([last, other, first], "", 0);
    assert.equal(elapsedMs, 90000);
    assert.match(rows[0].trend, /Anterior 1 → Actual 0,5/);
    assert.match(rows[1].trend, /Sin intento previo/);
  });

  it("separa pistas, tramos, rangos, entradas, cuenta y condiciones variables", () => {
    for (const diff of [
      { tracks: [2] }, { section: { from: 0, to: 2 } }, { range: { lo: 21, hi: 108 } },
      { input: "screen" }, { input: "mixed" }, { rate: null }, { range: null }, { countIn: false },
    ] as Partial<Progress>[]) {
      const { rows } = historyFor([session(1), session(2, { ...info, ...diff })], "", 0);
      assert.doesNotMatch(rows[0].trend, /Anterior/);
    }
    const partial = { ...session(3), laps: 0 };
    assert.equal(historyFor([partial], "", 0).rows[0].trend, "Sin vueltas completas");
  });

  it("filtra por identificador y días locales, incluye la medianoche y conserva los datos antiguos", () => {
    const now = new Date(2026, 9, 10, 14);
    const start = new Date(2026, 9, 4).getTime();
    const old = { ...session(start), progress: undefined };
    const history = [session(start - 1), old, session(start + 1), { ...session(start + 2), songId: "otra" }];
    const { rows, unknown, elapsedMs } = historyFor(history, "demo-1", 7, now);
    assert.equal(rows.length, 2);
    assert.equal(unknown, 1);
    assert.equal(elapsedMs, 30000);
    assert.match(sessionDetails(old), /desconocidos/);
    assert.match(rows[0].trend, /Sin intento previo/);
    assert.equal(historyFor(history, "", 1, now).rows.length, 0);
  });
});
