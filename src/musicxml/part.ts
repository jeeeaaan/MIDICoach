import { parseFinger } from "../fingering";
import { limits, requireScore, type WrittenMeasure, type WrittenNote, type WrittenPart } from "./model";
import { child, children, value, type XmlNode } from "./xml";

const semitones = new Map(Object.entries({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }));
const units = new Map(Object.entries({ whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25, "32nd": 0.125 }));
const EPS = 1e-8;

function numeric(text: string | undefined, min: number, max: number, integer = false) {
  requireScore(text && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim()));
  const n = Number(text);
  requireScore(n >= min && n <= max && (!integer || Number.isInteger(n)));
  return n;
}

function pitchOf(note: XmlNode) {
  requireScore(!child(note, "unpitched") && !child(note, "grace") && !child(note, "cue"), "notation");
  const pitch = child(note, "pitch");
  const rest = child(note, "rest");
  requireScore(Boolean(pitch) !== Boolean(rest) && children(note, "pitch").length <= 1 &&
    children(note, "rest").length <= 1 && children(note, "duration").length === 1);
  if (!pitch) return null;
  const step = value(pitch, "step");
  const base = step && semitones.get(step);
  requireScore(step && typeof base === "number");
  const alter = numeric(value(pitch, "alter") ?? "0", -3, 3, true);
  const octave = numeric(value(pitch, "octave"), 0, 9, true);
  const midi = (octave + 1) * 12 + base + alter;
  requireScore(midi >= 0 && midi <= 127);
  return { step, alter, octave, midi };
}

function readNote(node: XmlNode, id: string, cursor: number, divisions: number, base?: WrittenNote): WrittenNote {
  const chord = !!child(node, "chord");
  const pitch = pitchOf(node);
  const voice = value(node, "voice") ?? (chord ? base?.voice : undefined) ?? "1";
  requireScore(voice.length && voice.length <= 64);
  const staff = numeric(value(node, "staff") ?? "1", 1, 2, true);
  const length = numeric(value(node, "duration"), 0.000001, 1e9) / divisions;
  requireScore(length >= 1e-6 && length <= 256);
  if (chord) requireScore(base?.pitch && pitch && base.voice === voice && length <= base.length + EPS);
  const notations = children(node, "notations");
  const fingers = notations.flatMap(n => children(n, "technical"))
    .flatMap(n => children(n, "fingering")).map(n => parseFinger(n.text.trim())).filter(f => f !== null);
  const ties = children(node, "tie");
  const marks = ties.length ? ties : notations.flatMap(n => children(n, "tied"));
  requireScore(marks.every(t => ["start", "stop", "continue"].includes(t.attrs.type) && !t.attrs["time-only"]), "tie");
  requireScore(!marks.length || pitch, "tie");
  return {
    id, pitch, voice, staff, length, fingers,
    offset: chord ? base!.offset : cursor,
    chordWith: chord ? base!.id : undefined,
    tieStart: marks.some(t => t.attrs.type !== "stop"),
    tieStop: marks.some(t => t.attrs.type !== "start"),
  };
}

function direction(node: XmlNode, bar: WrittenMeasure, cursor: number, divisions: number) {
  const sound = node.name === "sound" ? node : child(node, "sound");
  const marks = children(node, "direction-type").flatMap(type => type.children);
  const jumps = ["dacapo", "dalsegno", "segno", "coda", "tocoda", "fine", "forward-repeat", "time-only"];
  requireScore(!jumps.some(key => sound?.attrs[key] !== undefined) &&
    !marks.some(m => m.name === "segno" || m.name === "coda" ||
      (m.name === "words" && /\b(d\s*\.?\s*[cs]\b|da\s+capo|dal\s+segno|coda|fine)\b/i.test(m.text))), "jumps");
  requireScore(!marks.some(m => m.name === "octave-shift"), "notation");
  const metro = marks.find(m => m.name === "metronome");
  let bpm: number;
  if (sound?.attrs.tempo !== undefined) bpm = numeric(sound.attrs.tempo, 1, 1000);
  else if (metro) {
    const unit = units.get(value(metro, "beat-unit") ?? "");
    const dots = children(metro, "beat-unit-dot").length;
    requireScore(unit && dots <= 3, "notation");
    bpm = numeric(value(metro, "per-minute"), 1, 1000) * unit * (2 - 2 ** -dots);
    requireScore(bpm >= 1 && bpm <= 1000);
  } else return;
  const offsetNode = child(sound, "offset") ?? child(node, "offset");
  const shift = offsetNode && offsetNode.attrs.sound !== "no" ? numeric(offsetNode.text, -1e9, 1e9) : 0;
  const offset = cursor + shift / divisions;
  requireScore(offset >= -EPS);
  bar.tempos.push({ offset: Math.max(0, offset), bpm });
}

