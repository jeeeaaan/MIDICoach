import type { Progress } from "./practiceProgress";
import { rhythmErrors } from "./practiceProgress";

export type ErrorKind = "wrong" | "timeouts" | "rhythm";

export interface GroupErrors {
  time: number;
  wrong: number;
  timeouts: number;
  rhythm: number;
}

export interface PassageLog {
  complete: GroupErrors[];
  partial: GroupErrors[];
}

/** Conserva solo los grupos con fallos. Un grupo sin fila en una vuelta completa se tocó sin fallos. */
export class PassageRecorder {
  private readonly complete = new Map<number, GroupErrors>();
  private readonly partial = new Map<number, GroupErrors>();

  constructor(saved?: PassageLog) {
    for (const item of saved?.complete ?? []) this.complete.set(item.time, { ...item });
    for (const item of saved?.partial ?? []) this.partial.set(item.time, { ...item });
  }

  add(time: number, kind: ErrorKind) {
    const row = this.partial.get(time) ?? { time, wrong: 0, timeouts: 0, rhythm: 0 };
    row[kind]++;
    this.partial.set(time, row);
  }

  finishLap() {
    for (const row of this.partial.values()) {
      const total = this.complete.get(row.time);
      if (!total) this.complete.set(row.time, row);
      else {
        total.wrong += row.wrong;
        total.timeouts += row.timeouts;
        total.rhythm += row.rhythm;
      }
    }
    this.partial.clear();
  }

  snapshot(): PassageLog {
    return {
      complete: Array.from(this.complete.values(), row => ({ ...row })),
      partial: Array.from(this.partial.values(), row => ({ ...row })),
    };
  }
}

/** Valida el detalle de una sesión o continuación sin atribuir ceros a versiones antiguas. */
export function parsePassageLog(log: PassageLog, totals: { wrong: number; timeouts: number; laps: number },
  progress?: Progress): PassageLog | null {
  if (!log || !progress || !Array.isArray(log.complete) || !Array.isArray(log.partial)) return null;
  // Al reanudar con otro rango, A y B se ajustan a las notas que aún se pueden tocar.
  // Los errores anteriores pueden quedar fuera de esos límites y se conservan sin comparar.
  const section = progress.range ? progress.section : null;
  const result: PassageLog = { complete: [], partial: [] };
  let keys = 0, chords = 0, timing = 0;
  for (const part of ["complete", "partial"] as const) {
    const times = new Set<number>();
    for (const { time, wrong, timeouts, rhythm } of log[part]) {
      if (!Number.isFinite(time) || time < 0 || times.has(time) ||
        (section && (time < section.from || time > section.to)) ||
        ![wrong, timeouts, rhythm].every(n => Number.isSafeInteger(n) && n >= 0) ||
        wrong + timeouts + rhythm === 0) return null;
      times.add(time);
      result[part].push({ time, wrong, timeouts, rhythm });
      keys += wrong;
      chords += timeouts;
      timing += rhythm;
    }
    if (part === "complete" && (keys + chords + timing !== progress.lapErrors ||
      (!totals.laps && times.size))) return null;
  }
  return keys === totals.wrong && chords === totals.timeouts && timing === rhythmErrors(progress.rhythm) ? result : null;
}
