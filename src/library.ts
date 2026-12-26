import { locale, msg, noteCount, songTitle } from "./i18n";
import { transaction, saveSong, removeSong, formatLabel, type SongInfo, type CurrentSong, type Session } from "./libraryStore";
import { setupDataPanel } from "./dataPanel";
import { historyFor, practiceTime, sessionDetails } from "./history";
import { errorLabels } from "./passageReview";
import type { PassageLog } from "./passageLog";

const labels = {
  get song() { return msg("Canción"); },
  get section() { return msg("Tramo"); },
  get repeat() { return msg("Repetición"); },
};

export function setupLibrary(pause: () => void, current: () => CurrentSong | null, load: (file: File, info: SongInfo) => Promise<boolean>,
  changed: (fingers: string[], points: string[]) => void) {
  const data = setupDataPanel(current, changed);
  const dialog = document.querySelector<HTMLDialogElement>("#library")!;
  const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
  const list = document.getElementById("libraryList")!;
  const hint = document.getElementById("libraryHint")!;
  const status = document.getElementById("libraryStatus")!;
  const save = button("saveSong");
  const clear = button("clearHistory");
  const panel = document.getElementById("historyPanel")!;
  const songFilter = document.querySelector<HTMLSelectElement>("#historySong")!;
  const period = document.querySelector<HTMLSelectElement>("#historyDays")!;
  const summary = document.getElementById("historySummary")!;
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

  function passageList(log: PassageLog) {
    const details = document.createElement("details");
    const label = document.createElement("summary");
    label.textContent = msg("Fallos por pasaje");
    details.append(label);
    details.addEventListener("toggle", () => {
      if (!details.open || details.children.length > 1) return;
      const decimals = new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 });
      for (const part of ["complete", "partial"] as const) {
        for (const row of [...log[part]].sort((a, b) => a.time - b.time)) {
          const line = document.createElement("small");
          const counts = (["wrong", "timeouts", "rhythm"] as const)
            .filter(kind => row[kind]).map(kind => errorLabels[kind] + " " + row[kind]);
          line.textContent = decimals.format(row.time) + " s · " +
            (part === "partial" ? msg("Vuelta parcial · ") : "") + counts.join(" · ");
          details.append(line);
        }
      }
    });
    return details;
  }

  async function perform(fn: () => Promise<void>) {
    try {
      await fn();
    } catch {
      status.textContent = msg("No se pudo acceder al almacenamiento local. Revisa el espacio disponible y los permisos del sitio.");
    }
  }

  async function render(view: "songs" | "history" | "data") {
    const version = ++revision;
    const history = view === "history";
    data.reset();
    for (const tab of ["songs", "history", "data"]) button(tab + "Btn").setAttribute("aria-pressed", String(view === tab));
    list.replaceChildren();
    panel.hidden = true;
    songFilter.onchange = period.onchange = null;
    clear.hidden = save.hidden = true;
    if (view === "data") {
      hint.textContent = msg("El respaldo incluye las obras guardadas, el historial, las digitaciones y los puntos de continuación. La calibración se queda en este dispositivo.");
      return data.open();
    }
    status.textContent = msg("Cargando…");
    hint.textContent = history
      ? msg("Se comparan intentos del mismo modo y condiciones. A las teclas equivocadas se suman los acordes fuera de tiempo o, en Ritmo, las anticipaciones, retrasos y omisiones.")
      : msg("Guarda una copia en este navegador para tocar sin conexión. Conserva el archivo original.");
    const songs: SongInfo[] = await transaction(["songs"], "readonly", tx => tx.objectStore("songs").getAll());
    const sessions: Session[] = history
      ? await transaction(["sessions"], "readonly", tx => tx.objectStore("sessions").getAll()) : [];
    if (version !== revision) return;
    status.textContent = "";
    function addOpen(parent: HTMLElement, song: SongInfo) {
      action(parent, msg("Abrir"), async () => {
        const data = await transaction(["files"], "readonly", tx => tx.objectStore("files").get(song.id));
        if (version !== revision || !dialog.open) return;
        if (!(data instanceof ArrayBuffer)) throw new Error(msg("MIDI ausente"));
        if (await load(new File([data], song.fileName), song)) dialog.close();
        else status.textContent = msg("No se pudo leer la copia. Abre de nuevo el archivo original.");
      });
    }
    if (history) {
      clear.hidden = sessions.length === 0;
      if (!sessions.length) {
        status.textContent = msg("Todavía no hay prácticas guardadas.");
        return;
      }
      const saved = new Map(songs.map(song => [song.id, song]));
      const names = new Map(sessions.map(s => [s.songId, songTitle(s.songId, saved.get(s.songId)?.name ?? s.name)]));
      const selected = songFilter.value;
      songFilter.replaceChildren(new Option(msg("Todas las canciones"), ""));
      const frequencies = new Map<string, number>();
      for (const name of names.values()) frequencies.set(name, (frequencies.get(name) ?? 0) + 1);
      for (const [id, name] of [...names].sort((a, b) => a[1].localeCompare(b[1], locale()))) {
        songFilter.add(new Option(frequencies.get(name)! > 1 ? name + " · " + id : name, id));
      }
      if (names.has(selected)) songFilter.value = selected;
      panel.hidden = false;
      function showHistory() {
        const dateFormat = new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" });
        const { rows, elapsedMs, unknown } = historyFor(sessions, songFilter.value, Number(period.value));
        list.replaceChildren();
        const count = rows.length;
        const time = unknown === count ? msg("desconocido") : practiceTime(elapsedMs);
        summary.textContent = !count ? msg("Sin sesiones para estos filtros.") :
          count + (count === 1 ? msg(" sesión") : msg(" sesiones")) + msg(" · Tiempo efectivo ") + time +
          (unknown && unknown < count ? " (" + unknown + msg(" sin tiempo registrado)") : "");
        for (const { session: s, trend } of rows) {
          const laps = s.scope === "repeat" ? msg(" · Vueltas ") + s.laps : "";
          const actions = row(songTitle(s.songId, s.name), dateFormat.format(s.date) + " · " + labels[s.scope] + laps +
            msg(" · Notas ") + s.completed + msg(" · Teclas equivocadas ") + s.wrong +
            (s.progress?.rhythm ? "" : msg(" · Acordes fuera de tiempo ") + s.timeouts));
          const detail = document.createElement("small");
          detail.textContent = sessionDetails(s);
          actions.before(detail);
          if (trend) {
            const line = document.createElement("small");
            line.className = "trend";
            line.textContent = trend;
            actions.before(line);
          }
          const song = saved.get(s.songId);
          if (s.groupErrors && (s.groupErrors.complete.length || s.groupErrors.partial.length)) {
            actions.before(passageList(s.groupErrors));
          }
          if (song) addOpen(actions, song);
          action(actions, msg("Borrar sesión"), async () => {
            if (!confirm(msg("¿Borrar el resumen de «{0}» del {1}?", songTitle(s.songId, s.name), dateFormat.format(s.date)))) return;
            await transaction(["sessions"], "readwrite", tx => tx.objectStore("sessions").delete(s.id));
            if (version === revision) await render("history");
          });
        }
      }
      songFilter.onchange = period.onchange = showHistory;
      showHistory();
      return;
    }
    const file = current();
    save.textContent = file && formatLabel(file) !== "MIDI" ? msg("Guardar partitura actual") : msg("Guardar MIDI actual");
    save.hidden = !file || songs.some(s => s.id === file.id);
    if (file && !save.hidden) hint.textContent = file.fileName + " · " + hint.textContent;
    if (!file && !songs.length) status.textContent = msg("Abre una obra y vuelve aquí para guardarla.");
    for (const song of songs.sort((a, b) => b.savedAt - a.savedAt)) {
      const actions = row(song.name, formatLabel(song) + " · " + song.fileName + " · " + noteCount(song.notes));
      addOpen(actions, song);
      action(actions, msg("Quitar"), async () => {
        if (!confirm(msg("¿Quitar «{0}» de la biblioteca? Se conservarán el historial y la digitación.", song.name))) return;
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
  dialog.onclose = () => {
    // El evento se encola. Si ya se volvió a abrir, no invalidar la lectura nueva.
    if (dialog.open) return;
    revision++;
    data.reset();
  };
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
    if (!confirm(msg("¿Borrar todos los resúmenes de práctica? Se conservarán tus canciones y digitaciones."))) return;
    await transaction(["sessions"], "readwrite", tx => tx.objectStore("sessions").clear());
    await render("history");
  });
}
