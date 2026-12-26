import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js/index-native.js";
import { importScore } from "../src/musicxml/import";
import { limits, ScoreError, type Problem } from "../src/musicxml/model";
import { adaptNotesToRange, ListenEngine, PracticeEngine } from "../src/motor";
import { scoreFollower } from "../src/musicxml/follow";

const example = (ext: string) => new File([readFileSync(new URL("../examples/piano." + ext, import.meta.url))], "ejemplo." + ext);
const note = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>';
const repeat = '<barline><repeat direction="backward"/></barline>';
const score = (body: string) => '<score-partwise><part-list><score-part id="P"><part-name>Piano</part-name>' +
  '</score-part></part-list><part id="P"><measure number="1">' + body + '</measure></part></score-partwise>';
const xml = (text: string) => new File([text], "piano.xml");

async function fails(file: File, ...reasons: Problem[]) {
  await assert.rejects(importScore(file), error => error instanceof ScoreError && reasons.includes(error.reason));
}

async function archive(path: string, data: string, extras: string[] = []) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const name of extras) await zip.add(name, new TextReader("x"), { level: 0 });
  await zip.add("META-INF/container.xml", new TextReader(
    '<container><rootfiles><rootfile full-path="' + path + '"/></rootfiles></container>'));
  await zip.add("music.xml", new TextReader(data));
  return new File([new Uint8Array(await zip.close())], "piano.mxl");
}

for (const ext of ["musicxml", "xml", "mxl"]) {
  it(ext + " conserva escritura y original, y produce el recorrido y los tiempos esperados", async () => {
    const file = example(ext);
    const { original, xml, part, song, occurrences, visits, defaultTempo } = await importScore(file);
    assert.equal(original, file);
    assert.equal(xml.replaceAll("\r\n", "\n"), (await example("musicxml").text()).replaceAll("\r\n", "\n"));
    assert.equal(song.name, "Dos vueltas");
    assert.equal(song.bpm, 120);
    assert.equal(defaultTempo, false);
    assert.equal(song.durationSec, 8.5);
    assert.equal(song.totalNotes, 13);
    assert.equal(part.staves, 2);
    assert.deepEqual(part.measures.map(m => [m.number, m.length, m.meter]),
      [["0", 1, [3, 4]], ["1", 3, [3, 4]], ["2", 2, [2, 4]]]);
    assert.equal(part.measures[0].events[1].pitch, null);
    const [d, sharp, tie, bass] = part.measures[1].events;
    assert.deepEqual([d.fingers, sharp.fingers], [[1], [4]]);
    assert.deepEqual(sharp.pitch, { step: "F", octave: 4, alter: 1, midi: 66 });
    assert.equal(sharp.chordWith, d.id);
    assert.deepEqual([bass.offset, bass.staff, bass.voice, bass.length], [0, 2, "2", 2]);
    assert.ok(tie.tieStart && part.measures[2].events[0].tieStop);
    assert.deepEqual(visits.map(v => [v.measureIndex, v.pass, v.quarter, v.time, v.duration]), [
      [0, 1, 0, 0, 0.5], [1, 1, 1, 0.5, 2], [2, 1, 4, 2.5, 2], [1, 2, 6, 4.5, 2], [2, 2, 9, 6.5, 2],
    ]);
    assert.deepEqual(song.tracks.map(t => t.notes.map(n => [n.midi, n.time, n.duration])), [
      [[67, 0, 0.5], [62, 0.5, 0.5], [66, 0.5, 0.5], [64, 1, 2.5], [62, 4.5, 0.5], [66, 4.5, 0.5], [64, 5, 2.5]],
      [[47, 0.5, 1], [55, 2.5, 2], [59, 2.5, 2], [47, 4.5, 1], [55, 6.5, 2], [59, 6.5, 2]],
    ]);
    const notes = song.tracks.flatMap(t => t.notes);
    assert.equal(new Set(notes.map(n => n.sourceId)).size, 13);
    assert.equal(occurrences.length, 15);
    assert.deepEqual(occurrences.filter(o => o.writtenId === "m1n2" || o.writtenId === "m2n0")
      .map(o => [o.writtenId, o.sourceId, o.visitIndex, o.time, o.duration]), [
      ["m1n2", "0:3", 1, 1, 1.5], ["m2n0", "0:3", 2, 2.5, 1],
      ["m1n2", "0:6", 3, 5, 1.5], ["m2n0", "0:6", 4, 6.5, 1],
    ]);
    assert.deepEqual(song.beats.between(0, 8.49).map(p => [p.time, p.accent]), [
      [0, false], [0.5, true], [1, false], [1.5, false], [2.5, true], [3.5, false],
      [4.5, true], [5, false], [5.5, false], [6.5, true], [7.5, false],
    ]);
    const engine = new PracticeEngine(notes);
    assert.deepEqual([...engine.groups[1].midis].sort(), [47, 62, 66]);
    assert.equal(engine.groups.length, 7);
  });
}

