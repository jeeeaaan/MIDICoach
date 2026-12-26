import { setupScoreSelection } from "./scoreSelection";
import type { ImportedScore } from "./musicxml/model";

type View = "inicio" | "midi" | "partitura" | "ayuda";
export const formatsEnabled = import.meta.env.DEV || import.meta.env.MODE === "scores";

function currentView(): View {
  if (location.hash.startsWith("#ayuda")) return "ayuda";
  if (!formatsEnabled || location.hash === "#midi") return "midi";
  return location.hash === "#partitura" ? "partitura" : "inicio";
}

/** Las rutas controlan la visibilidad. Solo la apertura de una obra sustituye la sesión. */
export function setupNavigation(options: {
  leaveSession: () => void;
  onChange: (view: View, score?: ImportedScore) => void;
  midiFocus: () => HTMLElement;
  showDemo: () => void;
}) {
  const element = (id: string) => document.getElementById(id)!;
  const home = element("homeBtn");
  const help = element("help");
  const back = element("helpBack") as HTMLAnchorElement;
  const panels = ["songView", "stageView", "panelView"].map(element);
  const display = element("scoreDisplay") as HTMLSelectElement;
  const score = formatsEnabled ? setupScoreSelection(() => {
    if (view === "partitura") syncSession();
    else location.hash = "partitura";
  }) : null;
  let view: View | undefined;
  let origin: Exclude<View, "ayuda"> = formatsEnabled ? "inicio" : "midi";

  function showMidi() {
    if (view !== "midi") location.hash = "midi";
  }

  function inSession() {
    return view === "midi" || (view === "partitura" && !!score?.current);
  }

  function syncDisplay() {
    if (view === "partitura" && score?.current) {
      document.body.dataset.scoreDisplay = display.value;
    } else {
      delete document.body.dataset.scoreDisplay;
    }
  }

  function syncSession() {
    if (!view) return;
    syncDisplay();
    for (const panel of panels) panel.hidden = !inSession();
    options.onChange(view, view === "partitura" ? score?.current : undefined);
    syncDisplay();
  }

  if (formatsEnabled) {
    display.addEventListener("change", syncDisplay);
    const showHome = () => { location.hash = "inicio"; };
    home.addEventListener("click", showHome);
    element("scoreBack").addEventListener("click", showHome);
    element("chooseMidi").addEventListener("click", showMidi);
    element("chooseScore").addEventListener("click", () => { location.hash = "partitura"; });
    element("homeDemo").addEventListener("click", () => {
      options.showDemo();
      showMidi();
    });
  }

  function syncView() {
    const next = currentView();
    const previous = view;
    if (previous !== next) {
      if (inSession()) options.leaveSession();
      if (previous === "partitura") score?.leave();
      if (next !== "ayuda") origin = next;
      view = next;
      syncSession();
      home.hidden = !formatsEnabled || next === "inicio" || next === "ayuda";
      element("homeView").hidden = next !== "inicio";
      element("scoreView").hidden = next !== "partitura";
      if (next === "partitura") score?.enter();
      help.hidden = next !== "ayuda";
    }

    if (next === "ayuda") {
      back.href = formatsEnabled ? "#" + origin : "#";
      back.querySelector("span")!.hidden = origin !== "midi";
      back.querySelector<HTMLElement>("span:last-child")!.hidden = origin === "midi";
      const section = document.getElementById(location.hash.slice(1));
      if (section instanceof HTMLDetailsElement && help.contains(section)) {
        section.open = true;
        section.querySelector("summary")?.focus({ preventScroll: true });
        section.scrollIntoView({ block: "start" });
      } else {
        help.scrollTop = 0;
        element("helpTitle").focus({ preventScroll: true });
      }
    } else if (previous && previous !== next) {
      const target = next === "midi" ? options.midiFocus()
        : next === "partitura" ? element("scoreTitle")
        : element(previous === "partitura" ? "chooseScore" : "chooseMidi");
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
    }
  }

  window.addEventListener("hashchange", syncView);
  document.addEventListener("click", event => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (link?.hash.startsWith("#ayuda") && link.hash === location.hash) syncView();
  });
  syncView();
  return { showMidi, inSession, openScore: score?.open, viewer: score?.viewer, renderLanguage: () => score?.render() };
}
