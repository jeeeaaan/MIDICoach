import { locale, msg } from "./i18n";
import { BackupError, decodeBackup, decodeLibraryBackup, encodeBackup, planImport, songNames } from "./backup";
import { formatsEnabled } from "./navigation";
import { applyChanges, readCollection, readInventory, storageBytes, type Inventory } from "./backupStore";
import { formatLabel, type CurrentSong } from "./libraryStore";

function counts(data: Inventory) {
  const number = (n: number, one: string, many: string) => n.toLocaleString(locale()) + " " + (n === 1 ? one : many);
  const midi = data.songs.filter(s => formatLabel(s) === "MIDI").length;
  const scores = data.songs.length - midi;
  return [
    midi === 1 ? msg("1 MIDI") : msg("{0} MIDI", midi.toLocaleString(locale())),
    ...(scores ? [number(scores, msg("partitura"), msg("partituras"))] : []),
    ...(data.scores?.length ? [msg("Ajustes de partitura: {0}", data.scores.length)] : []),
    number(data.sessions.length, msg("sesión"), msg("sesiones")),
    number(data.fingers.length, msg("digitación"), msg("digitaciones")),
    number(data.points.length, msg("punto de continuación"), msg("puntos de continuación")),
  ].join(" · ");
}

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const kilobytes = bytes < 1048576;
  const size = bytes / (kilobytes ? 1024 : 1048576);
  return size.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + (kilobytes ? " KB" : " MB");
}

export function setupDataPanel(current: () => CurrentSong | null, changed: (fingers: string[], points: string[]) => void) {
  const el = (id: string) => document.getElementById(id)!;
  const actions = el("dataActions");
  const panel = el("dataPanel");
  const status = el("libraryStatus");
  const preview = el("backupPreview");
  const replace = el("replaceBackup") as HTMLInputElement;
  const apply = el("applyBackup") as HTMLButtonElement;
  const picker = el("backupFile") as HTMLInputElement;
  const select = el("songData") as HTMLSelectElement;
  let revision = 0;

  function reset() {
    revision++;
    panel.hidden = true;
    apply.onclick = replace.onchange = null;
    picker.value = "";
    el("conflictList").replaceChildren();
  }

  async function run(fn: (version: number) => Promise<void>) {
    const version = ++revision;
    panel.inert = true;
    status.textContent = msg("Cargando…");
    try {
      await fn(version);
    } catch (error) {
      if (revision !== version) return;
      status.textContent = error instanceof BackupError ? error.message :
        error instanceof DOMException && error.name === "QuotaExceededError"
          ? msg("Falta espacio. Libera espacio en este navegador y vuelve a intentarlo.")
          : msg("No se pudo acceder a tus datos. Revisa el espacio y los permisos de almacenamiento del sitio.");
    } finally {
      if (revision === version) panel.inert = false;
    }
  }

  function open(message = "") {
    reset();
    void run(async version => {
      const { data, midiBytes } = await readInventory(true);
      if (version !== revision) return;
      const names = songNames(data);
      const file = current();
      if (file && names.get(file.id) === file.id) names.set(file.id, file.fileName);
      el("dataSize").textContent = formatSize(storageBytes(data, midiBytes)) + msg(" de datos de práctica (aprox.)");
      el("dataCounts").textContent = counts(data);
      (el("exportBackup") as HTMLButtonElement).disabled = !names.size;
      el("songCleanup").hidden = !names.size;
      select.replaceChildren();
      const frequencies = new Map<string, number>();
      for (const name of names.values()) frequencies.set(name, (frequencies.get(name) ?? 0) + 1);
      for (const [id, name] of names) {
        const label = name === id ? (id.startsWith("score-") ? msg("Partitura sin guardar · ") : msg("MIDI sin guardar · ")) + id : frequencies.get(name)! > 1 ? name + " · " + id : name;
        select.add(new Option(label, id));
      }
      actions.hidden = panel.hidden = false;
      preview.hidden = true;
      status.textContent = message;
    });
  }

  el("exportBackup").onclick = () => void run(async version => {
    const data = await readCollection();
    if (revision !== version) return;
    const link = document.createElement("a");
    link.download = "MIDICoach-" + new Date().toISOString().slice(0, 10) + ".json";
    link.href = URL.createObjectURL(new Blob([encodeBackup(data)], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    status.textContent = msg("Guarda el archivo JSON en un lugar seguro. Incluye tus obras guardadas y tus prácticas.");
  });

  el("importBackup").onclick = () => picker.click();
  picker.onchange = () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    void run(async version => {
      const text = await file.text();
      const incoming = formatsEnabled ? await decodeLibraryBackup(text) : decodeBackup(text);
      const { data: local } = await readInventory();
      if (revision !== version) return;
      const { added, identical, conflicts } = planImport(local, incoming, false);
      el("backupCounts").textContent = counts(incoming);
      el("backupSummary").textContent = msg("Nuevos ({0}) · Iguales ({1}) · Conflictos ({2})", added, identical, conflicts.length);
      const list = el("conflictList");
      list.replaceChildren();
      for (const name of conflicts) {
        const li = document.createElement("li");
        li.textContent = name;
        list.append(li);
      }
      el("replaceLabel").hidden = !conflicts.length;
      replace.checked = false;
      function policy() {
        apply.disabled = !added && !(replace.checked && conflicts.length);
        el("backupPolicy").textContent = replace.checked ? msg("Se reemplazarán los datos en conflicto en este dispositivo.")
          : !added && !conflicts.length ? msg("Ya tienes todos estos datos.")
          : msg("Se conservarán tus datos locales y solo se añadirán los nuevos.");
      }
      replace.onchange = policy;
      policy();
      status.textContent = "";
      actions.hidden = true;
      preview.hidden = false;
      apply.onclick = () => void run(async token => {
        const { data: latest } = await readInventory();
        if (token !== revision) return;
        if (JSON.stringify(local) !== JSON.stringify(latest)) {
          return open(msg("Los datos cambiaron. Vuelve a seleccionar el respaldo para revisarlo."));
        }
        const { updates } = planImport(latest, incoming, replace.checked);
        await applyChanges(updates);
        changed(updates.fingers.map(f => f.id), [...updates.points, ...(updates.scores ?? [])].map(p => p.id));
        if (token === revision) open(msg("Respaldo combinado. ") + counts(updates));
      });
    });
  };
  el("cancelBackup").onclick = () => open();
  el("deleteSongData").onclick = () => {
    const id = select.value;
    if (!id || !confirm(msg("¿Borrar todos los datos de «{0}» de este navegador? Se eliminarán la obra guardada, sus sesiones, la digitación y el punto de continuación. No se puede deshacer.", select.selectedOptions[0].text))) return;
    void run(async version => {
      const { data } = await readInventory();
      if (version !== revision) return;
      await applyChanges({ remove: id, sessions: data.sessions });
      changed([id], [id]);
      if (version === revision) open(msg("Se borraron los datos de la canción."));
    });
  };
  return { open, reset };
}