it("sigue cada tramo ligado en ambas pasadas y busca hacia atrás en notas sostenidas", async () => {
  const score = await importScore(example("musicxml"));
  const notes = score.song.tracks.flatMap(t => t.notes);
  const engine = new ListenEngine(notes, score.song.durationSec);
  const follower = scoreFollower(score, notes, [], true);
  function seek(time: number) {
    engine.seek(time);
    const position = follower.locate(engine.getSnapshot());
    return [position.visitIndex, [...position.highlights.keys()].sort()];
  }
  assert.deepEqual(seek(1.25), [1, ["m1n2", "m1n3"]]);
  assert.deepEqual(seek(1.5), [1, ["m1n2"]]);
  assert.deepEqual(seek(2.5), [2, ["m2n0", "m2n2", "m2n3"]]);
  assert.deepEqual(seek(4.5), [3, ["m1n0", "m1n1", "m1n3"]]);
  assert.deepEqual(seek(6.5), [4, ["m2n0", "m2n2", "m2n3"]]);
  assert.deepEqual(seek(7.5), [4, ["m2n2", "m2n3"]]);
  assert.deepEqual(seek(7), [4, ["m2n0", "m2n2", "m2n3"]]);
  assert.deepEqual(seek(8.5), [4, []]);
  assert.deepEqual(seek(0), [0, ["m0n0"]]);
});

it("mantiene la escritura al desplazar una pista y omitir las teclas imposibles de la otra", async () => {
  const score = await importScore(example("xml"));
  const original = score.song.tracks.flatMap(t => t.notes);
  const { notes, omitted } = adaptNotesToRange(original, { lo: 48, hi: 59 });
  const follower = scoreFollower(score, notes, omitted, false);
  assert.equal(follower.adaptation.get("m1n3"), "omitted");
  for (const id of ["m0n0", "m1n0", "m1n1", "m1n2", "m2n0"]) {
    assert.equal(follower.adaptation.get(id), -1);
  }
  let now = 0;
  const engine = new PracticeEngine(notes, { now: () => now, chordWindowMs: Infinity });
  engine.start();
  engine.noteOn(55);
  assert.equal(follower.locate(engine.getSnapshot()).visitIndex, 0);
  now = 500;
  engine.noteOn(50);
  engine.pause();
  now += 900;
  engine.resume();
  engine.update();
  const partial = follower.locate(engine.getSnapshot());
  assert.deepEqual([...partial.highlights], [["m1n0", "matched"], ["m1n1", "pending"]]);
  engine.noteOn(54);
  assert.equal(engine.getSnapshot().completedNotes, 3);
  assert.equal(score.part.measures[1].events[0].pitch?.midi, 62);
  assert.equal(original[1].midi, 62);
});

