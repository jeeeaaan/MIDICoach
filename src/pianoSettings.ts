import { locale, msg } from "./i18n";
import { PianoFiles } from "./audio/pianoFiles";
import { banks, defaultBank, isBank, manifests, pianos, type PianoBank } from "./audio/pianoCatalog";
import type { SongAudio } from "./audio/songAudio";

const preference = "midicoach:piano:v1";
const backup = "midicoach:piano:backup:v1";
const mixPreference = "midicoach:piano:mix:v1";
const mb = (bytes: number) => (bytes / 1e6).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function initialPiano(): PianoBank {
  const query = new URLSearchParams(location.search).get("piano");
  const id = query === "expresivo" ? "expressive" : query;
  if (isBank(id)) return id;
  try {
    const saved = localStorage.getItem(preference);
    if (isBank(saved)) return saved;
  } catch { /* El almacenamiento puede estar bloqueado. */ }
  return defaultBank;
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
  const resonance = document.querySelector<HTMLInputElement>("#pianoResonance")!;
  const room = document.querySelector<HTMLInputElement>("#pianoRoom")!;
  const dry = document.querySelector<HTMLButtonElement>("#dryPiano")!;
  let bank = initial;
  let previous = defaultBank;
  try {
    const id = localStorage.getItem(backup);
    if (isBank(id)) previous = id;
  } catch { /* Sin persistencia, también se conserva el anterior en memoria. */ }
  let memory = 0;
  let temporary = false;
  let temporaryMix = false;
  const credits = document.querySelector<HTMLAnchorElement>("#pianoCredits")!;
  select.replaceChildren(...pianos.map(p => new Option(p.name, p.id)));
  select.value = bank;

  function labels() {
    pianos.forEach((p, i) => {
      const name = locale() === "en-US" ? p.nameEn ?? p.name : p.name;
      select.options[i].textContent = name + " · " + mb(p.bytes) + " MB";
    });
    render();
  }

  function render() {
    const { saved, state, outdated } = files.info[bank];
    const samples = banks[bank];
    const piano = manifests[bank];
    const total = piano.bytes;
    if (credits.dataset.bank !== bank) {
      credits.dataset.bank = bank;
      credits.href = piano.source;
      credits.textContent = [piano.attribution, piano.author, piano.license, "v" + piano.version].join(" · ");
    }
    const bytes = samples.reduce((n, s) => n + (saved.has(s.path) ? s.bytes : 0), 0);
    const full = saved.size === samples.length;
    const busy = state === "removing";
    const saving = state === "saving";
    const retry = state === "incomplete" || state === "storage";
    progress.max = samples.length;
    progress.value = saved.size;
    document.getElementById("pianoSize")!.textContent = msg("{0} muestras · {1} bytes en total", samples.length, total.toLocaleString(locale()));
    document.getElementById("pianoSaved")!.textContent = msg("{0} de {1} guardadas · {2} MB", saved.size, samples.length, mb(bytes));
    const downloaded = pianos.reduce((n, p) => n + files.info[p.id].downloaded, 0);
    document.getElementById("pianoMemory")!.textContent = msg("Descarga de esta sesión: {0} MB. Audio en memoria: {1} MB.", mb(downloaded), mb(memory));
    save.disabled = busy || (full && !outdated);
    save.textContent = full && !outdated ? msg("Listo sin conexión") : saving ? msg("Pausar") :
      retry ? msg("Reintentar") : state === "paused" ? msg("Reanudar") : outdated ? msg("Actualizar piano") : msg("Guardar sin conexión");
    remove.disabled = saving || busy || (!saved.size && !outdated);
    const notice = busy ? msg("Liberando espacio…") :
      state === "storage" ? msg("No se pudo guardar o liberar espacio. Revisa el almacenamiento del navegador.") :
      full ? "" : state === "paused" ? msg("Descarga pausada") :
      retry ? msg("Descarga incompleta. Revisa la conexión y reintenta.") : "";
    const status = document.getElementById("pianoNotice")!;
    const text = [notice, temporary || temporaryMix ? msg("El piano se usará solo durante esta sesión.") : ""].filter(Boolean).join(" ");
    if (status.textContent !== text) status.textContent = text;
  }

  function applyMix(saveMix = true) {
    const mix = { resonance: resonance.checked, room: room.checked };
    dry.disabled = !mix.resonance && !mix.room;
    audio.setPianoMix(mix);
    if (saveMix) {
      try {
        localStorage.setItem(mixPreference, JSON.stringify(mix));
        temporaryMix = false;
      } catch { temporaryMix = true; }
      render();
    }
  }

  try {
    const mix = JSON.parse(localStorage.getItem(mixPreference) ?? "null");
    resonance.checked = mix?.resonance === true;
    room.checked = mix?.room === true;
  } catch { /* El sonido seco es la configuración inicial. */ }
  applyMix(false);
  resonance.addEventListener("change", () => applyMix());
  room.addEventListener("change", () => applyMix());
  dry.addEventListener("click", () => {
    resonance.checked = room.checked = false;
    applyMix();
  });

  files.onChange = render;
  select.addEventListener("change", () => {
    files.pause(bank);
    if (files.info[bank].saved.size || audio.pianoState === "ready") previous = bank;
    bank = isBank(select.value) ? select.value : defaultBank;
    try {
      localStorage.setItem(preference, bank);
      localStorage.setItem(backup, previous);
      temporary = false;
    } catch { temporary = true; }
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
    fallback: () => previous,
    render: labels,
    refresh: () => files.inspect(bank),
    memoryChanged(bytes: number) { memory = bytes; render(); },
  };
}
