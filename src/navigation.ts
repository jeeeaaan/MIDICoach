import { setupScoreSelection } from "./scoreSelection";

type View = "inicio" | "midi" | "partitura" | "ayuda";
const formatsEnabled = import.meta.env.DEV;

function currentView(): View {
  if (location.hash.startsWith("#ayuda")) return "ayuda";
  if (!formatsEnabled || location.hash === "#midi") return "midi";
  return location.hash === "#partitura" ? "partitura" : "inicio";
}

/** Las rutas controlan la visibilidad. Solo la apertura de una obra sustituye la sesión. */
export function setupNavigation(options: {
  leaveMidi: () => void;
  onChange: (view: View) => void;
  midiFocus: () => HTMLElement;
  showDemo: () => void;
}) {
  const element = (id: string) => document.getElementById(id)!;
  const home = element("homeBtn");
  const help = element("help");
  const back = element("helpBack") as HTMLAnchorElement;
  const midiViews = ["songView", "stageView", "panelView"].map(element);
  const score = formatsEnabled ? setupScoreSelection() : null;
  let view: View | undefined;
  let origin: Exclude<View, "ayuda"> = formatsEnabled ? "inicio" : "midi";

  function showMidi() {
    if (view !== "midi") location.hash = "midi";
  }

  if (formatsEnabled) {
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
      if (previous === "midi") options.leaveMidi();
      if (previous === "partitura") score?.leave();
      if (next !== "ayuda") origin = next;
      view = next;
      options.onChange(next);
      home.hidden = !formatsEnabled || next === "inicio" || next === "ayuda";
      element("homeView").hidden = next !== "inicio";
      element("scoreView").hidden = next !== "partitura";
      if (next === "partitura") score?.enter();
      help.hidden = next !== "ayuda";
      for (const panel of midiViews) panel.hidden = next !== "midi";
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
  return { showMidi, inMidi: () => view === "midi", renderLanguage: () => score?.render() };
}
