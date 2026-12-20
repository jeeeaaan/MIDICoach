import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adaptNotesToRange, PracticeEngine } from "../src/motor";
import type { EngineEvent, EngineOptions, NoteEvent } from "../src/motor";
import { PracticeReport } from "../src/practiceReport";
import { ProgressTracker, parseProgress } from "../src/practiceProgress";
import { historyFor } from "../src/history";
import type { Session } from "../src/libraryStore";

const n = (midi: number, time = 0): NoteEvent => ({ midi, time, duration: 0.25 });
function run(notes: NoteEvent[], options: EngineOptions = {}, rate = 1) {
  let ms = 0;
  const engine = new PracticeEngine(notes, { rhythm: true, ...options, now: () => ms });
  const events: EngineEvent[] = [];
  const report = new PracticeReport();
  engine.subscribe(e => { events.push(e); report.record(e); });
  engine.setRate(rate);
  engine.start();
  return {
    engine, report, events,
    at(time: number) { ms = time; engine.update(); },
    play(time: number, midi: number, stamp = time) { ms = time; engine.noteOn(midi, stamp); },
    scores: () => events.filter(e => e.type === "groupCompleted").map(e => e.timing),
  };
}

describe("Práctica con ritmo", () => {
  it("anticipa una nota, omite un acorde y acierta la siguiente sin detener el reloj", () => {
    const p = run([n(60), n(64, 0.6), n(67, 0.6), n(69, 1.2)]);
    p.play(860, 60);
    p.at(1820);
    assert.equal(p.engine.getSnapshot().state, "running");
    p.play(2200, 69);
    p.at(9000);
    assert.deepEqual(p.scores(), ["early", "missed", "onTime"]);
    assert.equal(p.report.completed, 2);
    assert.equal(p.engine.getSnapshot().errors, 2);
    assert.equal(p.engine.getSnapshot().progress, 1);
    assert.equal(p.events.filter(e => e.type === "finished").length, 1);
    assert.equal(p.report.hardestPassages()[0].rhythm, 2);
    assert.deepEqual(p.report.reviewRange(p.engine.groups), { from: 0, to: 1.2 });
  });

  it("incluye los límites de ±80 y ±200 ms reales a las tres velocidades", () => {
    for (const rate of [0.5, 0.75, 1]) {
      for (const [delta, score] of [
        [-201, "missed"], [-200, "early"], [-81, "early"], [-80, "onTime"], [0, "onTime"],
        [80, "onTime"], [81, "late"], [200, "late"], [201, "missed"],
      ] as const) {
        const p = run([n(60)], {}, rate);
        p.play(1000 / rate + delta, 60);
        p.at(3000);
        assert.deepEqual(p.scores(), [score], `velocidad ${rate}, diferencia ${delta} ms`);
      }
    }
  });

  it("usa el tiempo del evento aunque el navegador entregue tarde la pulsación", () => {
    const p = run([n(60)]);
    p.play(1140, 60, 1040);
    assert.deepEqual(p.scores(), ["onTime"]);
  });

  it("cambiar la velocidad después del pulso conserva los milisegundos ya transcurridos", () => {
    const p = run([n(60)]);
    p.at(1050);
    p.engine.setRate(0.5);
    p.play(1075, 60);
    assert.deepEqual(p.scores(), ["onTime"]);
    const q = run([n(60)], {}, 0.5);
    q.at(2150);
    q.engine.setRate(1);
    q.play(2201, 60);
    assert.deepEqual(q.scores(), ["missed"]);
  });

  it("cuenta un acorde una vez por la tecla más alejada y no duplica alturas entre pistas", () => {
    const p = run([n(60), n(60), n(64, 0.01), n(67, 0.02)]);
    p.play(895, 60);
    p.play(905, 60);
    p.play(1005, 64);
    p.play(1170, 67);
    assert.deepEqual(p.scores(), ["late"]);
    assert.equal(p.events.filter(e => e.type === "noteMatched").length, 3);
    assert.equal(p.report.completed, 3);
    assert.equal(p.report.wrong, 0);
  });

  it("no consume una pulsación en dos grupos solapados de la misma tecla", () => {
    const p = run([n(60), n(60, 0.12), n(64, 0.18)]);
    p.play(1110, 60);
    p.play(1180, 64);
    p.at(1210);
    assert.deepEqual(p.scores(), ["missed", "onTime", "onTime"]);
    assert.equal(p.report.completed, 2);
  });

  it("distingue una tecla equivocada y una sola omisión de acorde incompleto", () => {
    const p = run([n(60), n(64), n(67)]);
    p.play(1000, 60);
    p.play(1050, 61);
    p.at(1201);
    assert.deepEqual(p.scores(), ["missed"]);
    assert.equal(p.report.wrong, 1);
    assert.equal(p.report.timeouts, 0);
    assert.equal(p.report.completed, 1);
    assert.equal(p.engine.getSnapshot().errors, 2);
  });

  it("pausar conserva la parte tocada del acorde, reiniciar la borra", () => {
    const p = run([n(60), n(64)]);
    p.play(995, 60);
    p.engine.pause();
    p.play(5000, 64);
    assert.deepEqual(p.engine.getSnapshot().matchedMidis, [60]);
    p.engine.resume();
    p.play(5030, 64);
    assert.deepEqual(p.scores(), ["onTime"]);
    p.engine.reset();
    p.engine.start();
    p.at(6300);
    assert.deepEqual(p.scores(), ["onTime", "missed"]);
  });

  it("repite A–B tras un fallo y excluye los cuatro pulsos de entrada", () => {
    const p = run([n(60, 5)], { repeat: true, countInBeatSec: 0.5 });
    p.play(1950, 60);
    p.at(2201);
    p.at(2500);
    assert.equal(p.engine.getSnapshot().countInBeats, 4);
    p.play(4500, 60);
    assert.deepEqual(p.scores(), ["missed", "onTime"]);
    assert.equal(p.engine.getSnapshot().errors, 0);
    assert.equal(p.events.filter(e => e.type === "loopRestarted").length, 1);
  });

  it("reanuda el grupo pendiente con margen y sin volver a puntuar los anteriores", () => {
    let ms = 0;
    const engine = new PracticeEngine([n(60), n(65, 0.5)], { rhythm: true, now: () => ms });
    assert.ok(engine.restorePaused(0.5, 1));
    assert.equal(engine.getSnapshot().state, "paused");
    engine.resume();
    ms = 1000;
    engine.noteOn(65);
    assert.equal(engine.getSnapshot().state, "finished");
    assert.equal(engine.getSnapshot().errors, 1);
  });

  it("no puntúa las notas omitidas al adaptar el teclado de 61 teclas", () => {
    const { notes, omitted } = adaptNotesToRange([n(24), n(36, 1), n(96, 2), n(108, 3)], { lo: 36, hi: 96 });
    assert.equal(omitted.length, 2);
    const p = run(notes);
    p.at(5000);
    assert.deepEqual(p.scores(), ["missed", "missed"]);
    assert.equal(p.engine.getSnapshot().totalNotes, 2);
  });
});

