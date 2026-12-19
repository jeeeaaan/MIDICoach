export interface SongInfo {
  id: string;
  name: string;
  fileName: string;
  notes: number;
  savedAt: number;
}

export interface LibrarySong extends SongInfo {
  data: ArrayBuffer;
}

export interface Session {
  id: string;
  songId: string;
  name: string;
  date: number;
  scope: "song" | "section" | "repeat";
  completed: number;
  wrong: number;
  timeouts: number;
  laps: number;
}

// Separar los archivos evita leer todos los MIDI al mostrar la lista.
async function transaction<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("midicoach", 1);
    open.onupgradeneeded = () => {
      for (const name of ["songs", "files", "sessions"]) open.result.createObjectStore(name);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      tx.onabort = () => reject(tx.error);
      try {
        const request = run(tx);
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export function saveSession(session: Session) {
  return transaction(["sessions"], "readwrite", tx => tx.objectStore("sessions").put(session, session.id));
}

function saveSong({ data, ...info }: LibrarySong) {
  return transaction(["songs", "files"], "readwrite", tx => {
    tx.objectStore("files").put(data, info.id);
    return tx.objectStore("songs").put(info, info.id);
  });
}

function removeSong(id: string) {
  return transaction(["songs", "files"], "readwrite", tx => {
    tx.objectStore("files").delete(id);
    return tx.objectStore("songs").delete(id);
  });
}

const labels = { song: "Canción", section: "Tramo", repeat: "Repetición" };
const dateFormat = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" });

export function setupLibrary(pause: () => void, current: () => LibrarySong | null, load: (file: File) => Promise<boolean>) {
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

  async function render(history: boolean) {
    const version = ++revision;
    button("songsBtn").setAttribute("aria-pressed", String(!history));
    button("historyBtn").setAttribute("aria-pressed", String(history));
    list.replaceChildren();
    clear.hidden = save.hidden = true;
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
        await render(false);
      });
    }
  }

  button("libraryBtn").onclick = () => {
    pause();
    dialog.showModal();
    void perform(() => render(false));
  };
  button("songsBtn").onclick = () => void perform(() => render(false));
  button("historyBtn").onclick = () => void perform(() => render(true));
  save.onclick = () => void perform(async () => {
    const file = current();
    if (!file) return;
    await saveSong({ ...file, savedAt: Date.now() });
    await render(false);
  });
  clear.onclick = () => void perform(async () => {
    if (!confirm("¿Borrar todos los resúmenes de práctica? Se conservarán tus canciones y digitaciones.")) return;
    await transaction(["sessions"], "readwrite", tx => tx.objectStore("sessions").clear());
    await render(true);
  });
}
