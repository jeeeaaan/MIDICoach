import { transaction, saveSong, removeSong, type SongInfo, type LibrarySong, type Session } from "./libraryStore";
import { setupDataPanel } from "./dataPanel";

const labels = { song: "Canción", section: "Tramo", repeat: "Repetición" };
const dateFormat = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" });

export function setupLibrary(pause: () => void, current: () => LibrarySong | null, load: (file: File) => Promise<boolean>,
  changed: (fingers: string[], points: string[]) => void) {
  const data = setupDataPanel(current, changed);
  const dialog = document.querySelector<HTMLDialogElement>("#library")!;
  const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
  const list = document.getElementById("libraryList")!;
  const hint = document.getElementById("libraryHint")!;
  const status = document.getElementById("libraryStatus")!;
  const save = button("saveSong");
  const clear = button("clearHistory");
  let revision = 0;

  function row(name: string, description: string) {
    const li = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = name;
    const detail = document.createElement("small");
    detail.textContent = description;
    const actions = document.createElement("div");
    actions.className = "group";
    li.append(title, detail, actions);
    list.append(li);
    return actions;
  }

  function action(parent: HTMLElement, label: string, fn: () => Promise<void>) {
    const control = document.createElement("button");
    control.className = "btn ghost";
    control.textContent = label;
    control.onclick = () => void perform(fn);
    parent.append(control);
  }

  async function perform(fn: () => Promise<void>) {
    try {
      await fn();
    } catch {
      status.textContent = "No se pudo acceder al almacenamiento local. Revisa el espacio disponible y los permisos del sitio.";
    }
  }

  async function render(view: "songs" | "history" | "data") {
    const version = ++revision;
    const history = view === "history";
    data.reset();
    for (const tab of ["songs", "history", "data"]) button(tab + "Btn").setAttribute("aria-pressed", String(view === tab));
    list.replaceChildren();
    clear.hidden = save.hidden = true;
    if (view === "data") {
      hint.textContent = "El respaldo incluye los MIDI guardados, el historial, las digitaciones y los puntos de continuación. La calibración se queda en este dispositivo.";
      return data.open();
    }
    status.textContent = "Cargando…";
    hint.textContent = history
      ? "Se guarda un resumen al terminar una canción o tramo y al pausar una repetición. Solo en este navegador."
      : "Guarda una copia en este navegador para tocar sin conexión. Conserva el archivo original.";
    const songs: SongInfo[] = await transaction(["songs"], "readonly", tx => tx.objectStore("songs").getAll());
    const sessions: Session[] = history
      ? await transaction(["sessions"], "readonly", tx => tx.objectStore("sessions").getAll()) : [];
    if (version !== revision) return;
    status.textContent = "";
    function addOpen(parent: HTMLElement, song: SongInfo) {
      action(parent, "Abrir", async () => {
        const data = await transaction(["files"], "readonly", tx => tx.objectStore("files").get(song.id));
        if (version !== revision || !dialog.open) return;
        if (!(data instanceof ArrayBuffer)) throw new Error("MIDI ausente");
        if (await load(new File([data], song.fileName))) dialog.close();
        else status.textContent = "No se pudo leer la copia. Abre de nuevo el archivo original.";
      });
    }
    if (history) {
      clear.hidden = sessions.length === 0;
      if (!sessions.length) status.textContent = "Todavía no hay prácticas guardadas.";
      const saved = new Map(songs.map(song => [song.id, song]));
      for (const s of sessions.sort((a, b) => b.date - a.date)) {
        const laps = s.scope === "repeat" ? " · Vueltas " + s.laps : "";
        const actions = row(s.name, dateFormat.format(s.date) + " · " + labels[s.scope] + laps +
          " · Notas " + s.completed + " · Teclas equivocadas " + s.wrong + " · Acordes fuera de tiempo " + s.timeouts);
        const song = saved.get(s.songId);
        if (song) addOpen(actions, song);
        action(actions, "Borrar sesión", async () => {
          if (!confirm("¿Borrar el resumen de «" + s.name + "» del " + dateFormat.format(s.date) + "?")) return;
          await transaction(["sessions"], "readwrite", tx => tx.objectStore("sessions").delete(s.id));
          if (version === revision) await render("history");
        });
      }
      return;
    }
    const file = current();
    save.hidden = !file || songs.some(s => s.id === file.id);
    if (file && !save.hidden) hint.textContent = file.fileName + " · " + hint.textContent;
    if (!file && !songs.length) status.textContent = "Abre un archivo con «Abrir mi MIDI» y vuelve aquí para guardarlo.";
    for (const song of songs.sort((a, b) => b.savedAt - a.savedAt)) {
      const actions = row(song.name, song.fileName + " · " + song.notes + " notas");
      addOpen(actions, song);
      action(actions, "Quitar", async () => {
        if (!confirm("¿Quitar «" + song.name + "» de la biblioteca? Se conservarán el historial y la digitación.")) return;
        await removeSong(song.id);
        await render("songs");
      });
    }
  }

  button("libraryBtn").onclick = () => {
    pause();
    dialog.showModal();
    void perform(() => render("songs"));
  };
  dialog.onclose = () => { revision++; data.reset(); };
  for (const tab of ["songs", "history", "data"] as const) {
    button(tab + "Btn").onclick = () => void perform(() => render(tab));
  }
  save.onclick = () => void perform(async () => {
    const file = current();
    if (!file) return;
    await saveSong({ ...file, savedAt: Date.now() });
    await render("songs");
  });
  clear.onclick = () => void perform(async () => {
    if (!confirm("¿Borrar todos los resúmenes de práctica? Se conservarán tus canciones y digitaciones.")) return;
    await transaction(["sessions"], "readwrite", tx => tx.objectStore("sessions").clear());
    await render("history");
  });
}
