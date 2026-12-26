import { describe, it } from "node:test";
import assert from "node:assert/strict";
import pkg from "@tonejs/midi";
import { BackupError, decodeBackup, encodeBackup, planImport, type Collection } from "../src/backup";
import { midiFingeringKey } from "../src/fingering";
import { storageBytes } from "../src/backupStore";
import { readFileSync } from "node:fs";
import { decodeLibraryBackup } from "../src/backup";
import { importScore } from "../src/musicxml/import";
import { ScorePractice } from "../src/musicxml/practice";

const { Midi } = pkg as unknown as typeof import("@tonejs/midi");

function fixture(pitch = 60): Collection {
  const midi = new Midi();
  midi.addTrack().addNote({ midi: pitch, time: 0, duration: 1 });
  const data = Uint8Array.from(midi.toArray()).buffer;
  const id = midiFingeringKey(data);
  return {
    songs: [{ id, name: "Piano", fileName: "Piano.mid", notes: 1, savedAt: 5, data }],
    sessions: [{ id: "abc", songId: id, name: "Piano", date: 1, scope: "repeat", completed: 4, wrong: 1, timeouts: 0, laps: 4 }],
    fingers: [{ id, value: JSON.stringify({ manual: { "0:0": null }, automatic: { "0:0": { hand: "right", finger: 3 } },
      wholeTracks: { "0": { lo: 36, hi: 96, hand: "right" } } }) }],
    points: [{ id, value: { time: 0, errors: 1, tracks: [0], rate: 0.75, countIn: false, sessionId: "abc",
      section: { from: 0, to: 1, repeat: true }, report: { completed: 4, wrong: 1, timeouts: 0, laps: 4, passages: [] } } }],
  };
}

