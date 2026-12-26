import type { EngineSnapshot, NoteEvent, NoteGroup } from "./motor/types";
import { computeRange, layoutKeys } from "./keyboardLayout";
import type { KeyRect } from "./keyboardLayout";
import { noteName } from "./noteNames";
import type { Fingering } from "./fingering";
import { BADGE_HEIGHT, BADGE_WIDTH, layoutFingerings, type FingeringAnchor } from "./fingeringLayout";

/** Segundos de canción visibles sobre el teclado. */
const LOOKAHEAD = 4;

interface NoteHit {
  id: string;
  x: number;
  y: number;
  width: number;
  bottom: number;
}

const COLORS = {
  bg: "#0f1420",
  grid: "rgba(255,255,255,0.05)",
  done: "rgba(130,150,185,0.28)",
  upcoming: "#4aa3ff",
  pending: "#ffb020",
  matched: "#3ddc84",
  wrong: "#ff5a5f",
  omitted: "rgba(255,90,95,0.3)",
  adapted: "#ffffff",
  pressed: "#9ad0ff",
  whiteKey: "#f4f6fa",
  blackKey: "#1a1f2b",
  keyBorder: "#8791a5",
  label: "#1a1f2b",
};

/** Dibuja las notas cayendo y el teclado en un solo canvas, a partir del tiempo del motor. */
export class Stage {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;

  private notes: NoteEvent[] = [];
  private previewNotes: NoteEvent[] = [];
  private omitted: NoteEvent[] = [];
  private groupOf = new Map<NoteEvent, number>();
  private maxDuration = 0;
  private range = computeRange([]);
  private keys: KeyRect[] = [];
  private byMidi = new Map<number, KeyRect>();
  private noteHits: NoteHit[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D no disponible");
    this.ctx = ctx;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  setNotes(
    notes: readonly NoteEvent[],
    groups: readonly NoteGroup[],
    omitted: readonly NoteEvent[] = [],
    layoutNotes: readonly NoteEvent[] = notes,
  ): void {
    this.noteHits = [];
    this.notes = [...notes].sort((a, b) => a.time - b.time);
    this.previewNotes = notes === layoutNotes ? this.notes : [...layoutNotes].sort((a, b) => a.time - b.time);
    this.omitted = [...omitted].sort((a, b) => a.time - b.time);
    this.maxDuration = [...this.previewNotes, ...this.omitted].reduce((m, n) => Math.max(m, n.duration), 0);
    this.groupOf = new Map();
    for (const g of groups) for (const n of g.notes) this.groupOf.set(n, g.index);
    this.range = computeRange(layoutNotes.map((n) => n.midi));
    this.relayout();
  }

  /** Devuelve la nota MIDI de la tecla bajo el puntero, o null si no está sobre el teclado. */
  keyAt(clientX: number, clientY: number): number | null {
    const r = this.canvas.getBoundingClientRect();
    const x = clientX - r.left;
    const y = clientY - r.top;
    const kbH = this.keyboardHeight();
    const top = this.h - kbH;
    if (y < top || y > this.h || x < 0 || x > this.w) return null;
    const blackBottom = top + kbH * 0.62;
    if (y <= blackBottom) {
      const hit = this.keys.find((k) => k.black && x >= k.x && x <= k.x + k.w);
      if (hit) return hit.midi;
    }
    return this.keys.find((k) => !k.black && x >= k.x && x < k.x + k.w)?.midi ?? null;
  }

  noteAt(clientX: number, clientY: number): string | null {
    const bounds = this.canvas.getBoundingClientRect();
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    return this.noteHits.findLast(
      (hit) => x >= hit.x && x <= hit.x + hit.width && y >= hit.y && y <= hit.bottom,
    )?.id ?? null;
  }

  render(
    snap: EngineSnapshot | null,
    pressed: ReadonlySet<number>,
    wrongUntil: ReadonlyMap<number, number>,
    nowMs: number,
    fingerings: ReadonlyMap<string, Fingering> | null,
    editing: { time: number; id: string } | null,
  ): void {
    const { ctx, w, h } = this;
    const kbH = this.keyboardHeight();
    const notesH = h - kbH;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, notesH);
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    for (const k of this.keys) {
      if (k.midi % 12 === 0 || k.midi % 12 === 5) {
        ctx.beginPath();
        ctx.moveTo(Math.round(k.x) + 0.5, 0);
        ctx.lineTo(Math.round(k.x) + 0.5, notesH);
        ctx.stroke();
      }
    }

    const pending = new Set(editing ? [] : snap?.pendingMidis);
    const matched = new Set(editing ? [] : snap?.matchedMidis);
    this.noteHits.length = 0;
    if (snap && notesH > 0) {
      this.drawNotes(editing?.time ?? snap.time, notesH, editing ? -1 : snap.groupIndex, matched, fingerings, editing?.id);
    }
    this.drawKeyboard(notesH, kbH, pending, matched, pressed, wrongUntil, nowMs);

    if (notesH > 0 && !editing && snap?.state === "waiting") {
      ctx.fillStyle = COLORS.pending;
      ctx.fillRect(0, notesH - 2, w, 2);
    }
  }

