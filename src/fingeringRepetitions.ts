import type { Fingering, SongFingering } from "./fingering";
import type { NoteGroup } from "./motor/types";

/** El primer patrón del tramo sirve de modelo. Todos los límites son inclusivos. */
export function previewRepetitions(
  groups: readonly NoteGroup[], patternEnd: number, saved: SongFingering,
) {
  const edits = new Map<string, Fingering | null>();
  let matched = 0;
  let changed = 0;
  const length = groups.findIndex(group => group.time === patternEnd) + 1;
  if (!length) return { edits, matched, changed };

  const ordered = groups.map(group => [...group.notes].sort((a, b) => a.midi - b.midi));
  for (let start = length; start + length <= groups.length; start++) {
    let same = true;
    for (let i = 0; i < length; i++) {
      const source = ordered[i];
      const target = ordered[start + i];
      const interval = i ? groups[i].time - groups[i - 1].time : 0;
      const targetInterval = i ? groups[start + i].time - groups[start + i - 1].time : 0;
      if (source.length !== target.length || source.some((n, j) => n.midi !== target[j].midi)
        || Math.abs(targetInterval - interval) > Math.max(0.04, interval * 0.08)) {
        same = false;
        break;
      }
    }
    if (!same) continue;
    matched++;
    const before = edits.size;
    for (let i = 0; i < length; i++) {
      ordered[i].forEach((source, j) => {
        const id = source.sourceId;
        const target = ordered[start + i][j].sourceId;
        if (!id || !target || saved.manual.has(target)) return;
        const value = saved.manual.has(id) ? saved.manual.get(id) : saved.automatic.get(id);
        if (value === undefined) return;
        const current = saved.automatic.get(target);
        if (value && value.hand === current?.hand && value.finger === current.finger) return;
        edits.set(target, value);
      });
    }
    if (edits.size > before) changed++;
    start += length - 1;
  }
  return { edits, matched, changed };
}
