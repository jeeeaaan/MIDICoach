import { msg } from "./i18n";
import * as toneMidi from "@tonejs/midi";
import type { Midi as MidiType } from "@tonejs/midi";
import { parseMidi as readEvents } from "midi-file";
import type { NoteEvent } from "./motor";
import { BeatMap } from "./motor/beatMap";

// @tonejs/midi es CommonJS: según el entorno (Vite o Node ESM) `Midi` llega como
// export nombrado o dentro de `default`.
type MidiModule = { Midi: typeof MidiType };
const Midi: typeof MidiType = (
  (toneMidi as unknown as Partial<MidiModule>).Midi ??
  (toneMidi as unknown as { default: MidiModule }).default.Midi
);

export interface ParsedTrack {
  /** Índice de la pista en el archivo original. */
  index: number;
  name: string;
  unnamed?: boolean;
  instrument: string;
  /** Programa General MIDI (0–127) para elegir el timbre al reproducir. */
  program: number;
  percussion: boolean;
  noteCount: number;
  notes: NoteEvent[];
}

export interface ParsedSong {
  name: string;
  durationSec: number;
  bpm: number | null;
  beats: BeatMap;
  totalNotes: number;
  /** Pistas melódicas con notas: las que se pueden practicar. */
  tracks: ParsedTrack[];
  /** Pistas de percusión: no se practican, solo suenan como acompañamiento. */
  percussion: ParsedTrack[];
}

export class MidiParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MidiParseError";
  }
}

/** @tonejs/midi asigna el canal a partir de las notas, por lo que una pista
 * dedicada a CC64 puede perderlo. Leer los controladores antes de agrupar las pistas. */
function pedalTimeline(data: Uint8Array) {
  const changes = Array.from({ length: 16 }, () => [] as { ticks: number; down: boolean }[]);
  let end = 0;
  for (const track of readEvents(data).tracks) {
    let ticks = 0;
    for (const event of track) {
      ticks += event.deltaTime;
      if (event.type === "controller" && event.controllerType === 64 && event.channel !== 9) {
        changes[event.channel].push({ ticks, down: event.value >= 64 });
      }
    }
    end = Math.max(end, ticks);
  }
  // Pares [bajada, subida). Repetir un mismo valor no reinicia el pedal.
  const intervals = changes.map(events => {
    const edges: number[] = [];
    for (const event of events.sort((a, b) => a.ticks - b.ticks)) {
      if (event.down === (edges.length % 2 === 0)) edges.push(event.ticks);
    }
    if (edges.length % 2) edges.push(end);
    return edges;
  });
  // Resolver cada Note Off por posición absoluta. Un salto o una vuelta A–B
  // no dependen de haber reproducido previamente la bajada del pedal.
  return (channel: number, start: number, off: number) => {
    const edges = intervals[channel];
    let lo = 0, hi = edges.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (edges[mid] <= start) lo = mid + 1;
      else hi = mid;
    }
    const spans: [number, number][] = [];
    for (let i = lo - lo % 2; i < edges.length && edges[i] <= off; i += 2) {
      const from = Math.max(start, edges[i]);
      if (edges[i + 1] > from) spans.push([from, edges[i + 1]]);
    }
    return spans;
  };
}

/** Lee un archivo MIDI (RF-01) y extrae notas, tiempos (s) y duraciones (s) por pista. */
export function parseMidi(data: ArrayBuffer | Uint8Array, fileName = ""): ParsedSong {
  let midi: MidiType;
  let pedalAt: ReturnType<typeof pedalTimeline>;
  try {
    pedalAt = pedalTimeline(data instanceof Uint8Array ? data : new Uint8Array(data));
    midi = new Midi(data);
  } catch {
    throw new MidiParseError(
      msg("No se pudo leer el archivo: no parece un MIDI válido o está dañado."),
    );
  }

  const { header } = midi;
  // Tone calcula el tiempo del primer cambio con su propio tempo. Antes rige el valor MIDI por defecto.
  if (header.tempos[0]?.ticks > 0) {
    header.tempos.unshift({ ticks: 0, bpm: 120 });
    header.update();
  }
  const tracks: ParsedTrack[] = [];
  const percussion: ParsedTrack[] = [];
  let durationSec = midi.duration;
  midi.tracks.forEach((t, index) => {
    if (t.notes.length === 0) return;
    const isDrums = t.instrument.percussion;
    const parsed: ParsedTrack = {
      index,
      name: t.name.trim() || `Pista ${index + 1}`,
      ...(!t.name.trim() && { unnamed: true }),
      instrument: t.instrument.name,
      program: t.instrument.number,
      percussion: isDrums,
      noteCount: t.notes.length,
      notes: t.notes.map((n) => {
        const note: NoteEvent = {
          midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity, track: index,
        };
        const off = n.ticks + n.durationTicks;
        const spans = isDrums ? [] : pedalAt(t.channel, n.ticks, off);
        if (spans.length) {
          note.pedal = spans.map(([from, to]) =>
            [header.ticksToSeconds(from) - note.time, header.ticksToSeconds(to) - note.time]);
        }
        const release = spans.at(-1)?.[1] ?? off;
        if (release > off) {
          const end = header.ticksToSeconds(release);
          note.soundingDuration = end - note.time;
          durationSec = Math.max(durationSec, end);
        }
        return note;
      }),
    };
    (isDrums ? percussion : tracks).push(parsed);
  });

  if (tracks.length === 0) {
    throw new MidiParseError(msg("El archivo no contiene notas de piano o melodía para practicar."));
  }

  const bpm = midi.header.tempos[0]?.bpm;
  return {
    name: midi.header.name.trim() || fileName.replace(/\.midi?$/i, "") || "Canción",
    durationSec,
    bpm: bpm ? Math.round(bpm) : null,
    beats: new BeatMap(header.ppq, header.tempos, header.timeSignatures),
    totalNotes: tracks.reduce((sum, t) => sum + t.noteCount, 0),
    tracks,
    percussion,
  };
}
