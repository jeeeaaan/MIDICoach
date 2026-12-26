import { fileKey, type Fingering, type Hand, type SongFingering } from "../fingering";
import { msg } from "../i18n";
import type { ParsedSong, ParsedTrack } from "../midiFile";
import type { ImportedScore, Occurrence } from "./model";

export interface Voice {
  staff: number;
  voice: string;
  hand?: Hand;
}

export function visitLabel(score: ImportedScore, index: number): string {
  const { measureIndex, pass } = score.visits[index];
  const bar = score.part.measures[measureIndex];
  const pickup = measureIndex === 0 && (bar.implicit || bar.length < bar.meter[0] * 4 / bar.meter[1]);
  return (index + 1) + " · " + (pickup ? msg("Anacrusa {0} · Pasada {1}", bar.number, pass)
    : msg("Compás {0} · Pasada {1}", bar.number, pass));
}

export function visitAt(score: ImportedScore, time: number): number {
  let lo = 0, hi = score.visits.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (score.visits[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}

/** Las pistas de práctica se pueden separar por voz sin cambiar los identificadores del archivo. */
export class ScorePractice {
  readonly score: ImportedScore;
  readonly song: ParsedSong;
  readonly id: string;
  readonly voices: Voice[] = [];
  readonly attacks = new Map<string, Occurrence>();
  readonly sources = new Map<string, string[]>();
  readonly fingering: SongFingering = { manual: new Map(), automatic: new Map(), written: new Map(), trackOf: new Map() };
  accompaniment = true;

  constructor(score: ImportedScore) {
    this.score = score;
    this.id = fileKey(new TextEncoder().encode(score.xml).buffer, "score");
    const events = new Map(score.part.measures.flatMap(m => m.events.map(n => [n.id, n] as const)));
    for (const event of score.occurrences) {
      if (!this.attacks.has(event.sourceId)) this.attacks.set(event.sourceId, event);
      const sources = this.sources.get(event.writtenId) ?? [];
      sources.push(event.sourceId);
      this.sources.set(event.writtenId, sources);
    }
    const tracks: ParsedTrack[] = [];
    for (const staffTrack of score.song.tracks) {
      const byVoice = new Map<string, ParsedTrack>();
      for (const note of staffTrack.notes) {
        const id = note.sourceId!;
        const { staff, voice } = events.get(this.attacks.get(id)!.writtenId)!;
        let track = byVoice.get(voice);
        if (!track) {
          track = { ...staffTrack, index: tracks.length, notes: [], noteCount: 0 };
          byVoice.set(voice, track);
          tracks.push(track);
          this.voices.push({ staff, voice, hand: score.part.staves === 2 ? staff === 1 ? "right" : "left" : undefined });
        }
        track.notes.push({ ...note, track: track.index });
        track.noteCount++;
        this.fingering.trackOf!.set(id, track.index);
      }
    }
    this.song = { ...score.song, tracks };
    this.refreshWritten();
  }

  title(index: number) {
    const { staff, voice } = this.voices[index];
    return msg("Pentagrama {0} · Voz {1}", staff, voice);
  }

  refreshWritten() {
    const written = this.fingering.written!;
    written.clear();
    for (const measure of this.score.part.measures) {
      for (const event of measure.events) {
        const finger = event.fingers[0];
        if (!finger) continue;
        for (const id of this.sources.get(event.id) ?? []) {
          if (!written.has(id)) {
            const voice = this.voices[this.fingering.trackOf!.get(id)!];
            written.set(id, { finger, hand: voice.hand ?? "right" });
          }
        }
      }
    }
  }

  copies(sourceId: string): readonly string[] {
    const attack = this.attacks.get(sourceId);
    return attack ? this.sources.get(attack.writtenId)! : [sourceId];
  }

  // Una sola sugerencia por símbolo aunque el algoritmo encuentre contextos distintos en cada pasada.
  unifySuggestions() {
    const auto = this.fingering.automatic;
    for (const ids of this.sources.values()) {
      if (ids.length < 2) continue;
      const first = ids.find(id => auto.has(id));
      if (first) for (const id of ids) auto.set(id, auto.get(first)!);
    }
  }

  writtenFingers(visible: ReadonlyMap<string, Fingering>) {
    const result = new Map<string, Fingering>();
    for (const [writtenId, [id]] of this.sources) {
      const value = visible.get(id);
      if (value && this.attacks.get(id)?.writtenId === writtenId) result.set(writtenId, value);
    }
    return result;
  }

  // Al pulsar la escritura repetida se prefiere la visita actual o la siguiente.
  visitFor(measure: number, current: number) {
    const visits = this.score.visits;
    const next = visits.findIndex((v, i) => i >= current && v.measureIndex === measure);
    return next >= 0 ? next : visits.findLastIndex(v => v.measureIndex === measure);
  }
}
