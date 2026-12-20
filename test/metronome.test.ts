import { describe, it } from "node:test";
import assert from "node:assert/strict";
import pkg from "@tonejs/midi";
import { BeatMap } from "../src/motor/beatMap";
import { PracticeEngine } from "../src/motor";
import { Metronome, type ClickTrack } from "../src/audio/metronome";
import { parseMidi } from "../src/midiFile";

const { Midi } = pkg as unknown as typeof import("@tonejs/midi");
const plain = new BeatMap(480, [], []);

describe("Pulso del MIDI", () => {
  it("sin eventos de cabecera usa 120 BPM y 4/4, sin inventar pulsos antes de cero", () => {
    assert.deepEqual(plain.between(-2, 2), [
      { time: 0, accent: true }, { time: 0.5, accent: false }, { time: 1, accent: false },
      { time: 1.5, accent: false }, { time: 2, accent: true },
    ]);
  });

  it("un cambio entre pulsos conserva la fase y el acento hasta el próximo compás", () => {
    const grid = new BeatMap(480, [{ ticks: 720, bpm: 60 }], []);
    assert.deepEqual(grid.between(0.5, 3.25), [
      { time: 0.5, accent: false }, { time: 1.25, accent: false },
      { time: 2.25, accent: false }, { time: 3.25, accent: true },
    ]);
    assert.equal(grid.beatSecondsAt(0.74), 0.5);
    assert.equal(grid.beatSecondsAt(0.75), 1);
  });

  it("lee un MIDI con tempo y compás simultáneos y mantiene alineadas las notas", () => {
    const midi = new Midi();
    const q = midi.header.ppq;
    midi.header.tempos = [{ ticks: 2 * q, bpm: 60 }];
    midi.header.timeSignatures = [{ ticks: 2 * q, timeSignature: [3, 8] }];
    midi.header.update();
    const track = midi.addTrack();
    for (const i of [0, 1, 2, 2.5, 3, 3.5]) track.addNote({ midi: 60, ticks: i * q, durationTicks: 120 });
    const song = parseMidi(midi.toArray());
    const pulses = song.beats.between(0, 2.5);
    assert.deepEqual(pulses.map(p => p.time), [0, 0.5, 1, 1.5, 2, 2.5]);
    assert.deepEqual(pulses.map(p => p.time), song.tracks[0].notes.map(n => n.time));
    assert.deepEqual(pulses.filter(p => p.accent).map(p => p.time), [0, 1, 2.5]);
  });

  it("un cambio a 3/4 reinicia el compás aunque caiga antes de terminar el anterior", () => {
    const beats = new BeatMap(480, [], [{ ticks: 600, timeSignature: [3, 4] }]);
    assert.deepEqual(beats.between(0.51, 2.2).map(p => p.time), [0.625, 1.125, 1.625, 2.125]);
    assert.deepEqual(beats.between(2.1, 2.2), [{ time: 2.125, accent: true }]);
  });
});

function recorder(track: ClickTrack = { beats: plain, from: 0, to: 10 }) {
  const clicks: { accent: boolean; delay: number }[] = [];
  let stops = 0;
  const metro = new Metronome(track, {
    play(accent, delay) { clicks.push({ accent, delay }); },
    stop() { stops++; },
  });
  return { metro, clicks, stops: () => stops };
}

describe("Metrónomo y transporte", () => {
  it("no repite el pulso al esperar, pausar en el pulso o reanudar", () => {
    const { metro, clicks } = recorder();
    metro.tick("idle", 0, 0.5, 1);
    metro.tick("running", 0, 0.5, 1);
    metro.tick("running", 0.4, 0.5, 1);
    for (let i = 0; i < 8; i++) metro.tick("waiting", 0.5, 0.5, 1);
    metro.tick("paused", 0.5, 0.5, 1);
    metro.tick("waiting", 0.5, 0.5, 1);
    metro.tick("running", 0.5, 1, 1);
    assert.deepEqual(clicks.map(c => c.accent), [true, false]);
    assert.ok(Math.abs(clicks[1].delay - 0.1) < 1e-8);
  });

  it("respeta un techo entre pulsos y reprograma solo el futuro tras pausa y velocidad", () => {
    const { metro, clicks, stops } = recorder();
    metro.tick("running", 0.41, 0.45, 1);
    metro.tick("waiting", 0.45, 0.45, 1);
    assert.equal(clicks.length, 0);
    metro.tick("running", 0.45, 1, 1);
    metro.tick("paused", 0.46, 1, 1);
    metro.tick("paused", 0.46, 1, 1);
    assert.equal(stops(), 1);
    metro.tick("running", 0.46, 1, 1);
    metro.tick("running", 0.47, 1, 0.5);
    assert.equal(stops(), 2);
    assert.deepEqual(clicks.map(c => Math.round(c.delay * 1000)), [50, 40, 60]);
  });

  it("al saltar cancela el futuro y encuentra el siguiente acento, incluso al retroceder", () => {
    const { metro, clicks, stops } = recorder();
    metro.tick("running", 0.4, null, 1);
    metro.seek(7.95);
    metro.tick("running", 7.95, null, 1);
    metro.seek(2);
    metro.tick("running", 2, null, 1);
    metro.tick("running", 2.01, null, 1);
    assert.equal(stops(), 2);
    assert.deepEqual(clicks.map(c => c.accent), [false, true, true]);
  });

  it("cuenta cuatro pulsos al tempo de A y no duplica el primer clic ni rebasa B", () => {
    const beats = new BeatMap(480, [{ ticks: 1920, bpm: 60 }], []);
    const track = { beats, from: 2, to: 3, countInBeatSec: beats.beatSecondsAt(2) };
    const { metro, clicks } = recorder(track);
    for (let t = -2; t <= 4; t++) metro.tick("running", t, null, 1);
    assert.deepEqual(clicks.map(c => c.accent), [true, false, false, false, true, false]);
  });

  it("repite un tramo con cambio de tempo al 75 % y al 100 % sin duplicar A", () => {
    const beats = new BeatMap(480, [{ ticks: 960, bpm: 60 }], []);
    let now = 0;
    const engine = new PracticeEngine([0, 2].map(time => ({ midi: 60, duration: 0.2, time })),
      { rhythm: true, repeat: true, now: () => now });
    const scheduled: number[] = [];
    const metro = new Metronome({ beats, from: 0, to: 2 }, {
      play(_accent, delay) { scheduled.push(Math.round(now + delay * 1000)); },
      stop() {},
    });
    let rate = 0.75;
    let laps = 0;
    engine.subscribe(e => {
      if (e.type === "loopRestarted") {
        metro.seek(engine.getSnapshot().time);
        laps++;
      }
    });
    engine.setRate(rate);
    engine.start();
    for (; now < 9000 && laps < 2; now += 10) {
      engine.update();
      if (laps === 1 && rate !== 1) engine.setRate(rate = 1);
      const snap = engine.getSnapshot();
      metro.tick(snap.state, snap.time, null, rate);
    }
    assert.equal(laps, 2);
    assert.equal(scheduled.length, 8);
    assert.deepEqual(scheduled.slice(0, 4), [1333, 2000, 2667, 4000]);
    assert.deepEqual(scheduled.slice(4).map(t => t - scheduled[4]), [0, 500, 1000, 2000]);
  });
});