it("normaliza divisiones, conserva la voz más larga y toma 120 BPM sin indicación", async () => {
  const three = "<attributes><divisions>3</divisions></attributes>" + note.repeat(3);
  const body = three + "<backup><duration>3</duration></backup>" +
    note.replace("</note>", "<voice>2</voice></note>") + '</measure><measure number="2">' +
    '<attributes><divisions>8</divisions></attributes>' + note.replace(">1<", ">8<");
  const result = await importScore(xml(score(body)));
  assert.equal(result.defaultTempo, true);
  assert.equal(result.song.bpm, 120);
  assert.equal(result.visits[1].time, 0.5);
  assert.equal(result.song.durationSec, 1);
});

it("interpreta una negra con puntillo y tres recorridos con comienzo implícito", async () => {
  const metro = "<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/>" +
    "<per-minute>40</per-minute></metronome></direction-type></direction>";
  const result = await importScore(xml(score(metro + note + repeat.replace("/>", ' times="3"/>'))));
  assert.equal(result.song.bpm, 60);
  assert.equal(result.song.durationSec, 3);
  assert.deepEqual(result.visits.map(v => v.pass), [1, 2, 3]);
});

it("aplica el tempo a mitad de un pulso y recupera la fase en 6/8", async () => {
  const body = '<attributes><divisions>4</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>' +
    '<sound tempo="60"><offset>1</offset></sound>' + note.replace(">1<", ">12<");
  const { song, defaultTempo } = await importScore(xml(score(body)));
  assert.ok(defaultTempo);
  assert.equal(song.durationSec, 2.875);
  assert.equal(song.tracks[0].notes[0].duration, 2.875);
  assert.deepEqual(song.beats.between(0, 2.8).map(p => p.time), [0, 0.375, 0.875, 1.375, 1.875, 2.375]);
});

it("una cadena de ligaduras mantiene el ataque de cada voz independiente", async () => {
  const tied = (marks: string) => note.replace("</note>", "<notations>" + marks + "</notations></note>");
  const start = '<tied type="start"/>';
  const stop = '<tied type="stop"/>';
  const first = tied(start) + tied(stop + start) + tied(stop);
  const body = first + "<backup><duration>3</duration></backup>" + first.replaceAll("<notations>", "<voice>2</voice><notations>");
  const result = await importScore(xml(score(body)));
  assert.deepEqual(result.song.tracks[0].notes.map(n => [n.time, n.duration]), [[0, 1.5], [0, 1.5]]);
  assert.deepEqual(result.occurrences.map(o => o.sourceId), ["0:0", "0:1", "0:0", "0:1", "0:0", "0:1"]);
});

it("rechaza archivos vacíos, dañados, ajenos al piano y sin notas", async () => {
  await fails(new File(["x"], "f.mid"), "extension");
  await fails(xml(""), "empty");
  await fails(xml("   "), "empty");
  await fails(xml("<score-partwise>"), "xml");
  await fails(xml("<score-timewise/>"), "format");
  await fails(xml(score(note).replace("Piano", "Violin")), "piano");
  await fails(xml(score(note).replace("</part>", '</part><part id="Q"/>')), "piano");
  await fails(xml(score("<attributes><staves>3</staves></attributes>" + note)), "piano");
  await fails(xml(score("<note><rest/><duration>1</duration></note>")), "silent");
  await fails(xml(score(note.replace(">1<", ">0<"))), "invalid");
  await fails(xml(score("<backup><duration>1</duration></backup>" + note)), "invalid");
  await fails(xml(score(note.replace("<note>", "<note><chord/>"))), "invalid");
  await fails(xml(score(note.replace("<note>", "<note><grace/>"))), "notation");
  await fails(xml(score(note.replace("</note>", '<tie type="start"/></note>'))), "tie");
  await fails(xml(score(note.replace("</note>", '<tie type="stop"/></note>'))), "tie");
});