  // ---- internos ----

  private drawNotes(
    time: number,
    notesH: number,
    current: number,
    matched: Set<number>,
    fingerings: ReadonlyMap<string, Fingering> | null,
    selectedId?: string,
  ): void {
    const { ctx, w } = this;
    const pps = notesH / LOOKAHEAD;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, notesH);
    ctx.clip();

    // Primera nota que aún puede ser visible (las notas están ordenadas por inicio).
    const notes = selectedId === undefined ? this.notes : this.previewNotes;
    let lo = 0;
    let hi = notes.length;
    const minStart = time - this.maxDuration;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((notes[mid]?.time ?? 0) < minStart) lo = mid + 1;
      else hi = mid;
    }

    this.drawOmitted(time, notesH, minStart, pps);
    const anchors: FingeringAnchor[] = [];

    for (let i = lo; i < notes.length; i++) {
      const n = notes[i]!;
      if (n.time > time + LOOKAHEAD) break;
      const key = this.byMidi.get(n.midi);
      if (!key) continue;

      const bottom = notesH - (n.time - time) * pps;
      const height = Math.max(6, n.duration * pps);
      const top = bottom - height;
      if (bottom < 0 || top > notesH) continue;

      const gi = this.groupOf.get(n) ?? 0;
      let color = COLORS.upcoming;
      if (gi < current) color = COLORS.done;
      else if (gi === current) color = matched.has(n.midi) ? COLORS.matched : COLORS.pending;

      ctx.fillStyle = color;
      this.roundRect(key.x + 1, top, key.w - 2, height - 1.5, 4);
      if (n.originalMidi !== undefined) {
        // Nota transpuesta: contorno blanco.
        ctx.strokeStyle = COLORS.adapted;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(key.x + 1.75, top + 0.75, key.w - 3.5, height - 3);
      }
      if (n.sourceId === undefined) continue;
      if (selectedId !== undefined) {
        this.noteHits.push({
          id: n.sourceId,
          x: key.x + 1,
          y: Math.max(top, 0),
          width: key.w - 2,
          bottom: Math.min(bottom, notesH),
        });
        if (n.sourceId === selectedId) {
          ctx.strokeStyle = COLORS.pending;
          ctx.lineWidth = 2;
          ctx.strokeRect(key.x + 1, top + 1, key.w - 2, height - 2);
        }
      }
      const fingering = fingerings?.get(n.sourceId);
      if (fingering && bottom > 0 && top < notesH) {
        let priority = 2;
        if (n.sourceId === selectedId) priority = -1;
        else if (gi === current) priority = 0;
        else if (gi === current + 1) priority = 1;
        else if (gi < current) priority = 3;
        anchors.push({ id: n.sourceId, fingering, center: key.x + key.w / 2, width: key.w - 2,
          top: Math.max(0, top), bottom: Math.min(notesH, bottom), priority });
      }
    }
    if (anchors.length) this.drawFingerings(anchors, notesH, selectedId);
    ctx.restore();
  }

  private drawFingerings(anchors: FingeringAnchor[], height: number, selectedId?: string): void {
    const { ctx } = this;
    const badges = layoutFingerings(anchors, this.w, height);
    ctx.strokeStyle = "#e4edf9";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const { note, x, y, anchorY, outside } of badges) {
      if (!outside) continue;
      ctx.moveTo(note.center, anchorY);
      ctx.lineTo(Math.max(x, Math.min(note.center, x + BADGE_WIDTH)), Math.max(y, Math.min(anchorY, y + BADGE_HEIGHT)));
    }
    ctx.stroke();
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const { note, x, y } of badges) {
      ctx.fillStyle = note.fingering.hand === "left" ? "#67299b" : "#143e68";
      this.roundRect(x, y, BADGE_WIDTH, BADGE_HEIGHT, 5);
      if (selectedId === note.id) {
        ctx.strokeStyle = COLORS.pending;
        ctx.strokeRect(x + 0.75, y + 0.75, BADGE_WIDTH - 1.5, BADGE_HEIGHT - 1.5);
      }
      ctx.fillStyle = "#fff";
      ctx.fillText(String(note.fingering.finger), x + BADGE_WIDTH / 2, y + BADGE_HEIGHT / 2);
      if (selectedId !== undefined) this.noteHits.push({ id: note.id, x, y, width: BADGE_WIDTH, bottom: y + BADGE_HEIGHT });
    }
  }

  /** Notas imposibles de tocar: se dibujan en rojo tenue sobre la tecla extrema del lado al que pertenecen. */
  private drawOmitted(time: number, notesH: number, minStart: number, pps: number): void {
    const { ctx } = this;
    let lo = 0;
    let hi = this.omitted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.omitted[mid]?.time ?? 0) < minStart) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < this.omitted.length; i++) {
      const n = this.omitted[i]!;
      if (n.time > time + LOOKAHEAD) break;
      const edge = Math.min(Math.max(n.midi, this.range.lo), this.range.hi);
      const key = this.byMidi.get(edge);
      if (!key) continue;
      const bottom = notesH - (n.time - time) * pps;
      const height = Math.max(6, n.duration * pps);
      const top = bottom - height;
      if (bottom < 0 || top > notesH) continue;
      ctx.fillStyle = COLORS.omitted;
      this.roundRect(key.x + 1, top, key.w - 2, height - 1.5, 4);
    }
  }

  private drawKeyboard(
    top: number,
    kbH: number,
    pending: Set<number>,
    matched: Set<number>,
    pressed: ReadonlySet<number>,
    wrongUntil: ReadonlyMap<number, number>,
    nowMs: number,
  ): void {
    const { ctx } = this;
    const fillFor = (midi: number, base: string): string => {
      if ((wrongUntil.get(midi) ?? 0) > nowMs) return COLORS.wrong;
      if (matched.has(midi)) return COLORS.matched;
      if (pending.has(midi)) return COLORS.pending;
      if (pressed.has(midi)) return COLORS.pressed;
      return base;
    };

    const labelSize = (k: KeyRect) => Math.max(8, Math.min(12, k.w * 0.42));
    const label = (k: KeyRect, y: number, color: string) => {
      if (k.w < 14) return;
      ctx.fillStyle = color;
      ctx.font = `600 ${labelSize(k)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(noteName(k.midi), k.x + k.w / 2, y);
    };

    for (const k of this.keys) {
      if (k.black) continue;
      ctx.fillStyle = fillFor(k.midi, COLORS.whiteKey);
      ctx.fillRect(k.x, top, k.w, kbH);
      ctx.strokeStyle = COLORS.keyBorder;
      ctx.lineWidth = 1;
      ctx.strokeRect(k.x + 0.5, top + 0.5, k.w - 1, kbH - 1);
      if (pending.has(k.midi) || matched.has(k.midi) || k.midi % 12 === 0) {
        label(k, top + kbH - 8, COLORS.label);
      }
    }
    const blackH = kbH * 0.62;
    for (const k of this.keys) {
      if (!k.black) continue;
      ctx.fillStyle = fillFor(k.midi, COLORS.blackKey);
      ctx.fillRect(k.x, top, k.w, blackH);
      ctx.strokeStyle = "#000";
      ctx.strokeRect(k.x + 0.5, top + 0.5, k.w - 1, blackH - 1);
      if (pending.has(k.midi) || matched.has(k.midi)) label(k, top + blackH - 6, COLORS.label);
    }
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const { ctx } = this;
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    } else {
      ctx.fillRect(x, y, w, h);
    }
  }

  keyboardOnly = false;

  private keyboardHeight(): number {
    if (this.keyboardOnly) return this.h;
    return Math.min(170, Math.max(84, this.h * 0.26));
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.relayout();
  }

  private relayout(): void {
    this.keys = layoutKeys(this.range.lo, this.range.hi, this.w).keys;
    this.byMidi = new Map(this.keys.map((k) => [k.midi, k]));
  }
}