describe("Respaldo de MIDICoach", () => {
  async function mixed(ext: string) {
    const data = fixture();
    const bytes = Uint8Array.from(readFileSync(new URL("../examples/piano." + ext, import.meta.url))).buffer;
    const fileName = "obra." + ext;
    const practice = new ScorePractice(await importScore(new File([bytes], fileName)));
    const { id } = practice;
    data.songs.push({ id, savedAt: 42, fileName, format: ext === "mxl" ? "mxl" : "musicxml",
      data: bytes, name: practice.song.name, notes: 13 });
    data.scores = [{ id, value: { hands: ["right", "left"], tracks: [1], rate: 0.75, rhythm: false,
      display: "both", section: { first: 3, last: 4, repeat: true }, accompaniment: false,
      listen: null, countIn: false, resume: true } }];
    data.points.push({ id, value: { time: 6.5, tracks: [1], rate: 0.75, countIn: false, sessionId: "score1",
      section: { from: 4.5, to: 8.5, repeat: true }, errors: 0,
      report: { completed: 1, wrong: 0, timeouts: 0, laps: 0, passages: [] } } });
    const correction = { hand: "right", finger: 5 };
    data.fingers.push({ id, value: JSON.stringify({ manual: { "0:2": correction, "0:5": correction }, automatic: {} }) });
    return data;
  }

  for (const ext of ["mxl", "xml", "musicxml"]) {
    it("restaura " + ext + " junto al MIDI antiguo sin alterar los originales", async () => {
      const data = await mixed(ext);
      const restored = await decodeLibraryBackup(encodeBackup(data));
      assert.deepEqual(restored, data);
      assert.deepEqual(await decodeLibraryBackup(encodeBackup(fixture())), fixture());
      const changed = structuredClone(data);
      changed.scores![0].value.display = "sheet";
      assert.equal(planImport(data, changed, false).conflicts.length, 1);
      assert.deepEqual(planImport(data, changed, true).updates.scores, changed.scores);
    });
  }

  it("rechaza formatos, identidades, recorridos, voces, digitación y posiciones ajenas a la partitura", async () => {
    const data = await mixed("mxl");
    for (const alter of [
      (c: Collection) => { c.songs[1].format = "musicxml"; },
      (c: Collection) => { c.songs[1].data = new ArrayBuffer(10); },
      (c: Collection) => { c.songs[1].id = "score-ff"; },
      (c: Collection) => { c.scores![0].value.section!.last = 5; },
      (c: Collection) => { c.scores![0].value.tracks = [2]; },
      (c: Collection) => { c.scores![0].value.listen = 9; },
      (c: Collection) => { c.fingers[1].value = c.fingers[1].value.replace("0:5", "4:2"); },
      (c: Collection) => { c.points[1].value.time = 6; },
    ]) {
      const copy = structuredClone(data);
      alter(copy);
      await assert.rejects(decodeLibraryBackup(encodeBackup(copy)), BackupError);
    }
  });
  it("conserva los fallos exactos y rechaza duplicados, tiempos fuera del tramo y totales incoherentes", () => {
    const data = fixture();
    const s = data.sessions[0];
    s.progress = { mode: "self", tracks: [0], section: { from: 0, to: 1 }, countIn: false,
      range: { lo: 36, hi: 96 }, input: "midi", rate: 1, tolerance: null, elapsedMs: 5000, lapErrors: 1 };
    const row = { time: 0.5, wrong: 1, timeouts: 0, rhythm: 0 };
    s.groupErrors = { complete: [row], partial: [] };
    assert.deepEqual(decodeBackup(encodeBackup(data)), data);
    const adapted = structuredClone(data);
    adapted.sessions[0].progress!.range = null;
    adapted.sessions[0].progress!.section = { from: 0.75, to: 1 };
    assert.deepEqual(decodeBackup(encodeBackup(adapted)), adapted);
    for (const invalid of [[row, row], [{ ...row, time: 2 }], [{ ...row, wrong: -1 }], [{ ...row, rhythm: 2 }], []]) {
      s.groupErrors.complete = invalid;
      assert.throws(() => decodeBackup(encodeBackup(data)), BackupError);
    }
  });

  it("recupera el modo Ritmo, los cuatro resultados y los fallos por pasaje al continuar", () => {
    const data = fixture();
    const point = data.points[0].value;
    data.sessions[0].progress = point.progress = {
      mode: "rhythm", tracks: [0], section: { from: 0, to: 1 }, countIn: false, range: { lo: 36, hi: 96 },
      rate: 0.75, input: "screen", tolerance: null, elapsedMs: 12500, lapErrors: 4,
      rhythm: { onTime: 2, early: 1, late: 1, missed: 1 },
    };
    point.report.passages.push({ from: 0, to: 1, wrong: 1, timeouts: 0, rhythm: 3 });
    const restored = decodeBackup(encodeBackup(data));
    assert.deepEqual(restored, data);
    assert.equal(planImport(data, restored, false).identical, 4);
    point.report.passages[0].rhythm = -1;
    assert.throws(() => decodeBackup(encodeBackup(data)), BackupError);
  });

  it("conserva el progreso en sesiones y continuaciones y rechaza métricas corruptas", () => {
    const data = fixture();
    const p = data.sessions[0].progress = data.points[0].value.progress = {
      mode: "self", tracks: [0], section: { from: 0, to: 1 }, countIn: false, range: { lo: 36, hi: 96 },
      rate: 0.75, input: "mic", tolerance: 35, elapsedMs: 3500, lapErrors: 1,
    };
    const restored = decodeBackup(encodeBackup(data));
    assert.deepEqual(restored, data);
    assert.equal(planImport(data, restored, false).identical, 4);
    for (const diff of [{ elapsedMs: -1 }, { lapErrors: 5 }, { tracks: [0, 0] }, { range: {} },
      { rate: 0 }, { tolerance: 77 }, { input: "otro" }, { section: null }]) {
      const invalid = JSON.parse(encodeBackup(data));
      invalid.sessions[0].progress = { ...p, ...diff };
      assert.throws(() => decodeBackup(JSON.stringify(invalid)), BackupError);
    }
    data.points[0].value.progress = { ...p, elapsedMs: -1 };
    assert.throws(() => decodeBackup(encodeBackup(data)), BackupError);
  });

  it("recupera el MIDI, el resumen, las digitaciones y el punto sin cambios", () => {
    const data = fixture();
    assert.deepEqual(decodeBackup(encodeBackup(data)), data);
    assert.ok(storageBytes(data, data.songs[0].data.byteLength) > data.songs[0].data.byteLength);
    assert.equal(storageBytes({ songs: [], sessions: [], fingers: [], points: [] }, 0), 0);
  });

  it("ignora el nombre al reconocer copias idénticas y conserva los MIDI homónimos distintos", () => {
    const data = fixture();
    const incoming = fixture();
    incoming.songs[0].fileName = "otro.midi";
    incoming.songs.push(fixture(62).songs[0]);
    const plan = planImport(data, incoming, true);
    assert.equal(plan.identical, 4);
    assert.equal(plan.added, 1);
    assert.deepEqual(plan.updates.songs, [incoming.songs[1]]);
  });

  it("respeta la elección para los conflictos sin borrar datos locales ausentes del respaldo", () => {
    const data = fixture();
    const incoming = fixture();
    incoming.sessions[0].laps++;
    incoming.points[0].value.errors++;
    incoming.fingers[0].value = '{"manual":{},"automatic":{}}';
    data.songs.push(fixture(63).songs[0]);
    const plan = planImport(data, incoming, false);
    assert.equal(plan.conflicts.length, 3);
    assert.deepEqual(plan.updates, { songs: [], sessions: [], points: [], fingers: [] });
    assert.deepEqual(planImport(data, incoming, true).updates, { ...incoming, songs: [] });
    assert.equal(data.songs.length, 2);
  });

  it("admite resúmenes y digitaciones sin MIDI guardado", () => {
    const data = fixture();
    data.songs = [];
    assert.deepEqual(decodeBackup(encodeBackup(data)), data);
  });

  it("rechaza archivos ajenos, versiones futuras, duplicados y registros dañados", () => {
    const data = fixture();
    const json = JSON.parse(encodeBackup(data));
    for (const bad of [
      { format: "otro" }, { version: 2 }, { sessions: [...json.sessions, ...json.sessions] },
      { songs: [{ ...json.songs[0], data: "AQI=" }] }, { songs: [{ ...json.songs[0], id: "demo-1" }] },
      { sessions: [{ ...json.sessions[0], completed: -1 }] }, { sessions: [{ ...json.sessions[0], songId: "demo-1" }] },
      { fingers: [{ ...json.fingers[0], value: json.fingers[0].value.replace('"finger":3', '"finger":7') }] },
      { points: [{ ...json.points[0], value: { ...json.points[0].value, section: false } }] },
      { points: [{ ...json.points[0], id: "otra:clave" }] },
    ]) assert.throws(() => decodeBackup(JSON.stringify({ ...json, ...bad })), BackupError);
    assert.throws(() => decodeBackup("{"), BackupError);
  });

  it("impide mezclar sesiones con el mismo identificador de canciones distintas", () => {
    assert.throws(() => planImport(fixture(), fixture(66), true), BackupError);
  });
});