describe("Resultados de Ritmo", () => {
  it("preserva los acumulados y separa los intentos al propio paso y las vueltas parciales", () => {
    const settings = { rhythm: true, range: { lo: 36, hi: 96 }, tracks: [0], section: null, countIn: false };
    const tracker = new ProgressTracker(settings);
    tracker.sync(run([n(60)]).engine.getSnapshot(), 1);
    tracker.recordInput("midi", null);
    tracker.recordTiming("early");
    tracker.recordTiming("onTime");
    tracker.completeLap(0);
    const saved = tracker.snapshot()!;
    tracker.recordTiming("missed");
    assert.equal(saved.rhythm?.missed, 0);
    assert.equal(tracker.snapshot()?.lapErrors, 1);
    tracker.restore(saved);
    assert.deepEqual(tracker.snapshot(), saved);
    const base: Session = { id: "1", name: "Prueba", songId: "demo-1", scope: "song", completed: 2,
      wrong: 0, timeouts: 0, date: 1, laps: 1, progress: saved };
    const other: Session = { ...base, id: "2", date: 2, progress: { ...saved, mode: "self", rhythm: undefined, lapErrors: 0 } };
    const { rows } = historyFor([base, other, { ...base, id: "3", date: 3 }], "", 0);
    assert.match(rows[0].trend, /Anterior 1 → Actual 1/);
    assert.match(rows[1].trend, /Sin intento previo/);
    assert.deepEqual(parseProgress(saved, base, false), saved);
    assert.equal(parseProgress({ ...saved, input: "mic", tolerance: 35 }, base, false), null);
    assert.equal(parseProgress({ ...saved, rhythm: undefined }, base, false), null);
    assert.equal(parseProgress({ ...saved, rhythm: { ...saved.rhythm!, late: -1 } }, base, false), null);
  });
});
