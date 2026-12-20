import { secondsFormat } from "./i18n";
import { groupNotes } from "./motor/chords";
import type { NoteEvent, NoteGroup } from "./motor/types";
import { noteName } from "./noteNames";

export interface PracticeSectionSelection {
  notes: NoteEvent[];
  from: number;
  to: number;
  repeat: boolean;
}

export class PracticeSection {
  private groups: readonly NoteGroup[] = [];
  // Hasta que se elija un pasaje, A y B siguen los extremos de las notas tocables.
  private customBounds = false;
  private readonly mode: HTMLSelectElement;
  private readonly bounds: HTMLElement;
  private readonly start: HTMLSelectElement;
  private readonly end: HTMLSelectElement;

  constructor(
    mode: HTMLSelectElement,
    bounds: HTMLElement,
    start: HTMLSelectElement,
    end: HTMLSelectElement,
    onChange: () => void,
  ) {
    this.mode = mode;
    this.bounds = bounds;
    this.start = start;
    this.end = end;
    mode.addEventListener("change", onChange);
    start.addEventListener("change", () => {
      this.customBounds = true;
      if (start.selectedIndex > end.selectedIndex) end.selectedIndex = start.selectedIndex;
      onChange();
    });
    end.addEventListener("change", () => {
      this.customBounds = true;
      if (end.selectedIndex < start.selectedIndex) start.selectedIndex = end.selectedIndex;
      onChange();
    });
  }

  reset(): void {
    this.mode.value = "song";
    this.groups = [];
    this.customBounds = false;
    this.start.replaceChildren();
    this.end.replaceChildren();
  }

  prepareRepeat(session: readonly NoteGroup[], range: { from: number; to: number }): void {
    // Al practicar un tramo, los selectores ya contienen la canción completa.
    if (this.mode.value === "song") {
      this.groups = session;
      this.updateBounds(session);
    }
    this.customBounds = true;
    this.mode.value = "repeat";
    this.start.value = String(range.from);
    this.end.value = String(range.to);
  }

  select(notes: readonly NoteEvent[], saved?: { from: number; to: number; repeat: boolean }): PracticeSectionSelection | null {
    if (saved && notes.length) {
      this.mode.value = saved.repeat ? "repeat" : "section";
      this.groups = groupNotes(notes);
      this.updateBounds(this.groups, saved);
      this.customBounds = true;
    }
    this.mode.disabled = notes.length === 0;
    this.bounds.hidden = this.mode.value === "song" || notes.length === 0;
    if (this.bounds.hidden) return null;

    const groups = groupNotes(notes);
    if (groups.length !== this.groups.length || groups.some((group, index) => {
      const previous = this.groups[index];
      return group.time !== previous.time || group.midis.join(",") !== previous.midis.join(",");
    })) {
      this.updateBounds(groups);
    }
    this.groups = groups;
    const selected = groups.slice(this.start.selectedIndex, this.end.selectedIndex + 1);
    return {
      notes: selected.flatMap((group) => group.notes),
      from: selected[0].time,
      to: selected[selected.length - 1].notes.at(-1)!.time,
      repeat: this.mode.value === "repeat",
    };
  }

  refreshLabels(): void {
    if (this.groups.length) this.updateBounds(this.groups, { from: Number(this.start.value), to: Number(this.end.value) });
  }

  private updateBounds(groups: readonly NoteGroup[], saved?: { from: number; to: number }): void {
    const from = saved?.from ?? (this.customBounds ? Number(this.start.value) : -Infinity);
    const to = saved?.to ?? (this.customBounds ? Number(this.end.value) : Infinity);
    const first = groups.findIndex((group) => group.time >= from);
    const last = groups.findLastIndex((group) => group.time <= to);
    const startOptions = document.createDocumentFragment();
    const endOptions = document.createDocumentFragment();
    const format = secondsFormat(2);
    for (const group of groups) {
      const seconds = format.format(group.time);
      const label = `${group.index + 1}. ${seconds} s · ${group.midis.map(noteName).join(" + ")}`;
      startOptions.append(new Option(label, String(group.time)));
      endOptions.append(new Option(label, String(group.time)));
    }
    this.start.replaceChildren(startOptions);
    this.end.replaceChildren(endOptions);
    this.start.selectedIndex = first < 0 ? groups.length - 1 : first;
    this.end.selectedIndex = Math.max(this.start.selectedIndex, last);
  }
}