it("bloquea saltos, finales alternativos y repeticiones ambiguas", async () => {
  for (const mark of ['<sound dacapo="yes"/>', '<direction><sound dalsegno="segno"/></direction>',
    '<barline><ending number="1" type="start"/></barline>', '<direction><direction-type><words>D.S. al Coda</words></direction-type></direction>',
    '<barline location="left"><repeat direction="forward"/></barline>']) {
    await fails(xml(score(mark + note)), "jumps");
  }
  await fails(xml(score(note + repeat.replace("/>", ' times="9"/>'))), "complex");
});

it("limita bytes de entrada, profundidad, eventos escritos y eventos tras repetir", async () => {
  await fails(new File([new Uint8Array(limits.input + 1)], "grande.xml"), "size");
  await fails(xml("<a>".repeat(limits.depth + 1)), "complex");
  await fails(xml("<a " + Array.from({ length: 129 }, (_, i) => 'k' + i + '="v"').join(" ") + "/>"), "complex");
  await fails(xml(score("<note/>".repeat(limits.events + 1))), "complex");
  const many = '<attributes><divisions>2000</divisions></attributes>' + note.repeat(6300);
  await fails(xml(score(many + repeat.replace("/>", ' times="8"/>'))), "complex");
});

it("una lectura cancelada no llega a interpretar una obra nueva", async () => {
  const controller = new AbortController();
  const loading = importScore(xml(score(note)), controller.signal);
  controller.abort();
  await assert.rejects(loading, { name: "AbortError" });
});

it("no resuelve entidades ni referencias externas", async () => {
  await fails(xml('<!DOCTYPE score-partwise [<!ENTITY t SYSTEM "file:///x">]>' + score(note)), "unsafe");
  await fails(xml('<?xml-stylesheet href="https://example.invalid/style"?>' + score(note)), "unsafe");
  await fails(xml(score(note).replace("Piano", "&inexistente;")), "xml");
});

it("valida el contenedor y las rutas antes de extraer el XML indicado", async () => {
  await fails(new File(["x"], "roto.mxl"), "archive");
  await fails(await archive("ausente.xml", score(note)), "archive");
  for (const path of ["../music.xml", "/music.xml", "C:\\x.xml", "https://example.invalid/x.xml"]) {
    await fails(await archive(path, score(note)), "unsafe");
  }
  await fails(await archive("music.xml", score(note), Array.from({ length: limits.files }, (_, i) => String(i))), "size");
  await fails(await archive("music.xml", " ".repeat(limits.extracted + 1)), "size");
  const bad = await archive("music.xml", score(note), ["xx/x"]);
  const bytes = new Uint8Array(await bad.arrayBuffer());
  for (let i = 0; i < bytes.length - 3; i++) {
    if (bytes[i] === 120 && bytes[i + 1] === 120 && bytes[i + 2] === 47) bytes.set([46, 46], i);
  }
  await fails(new File([bytes], bad.name), "unsafe", "archive");
});

it("rechaza una extracción que produce más bytes de los declarados", async () => {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, dataDescriptor: false });
  await zip.add("META-INF/container.xml", new TextReader(
    '<container><rootfiles><rootfile full-path="music.xml"/></rootfiles></container>'));
  await zip.add("music.xml", new TextReader(score(note) + " ".repeat(100000)));
  const bytes = new Uint8Array(await zip.close());
  const view = new DataView(bytes.buffer);
  let edited = 0;
  // En la cabecera local y en el directorio central figura el mismo tamaño incorrecto.
  for (let i = 0; i <= bytes.length - 4; i++) {
    const key = view.getUint32(i, true);
    const offset = key === 0x04034b50 ? 22 : key === 0x02014b50 ? 24 : 0;
    if (offset && view.getUint32(i + offset, true) > 100000) {
      view.setUint32(i + offset, 1024, true);
      edited++;
    }
  }
  assert.equal(edited, 2);
  await fails(new File([bytes], "inconsistente.mxl"), "size", "archive");
});
