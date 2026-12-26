import { msg } from "./i18n";
import type { Drawing, engrave } from "./musicxml/engraving";
import type { ImportedScore } from "./musicxml/model";

type Renderer = Awaited<ReturnType<typeof engrave>>;

export function setupScoreViewer() {
  const viewport = document.getElementById("scoreViewport")!;
  const paper = document.getElementById("scorePaper")!;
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
      state = "ready";
      render();
      restore();
    } catch (error) {
      fail(error);
    }
  }

  const observer = new ResizeObserver(() => {
    if (!viewport.clientWidth || viewport.clientWidth === width) return;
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
    render,
    leave() {
      remember();
      release();
      state = "idle";
      render();
    },
  };
}
