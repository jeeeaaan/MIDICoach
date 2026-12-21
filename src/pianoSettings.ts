import { locale, msg } from "./i18n";
import { PianoFiles } from "./audio/pianoFiles";
import { banks, type PianoBank } from "./audio/pianoSampler";
import type { SongAudio } from "./audio/songAudio";

const preference = "midicoach:piano:v1";
const mb = (bytes: number) => (bytes / 1e6).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const totals = {
  light: banks.light.reduce((n, s) => n + s.bytes, 0),
  expressive: banks.expressive.reduce((n, s) => n + s.bytes, 0),
};

export function initialPiano(): PianoBank {
  if (new URLSearchParams(location.search).get("piano") === "expresivo") return "expressive";
  try {
    if (localStorage.getItem(preference) === "expressive") return "expressive";
  } catch { /* El almacenamiento puede estar bloqueado. */ }
  return "light";
}

export function pianoFiles(base: string) {
  let storage: CacheStorage | undefined;
  try { storage = window.caches; } catch { /* El audio sigue disponible sin persistencia. */ }
  return new PianoFiles(new URL(base, document.baseURI).href, storage);
}

export function bindPianoSettings(files: PianoFiles, audio: SongAudio, initial: PianoBank) {
  const select = document.querySelector<HTMLSelectElement>("#pianoBank")!;
  const progress = document.querySelector<HTMLProgressElement>("#pianoProgress")!;
  const save = document.querySelector<HTMLButtonElement>("#savePiano")!;
  const remove = document.querySelector<HTMLButtonElement>("#removePiano")!;
  let bank = initial;
  let memory = 0;
  let temporary = false;
  select.value = bank;

  function labels() {
    select.options[0].textContent = msg("Ligero") + " · " + mb(totals.light) + " MB";
    select.options[1].textContent = msg("Expresivo") + " · " + mb(totals.expressive) + " MB";
    render();
  }

  function render() {
    const { saved, state } = files.info[bank];
    const samples = banks[bank];
    const total = totals[bank];
    const bytes = samples.reduce((n, s) => n + (saved.has(s.path) ? s.bytes : 0), 0);
    const full = saved.size === samples.length;
    const busy = state === "removing";
    const saving = state === "saving";
    const retry = state === "incomplete" || state === "storage";
    progress.max = samples.length;
    progress.value = saved.size;
    document.getElementById("pianoSize")!.textContent = msg("{0} muestras · {1} bytes en total", samples.length, total.toLocaleString(locale()));
    document.getElementById("pianoSaved")!.textContent = msg("{0} de {1} guardadas · {2} MB", saved.size, samples.length, mb(bytes));
    const downloaded = files.info.light.downloaded + files.info.expressive.downloaded;
    document.getElementById("pianoMemory")!.textContent = msg("Descarga de esta sesión: {0} MB. Audio en memoria: {1} MB.", mb(downloaded), mb(memory));
    save.disabled = busy || full;
    save.textContent = full ? msg("Listo sin conexión") : saving ? msg("Pausar") :
      retry ? msg("Reintentar") : state === "paused" ? msg("Reanudar") : msg("Guardar sin conexión");
    remove.disabled = saving || busy || !saved.size;
    const notice = busy ? msg("Liberando espacio…") :
      state === "storage" ? msg("No se pudo guardar o liberar espacio. Revisa el almacenamiento del navegador.") :
      full ? "" : state === "paused" ? msg("Descarga pausada") :
      retry ? msg("Descarga incompleta. Revisa la conexión y reintenta.") : "";
    const status = document.getElementById("pianoNotice")!;
    const text = [notice, temporary ? msg("El piano se usará solo durante esta sesión.") : ""].filter(Boolean).join(" ");
    if (status.textContent !== text) status.textContent = text;
  }

  files.onChange = render;
  select.addEventListener("change", () => {
    files.pause(bank);
    bank = select.value === "expressive" ? "expressive" : "light";
    try { localStorage.setItem(preference, bank); temporary = false; } catch { temporary = true; }
    audio.setPianoBank(bank);
    render();
    void files.inspect(bank);
  });
  save.addEventListener("click", async () => {
    const selected = bank;
    if (files.info[selected].state === "saving") return files.pause(selected);
    await files.prepare(selected);
    if (selected === bank && files.info[selected].state === "idle") audio.setPianoBank(selected);
  });
  remove.addEventListener("click", () => void files.remove(bank));
  labels();
  return {
    render: labels,
    refresh: () => files.inspect(bank),
    memoryChanged(bytes: number) { memory = bytes; render(); },
  };
}
