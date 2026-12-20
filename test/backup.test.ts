import { describe, it } from "node:test";
import assert from "node:assert/strict";
import pkg from "@tonejs/midi";
import { BackupError, decodeBackup, encodeBackup, planImport, type Collection } from "../src/backup";
import { midiFingeringKey } from "../src/fingering";
import { storageBytes } from "../src/backupStore";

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