function barline(node: XmlNode, bar: WrittenMeasure, cursor: number) {
  requireScore(!child(node, "ending") && !child(node, "segno") && !child(node, "coda"), "jumps");
  for (const repeat of children(node, "repeat")) {
    requireScore(node.attrs.location !== "middle" && !repeat.attrs["after-jump"], "jumps");
    if (repeat.attrs.direction === "forward") {
      requireScore(cursor === 0 && !bar.repeatStart, "jumps");
      bar.repeatStart = true;
    } else {
      requireScore(repeat.attrs.direction === "backward" && !bar.repeatTimes && node.attrs.location !== "left" && cursor > 0, "jumps");
      const times = numeric(repeat.attrs.times ?? "2", 1, 1000000, true);
      requireScore(times <= limits.passes, "complex");
      bar.repeatTimes = times;
    }
  }
}

interface Context {
  divisions: number;
  staves: number;
  meter: [number, number];
}

function measure(node: XmlNode, index: number, context: Context): WrittenMeasure {
  const bar: WrittenMeasure = {
    number: node.attrs.number ?? String(index + 1), implicit: node.attrs.implicit === "yes",
    meter: context.meter, length: 0, events: [], tempos: [], repeatStart: false,
  };
  let cursor = 0;
  let base: WrittenNote | undefined;
  for (const item of node.children) {
    if (bar.repeatTimes) requireScore(!["note", "forward", "backup"].includes(item.name), "jumps");
    if (item.name !== "note") base = undefined;
    switch (item.name) {
      case "attributes": {
        requireScore(!child(item, "transpose") && !child(item, "measure-style"), "notation");
        const divisions = value(item, "divisions");
        if (divisions !== undefined) context.divisions = numeric(divisions, 1, 1e7);
        const staves = value(item, "staves");
        if (staves !== undefined) {
          requireScore(staves === "1" || staves === "2", "piano");
          context.staves = Number(staves);
        }
        const time = child(item, "time");
        if (time) {
          requireScore(cursor === 0 && children(item, "time").length === 1 && children(time, "beats").length === 1, "notation");
          const n = numeric(value(time, "beats"), 1, 64, true);
          const d = numeric(value(time, "beat-type"), 1, 64, true);
          requireScore((d & (d - 1)) === 0, "notation");
          bar.meter = context.meter = [n, d];
        }
        break;
      }
      case "backup":
      case "forward": {
        const length = numeric(value(item, "duration"), 0.000001, 1e9) / context.divisions;
        cursor += item.name === "backup" ? -length : length;
        requireScore(cursor >= -EPS && cursor <= 256);
        if (Math.abs(cursor) < EPS) cursor = 0;
        break;
      }
      case "note": {
        const note = readNote(item, "m" + index + "n" + bar.events.length, cursor, context.divisions, base);
        requireScore(note.staff <= context.staves, "piano");
        bar.events.push(note);
        if (!note.chordWith) {
          base = note;
          cursor += note.length;
        }
        break;
      }
      case "sound":
      case "direction":
        direction(item, bar, cursor, context.divisions);
        break;
      case "barline":
        barline(item, bar, cursor);
        break;
    }
    // Una segunda voz puede terminar antes que la primera.
    bar.length = Math.max(bar.length, cursor);
  }
  requireScore(bar.length > 0 && bar.length <= 256 && bar.tempos.every(t => t.offset <= bar.length + EPS));
  bar.tempos.sort((a, b) => a.offset - b.offset);
  return bar;
}

export function readPart(root: XmlNode): WrittenPart {
  requireScore(root.name === "score-partwise", "format");
  const list = child(root, "part-list");
  const parts = children(root, "part");
  requireScore(list && children(root, "part-list").length === 1 && parts.length, "invalid");
  const descriptions = children(list, "score-part");
  requireScore(parts.length === 1 && descriptions.length === 1, "piano");
  const [info] = descriptions;
  const id = parts[0].attrs.id;
  requireScore(id && id === info.attrs.id);
  const name = value(info, "part-name") ?? "";
  requireScore(name.length <= 1024, "complex");
  const instruments = children(info, "score-instrument");
  const programs = children(info, "midi-instrument").map(m => value(m, "midi-program")).filter(p => p !== undefined);
  const names = [name, ...instruments.map(i => value(i, "instrument-name")), ...instruments.map(i => value(i, "instrument-sound"))];
  requireScore(programs.length ? programs.every(p => /^[1-6]$/.test(p))
    : names.some(n => n && /piano|\b(pno|klavier|pianoforte|keyboard|teclado)\b|钢琴|ピアノ|фортепиано/i.test(n)), "piano");
  const nodes = children(parts[0], "measure");
  requireScore(nodes.length, "silent");
  requireScore(nodes.length <= limits.measures, "complex");
  const context: Context = { divisions: 1, meter: [4, 4], staves: 1 };
  let staves = 1;
  const measures = nodes.map((node, i) => {
    const bar = measure(node, i, context);
    staves = Math.max(staves, context.staves);
    return bar;
  });
  return { id, name, staves, measures };
}
