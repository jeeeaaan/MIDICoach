import { locale, msg, secondsFormat } from "./i18n";
import { ScoreError, type ImportedScore, type Problem } from "./musicxml/model";
import { setupScoreViewer } from "./scoreViewer";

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

export function setupScoreSelection() {
  const input = document.querySelector<HTMLInputElement>("#scoreFile")!;
  const status = document.getElementById("scoreStatus")!;
  const summary = document.getElementById("scoreSummary")!;
  const viewer = setupScoreViewer();
  let current: ImportedScore | undefined;
  let pending: AbortController | undefined;
  let problem: Problem | undefined;

  function render() {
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
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    pending?.abort();
    const request = new AbortController();
    pending = request;
    problem = undefined;
    render();
    try {
      const { importScore } = await import("./musicxml/import");
      const next = await importScore(file, request.signal);
      if (!request.signal.aborted) {
        current = next;
        void viewer.open(next);
      }
    } catch (error) {
      if (!request.signal.aborted) problem = error instanceof ScoreError ? error.reason : "read";
    } finally {
      if (pending === request) {
        pending = undefined;
        render();
      }
    }
  });

  return {
    render,
    enter() {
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
