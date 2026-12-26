import { msg } from "./i18n";
import type { Drawing, engrave } from "./musicxml/engraving";
import type { ImportedScore } from "./musicxml/model";
import type { Position, scoreFollower } from "./musicxml/follow";
import type { EngineSnapshot } from "./motor/types";
import type { Fingering } from "./fingering";
import { BADGE_HEIGHT, BADGE_WIDTH, layoutFingerings, type FingeringAnchor } from "./fingeringLayout";

type Renderer = Awaited<ReturnType<typeof engrave>>;

export function setupScoreViewer() {
  const viewport = document.getElementById("scoreViewport")!;
  const paper = document.getElementById("scorePaper")!;
  const cursor = document.getElementById("scoreCursor")!;
  const marks = document.getElementById("scoreMarks")!;
  let fingers = new Map<string, Fingering>();
  let selection = new Set<number>();
  let editing: string | undefined;
  let edited: Element | undefined;
  const locationLabel = document.getElementById("scoreLocation")!;
  let follower: ReturnType<typeof scoreFollower> | undefined;
  let last: Position | undefined;
  let highlighted: Element[] = [];
  let marked: Element[] = [];
  const notice = document.getElementById("scoreNotice")!;
  const feedback = document.getElementById("scoreFeedback")!;
  const scale = document.getElementById("scoreScale")!;
  const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
  const smaller = button("scoreSmaller");
  const larger = button("scoreLarger");
  const fit = button("scoreFit");
  const retry = button("scoreRetry");
  const info = button("scoreInfo");
  const metadata = document.getElementById("scoreMetadata")!;
  let score: ImportedScore | undefined;
  let request: AbortController | undefined;
  let renderer: Renderer | undefined;
  let drawing: Drawing | undefined;
  let state: "idle" | "loading" | "ready" | "error" = "idle";
  let zoom = 100;
  let width = 0;
  let anchor = 0;
  let timer = 0;
  let restoredTop = 0;

  function drawMarks() {
    marks.replaceChildren();
    if (!drawing || !viewport.clientWidth) return;
    const rect = paper.getBoundingClientRect();
    const layer = document.createDocumentFragment();
    for (const index of selection) {
      const rows = drawing.measures[index];
      if (!rows) continue;
      const first = rows[0].getBoundingClientRect();
      const last = rows.at(-1)!.getBoundingClientRect();
      const bar = document.createElement("i");
      bar.dataset.measure = String(index);
      Object.assign(bar.style, { left: first.left - rect.left + "px", top: first.top - rect.top + "px",
        width: first.width + "px", height: last.bottom - first.top + "px" });
      layer.append(bar);
    }
    const anchors: FingeringAnchor[] = [];
    const size = 0.72;
    for (const [id, fingering] of fingers) {
      const b = drawing.notes.get(id)?.getBoundingClientRect();
      if (!b) continue;
      anchors.push({ id, fingering, center: (b.left + b.width / 2 - rect.left) / size,
        top: (b.top - rect.top) / size, bottom: (b.bottom - rect.top) / size,
        width: b.width / size, priority: b.top });
    }
    for (const { note, x, y } of layoutFingerings(anchors, rect.width / size, rect.height / size)) {
      const badge = document.createElement("span");
      badge.dataset.note = note.id;
      badge.dataset.hand = note.fingering.hand;
      badge.textContent = String(note.fingering.finger);
      Object.assign(badge.style, { left: x * size + "px", top: y * size + "px",
        width: BADGE_WIDTH * size + "px", height: BADGE_HEIGHT * size + "px" });
      layer.append(badge);
    }
    marks.append(layer);
  }

  function edit(id?: string) {
    editing = id;
    viewport.classList.toggle("editing", !!id);
    edited?.removeAttribute("data-editing");
    edited = id ? drawing?.notes.get(id) : undefined;
    edited?.setAttribute("data-editing", "");
    if (edited && viewport.clientWidth) {
      const box = viewport.getBoundingClientRect(), note = edited.getBoundingClientRect();
      viewport.scrollTop += note.top - box.top - viewport.clientHeight / 2;
      viewport.scrollLeft += note.left - box.left - viewport.clientWidth / 2;
    }
    invalidate();
  }

  function invalidate() {
    last = undefined;
    cursor.hidden = true;
    delete locationLabel.dataset.visit;
    for (const head of highlighted) head.removeAttribute("data-playing");
    highlighted = [];
  }

  function markRange() {
    invalidate();
    for (const head of marked) head.removeAttribute("data-shift");
    marked = [];
    if (!drawing || !follower) return;
    for (const [id, shift] of follower.adaptation) {
      const head = drawing.notes.get(id);
      if (!head) continue;
      head.setAttribute("data-shift", String(shift));
      marked.push(head);
    }
  }

  function follow(snap: EngineSnapshot) {
    if (!score || !follower || editing) return;
    const position = follower.locate(snap);
    if (position === last) return;
    invalidate();
    last = position;
    const { measureIndex, pass } = score.visits[position.visitIndex];
    locationLabel.textContent = msg("Compás {0} · Pasada {1}", score.part.measures[measureIndex].number, pass);
    locationLabel.dataset.visit = String(position.visitIndex);
    if (!drawing || !viewport.clientWidth) return;
    for (const [id, state] of position.highlights) {
      const element = drawing.notes.get(id);
      if (!element) continue;
      element.setAttribute("data-playing", state);
      highlighted.push(element);
    }
    const row = drawing.measures[measureIndex];
    const first = row[0].getBoundingClientRect();
    const bottom = row.at(-1)!.getBoundingClientRect().bottom;
    const head = position.anchor && drawing.notes.get(position.anchor);
    const x = head ? head.getBoundingClientRect().left - 5 : position.finished ? first.right - 4 : first.left;
    const box = viewport.getBoundingClientRect();
    const left = viewport.scrollLeft + x - box.left;
    const top = viewport.scrollTop + first.top - box.top;
    const height = bottom - first.top;
    cursor.style.left = left + "px";
    cursor.style.top = top + "px";
    cursor.style.height = height + "px";
    cursor.hidden = false;
    // Antes de iniciar se puede leer y ampliar libremente.
    if (snap.state === "idle" && snap.time <= 0) return;
    if (first.top < box.top || bottom > box.top + viewport.clientHeight) {
      viewport.scrollTop = top - Math.max(0, (viewport.clientHeight - height) / 2);
    }
    if (x < box.left + 8 || x > box.left + viewport.clientWidth - 30) {
      viewport.scrollLeft = left - viewport.clientWidth / 3;
    }
  }

  function render() {
    viewport.dataset.state = state;
    viewport.hidden = state === "idle" || state === "error";
    viewport.setAttribute("aria-busy", String(state === "loading"));
    notice.hidden = state !== "loading" && state !== "error";
    retry.hidden = state !== "error";
    feedback.textContent = state === "error"
      ? msg("No se pudo mostrar la partitura. Vuelve a intentarlo o elige otro archivo.")
      : msg("Dibujando la partitura…");
    scale.textContent = msg("{0} %", zoom);
    smaller.disabled = state !== "ready" || zoom <= 60;
    larger.disabled = state !== "ready" || zoom >= 200;
    fit.disabled = state !== "ready";
  }

  // El índice escrito distingue compases con el mismo número. Se conserva incluso si
  // al ensanchar la pantalla el compás pasa a compartir sistema con los anteriores.
  function remember() {
    if (!drawing || viewport.clientWidth !== width || viewport.scrollTop === restoredTop) return;
    const top = viewport.getBoundingClientRect().top;
    const rows = drawing.measures;
    let lo = 0, hi = rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const bottom = rows[mid].at(-1)!.getBoundingClientRect().bottom;
      if (bottom < top + 24) lo = mid + 1;
      else hi = mid;
    }
    anchor = lo;
    restoredTop = viewport.scrollTop;
  }

  function restore() {
    const row = drawing!.measures[anchor];
    const bounds = row[0].getBoundingClientRect();
    const box = viewport.getBoundingClientRect();
    viewport.scrollTop = anchor === 0 ? 0 : viewport.scrollTop + bounds.top - box.top - 24;
    viewport.scrollLeft = Math.max(0, viewport.scrollLeft + bounds.left - box.left - 28);
    restoredTop = viewport.scrollTop;
  }

  function release() {
    invalidate();
    marked = [];
    edited = undefined;
    marks.replaceChildren();
    window.clearTimeout(timer);
    observer.disconnect();
    request?.abort();
    request = undefined;
    drawing = undefined;
    renderer = undefined;
    paper.replaceChildren();
    paper.style.removeProperty("width");
  }

  function fail(error: unknown) {
    console.warn("MIDICoach · Partitura", error);
    release();
    state = "error";
    render();
  }

  function draw() {
    if (!renderer || !viewport.clientWidth) return;
    try {
      width = viewport.clientWidth;
      drawing = renderer.draw(width, zoom);
      markRange();
      state = "ready";
      render();
      restore();
      drawMarks();
      if (editing) edit(editing);
    } catch (error) {
      fail(error);
    }
  }

  const observer = new ResizeObserver(() => {
    invalidate();
    if (!viewport.clientWidth) return;
    if (viewport.clientWidth === width) {
      drawMarks();
      if (editing) edit(editing);
      return;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(draw, 100);
  });

  async function open(next: ImportedScore) {
    release();
    if (score !== next) {
      anchor = 0;
      zoom = 100;
      metadata.hidden = true;
      info.setAttribute("aria-expanded", "false");
    }
    score = next;
    const controller = new AbortController();
    request = controller;
    state = "loading";
    render();
    try {
      const { engrave } = await import("./musicxml/engraving");
      if (controller.signal.aborted) return;
      const loaded = await engrave(paper, next, controller.signal);
      if (controller.signal.aborted) return;
      renderer = loaded;
      observer.observe(viewport);
      draw();
    } catch (error) {
      if (!controller.signal.aborted) fail(error);
    }
  }

  function resize(value: number) {
    remember();
    zoom = value;
    draw();
  }
  viewport.addEventListener("scroll", remember, { passive: true });
  smaller.addEventListener("click", () => resize(zoom - 20));
  larger.addEventListener("click", () => resize(zoom + 20));
  fit.addEventListener("click", () => resize(100));
  retry.addEventListener("click", () => { if (score) void open(score); });
  info.addEventListener("click", () => {
    metadata.hidden = !metadata.hidden;
    info.setAttribute("aria-expanded", String(!metadata.hidden));
  });
  return {
    open,
    render() { render(); invalidate(); },
    follow,
    edit,
    setMarks(values: Map<string, Fingering>, measures: Set<number>) {
      fingers = values;
      selection = measures;
      drawMarks();
    },
    onPick(pick: (bar: number, id?: string) => void) {
      marks.addEventListener("click", event => {
        if (editing && event.target instanceof HTMLElement && event.target.dataset.note) {
          pick(-1, event.target.dataset.note);
        }
      });
      paper.addEventListener("click", event => {
        if (!drawing || (!editing && !viewport.classList.contains("picking")) || !(event.target instanceof Element)) return;
        const head = event.target.closest<SVGElement>("[data-written-id]");
        const group = event.target.closest<SVGElement>("[data-measure-index]");
        const index = group ? Number(group.dataset.measureIndex) : drawing.measures.findIndex(row => {
          const a = row[0].getBoundingClientRect(), b = row.at(-1)!.getBoundingClientRect();
          return event.clientX >= a.left && event.clientX <= a.right && event.clientY >= a.top && event.clientY <= b.bottom;
        });
        if (index >= 0) pick(index, head?.dataset.writtenId?.split(" ")[0]);
      });
    },
    rewind() {
      anchor = 0;
      viewport.scrollTo(0, 0);
      invalidate();
    },
    setFollower(next: typeof follower) {
      follower = next;
      locationLabel.textContent = "";
      markRange();
    },
    leave() {
      remember();
      release();
      state = "idle";
      render();
    },
  };
}
