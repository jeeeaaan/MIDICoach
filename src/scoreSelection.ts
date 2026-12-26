import { locale, msg, secondsFormat } from "./i18n";
import { ScoreError, type ImportedScore, type Problem } from "./musicxml/model";
import { setupScoreViewer } from "./scoreViewer";
import { fileKey } from "./fingering";

const messages = {
  extension: "Elige un archivo .musicxml, .xml o .mxl.",
  empty: "El archivo está vacío. Elige otra partitura.",
  read: "No se pudo leer el archivo. Elige otra partitura.",
  size: "El archivo o su contenido descomprimido supera los límites permitidos. Prueba una partitura más pequeña.",
  archive: "El paquete MXL está dañado o no indica dónde está la partitura. Vuelve a exportarlo.",
  unsafe: "La partitura contiene rutas o declaraciones XML no permitidas. Elige otro archivo.",
  xml: "El XML está dañado. Exporta de nuevo la partitura en UTF-8.",
  format: "Se necesita una partitura MusicXML de tipo score-partwise.",
  piano: "Solo se admite una parte de piano con uno o dos pentagramas.",
  invalid: "Hay datos musicales incompletos o incorrectos. Revisa la partitura o vuelve a exportarla.",
  silent: "La partitura no contiene notas para tocar.",
  notation: "La partitura usa notación que todavía no se puede interpretar. Prueba un ejercicio más sencillo.",
  jumps: "No se pueden interpretar estos saltos, finales o repeticiones. Exporta la obra con las repeticiones desplegadas.",
  tie: "Hay una ligadura de prolongación incompleta o incompatible. Revisa la partitura.",
  complex: "Demasiados eventos, compases o repeticiones. Prueba un fragmento más corto.",
} as const satisfies Record<Problem, Parameters<typeof msg>[0]>;

export function setupScoreSelection(onSelect: (score: ImportedScore) => void) {
  const input = document.querySelector<HTMLInputElement>("#scoreFile")!;
  const status = document.getElementById("scoreStatus")!;
  const summary = document.getElementById("scoreSummary")!;
  const viewer = setupScoreViewer();
  const offline = document.getElementById("scoreOffline")!;
  const retry = document.getElementById("scoreOfflineRetry")!;
  let preparing = false;
  function offlineStatus() {
    const ready = offline.dataset.ready === "true";
    retry.hidden = preparing || ready;
    document.getElementById("scoreOfflineStatus")!.textContent = preparing
      ? msg("Preparando el visor sin conexión…") : ready ? msg("Visor disponible sin conexión")
      : msg("Faltan recursos para leer partituras sin conexión.");
  }
  async function prepareOffline() {
    if (!import.meta.env.PROD || preparing) return;
    preparing = true;
    offline.hidden = false;
    offlineStatus();
    const channel = new MessageChannel();
    let timeout = 0;
    try {
      const result = new Promise<boolean>(resolve => {
        timeout = window.setTimeout(() => resolve(false), 30000);
        channel.port1.onmessage = event => resolve(event.data === true);
      });
      const sw = navigator.serviceWorker;
      if (!sw) throw new Error();
      const controller = await Promise.race([sw.ready.then(r => r.active), result.then(() => null)]);
      controller?.postMessage("prepare-scores", [channel.port2]);
      offline.dataset.ready = String(!!controller && await result);
    } catch {
      offline.dataset.ready = "false";
    } finally {
      window.clearTimeout(timeout);
      channel.port1.close();
      preparing = false;
      offlineStatus();
    }
  }
  retry.addEventListener("click", prepareOffline);
  let current: ImportedScore | undefined;
  let pending: AbortController | undefined;
  let problem: Problem | undefined;

  function render() {
    if (!offline.hidden) offlineStatus();
    status.dataset.state = pending ? "loading" : problem ? "error" : current ? "selected" : "idle";
    status.textContent = pending ? msg("Cargando…") : problem ? msg(messages[problem])
      : current ? msg("Partitura importada: {0}", current.original.name) : "";
    document.getElementById("scoreView")!.classList.toggle("has-score", !!current);
    document.getElementById("scoreIntro")!.hidden = !!current;
    document.getElementById("scorePrompt")!.hidden = !!current;
    document.getElementById("scoreName")!.hidden = !current;
    summary.hidden = !current;
    viewer.render();
    if (!current) return;
    const { part, song, visits, defaultTempo } = current;
    document.getElementById("scoreName")!.textContent = song.name;
    document.getElementById("scoreDetails")!.textContent =
      msg("Pentagramas: {0} · Compases: {1} · Con repeticiones: {2}", part.staves, part.measures.length, visits.length);
    document.getElementById("scoreTempo")!.textContent =
      msg("Ataques: {0} · Duración: {1} s", song.totalNotes, secondsFormat(2).format(song.durationSec)) + " · " +
      (defaultTempo ? msg("Tempo inicial por defecto: 120 BPM") : msg("Tempo inicial: {0} BPM", song.bpm!.toLocaleString(locale())));
  }

  document.getElementById("openScore")!.addEventListener("click", () => input.click());
  async function open(file: File, expectedId?: string) {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    problem = undefined;
    render();
    try {
      const { importScore } = await import("./musicxml/import");
      const next = await importScore(file, request.signal);
      if (expectedId && expectedId !== fileKey(new TextEncoder().encode(next.xml).buffer, "score")) {
        throw new ScoreError("invalid");
      }
      if (!request.signal.aborted) {
        current = next;
        onSelect(next);
        if (!document.getElementById("scoreView")!.hidden) void viewer.open(next);
        return true;
      }
    } catch (error) {
      if (!request.signal.aborted) problem = error instanceof ScoreError ? error.reason : "read";
    } finally {
      if (pending === request) {
        pending = undefined;
        render();
      }
    }
    return false;
  }

  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (file) void open(file);
  });

  return {
    open,
    render,
    viewer,
    get current() { return current; },
    enter() {
      void prepareOffline();
      if (current) void viewer.open(current);
    },
    leave() {
      viewer.leave();
      pending?.abort();
      pending = undefined;
      problem = undefined;
      render();
    },
  };
}
