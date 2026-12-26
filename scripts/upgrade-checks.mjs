// Prueba de actualización en el perfil desechable de verify-pwa.mjs.
// Usa el último commit del segundo, tercer o cuarto roadmap y las dependencias locales.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { build, preview } from "vite";
import tone from "@tonejs/midi";

const scores = process.argv.includes("--scores");
const fromThird = scores || process.argv.includes("--from-roadmap3");
const previous = scores ? "bc543f99134d7233f1cf9234f192faa76a52a5da" :
  fromThird ? "5e5359cbf1e5c3ad76dc7fbb5a64e2473fcb5a0b" : "2dbd3123b22389cef4e91091978953f64dba568b";

async function buildPrevious(root, dir) {
  const archive = execFileSync("git", ["archive", previous, "src", "pwa", "public", "index.html",
    "vite.config.ts", "package.json", "tsconfig.json", ...(scores ? ["scripts/validatePianos.ts"] : [])],
    { cwd: root, maxBuffer: 96 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dir], { input: archive });
  await build({ root: dir, logLevel: "error" });
}

function serve(root, port = 0) {
  return preview({ root, configFile: false, build: { outDir: scores && port ? "dist-scores" : "dist" },
    preview: { host: "127.0.0.1", port, strictPort: true, open: false } });
}

// Se ejecuta en la página. Solo se simula el dispositivo, no se inyectan registros
// en la biblioteca. Las dos versiones crean y exportan sus propios datos.
async function practice(bytes) {
  const el = id => document.getElementById(id);
  const select = (id, value) => {
    el(id).value = value;
    el(id).dispatchEvent(new Event("change", { bubbles: true }));
  };
  const input = { id: "piano", name: "Piano de prueba", type: "input", state: "connected" };
  Object.defineProperty(navigator, "requestMIDIAccess", {
    value: async () => ({ inputs: new Map([[input.id, input]]) }),
  });
  el("connect").click();
  select("keys", "61");
  const transfer = new DataTransfer();
  transfer.items.add(new File([new Uint8Array(bytes)], "Estudio.mid"));
  el("file").files = transfer.files;
  el("file").dispatchEvent(new Event("change"));
  window.startPractice = () => {
    el("practiceOptionsTitle").click();
    el("fingeringChoice").click();
    el("editFingering").click();
    select("fingeringFinger", "3");
    el("sectionChoice").click();
    select("practiceScope", "repeat");
    select("practiceSpeed", "0.75");
    el("practiceOptionsTitle").click();
    el("play").click();
  };
  window.playNotes = () => {
    for (const midi of [61, 60]) {
      input.onmidimessage({ data: Uint8Array.of(0x90, midi, 80) });
      input.onmidimessage({ data: Uint8Array.of(0x80, midi, 0) });
    }
  };
}

async function exportData() {
  const anchor = HTMLAnchorElement.prototype;
  const original = anchor.click;
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No se descargó el respaldo")), 5000);
      anchor.click = function () {
        clearTimeout(timer);
        fetch(this.href).then(r => r.json()).then(resolve, reject);
      };
      document.getElementById("exportBackup").click();
    });
  } finally {
    anchor.click = original;
  }
}

// Agotar la cuota real de localStorage del origen temporal sin llenar el disco.
function fillStorage() {
  for (let size = 1024 * 1024; size >= 1; size /= 2) {
    const value = "x".repeat(size);
    try {
      while (localStorage.length < 100) localStorage.setItem("test-" + localStorage.length, value);
    } catch (err) {
      if (err.name !== "QuotaExceededError") throw err;
    }
  }
}

export async function verifyUpgrade({ root, send, evaluate, navigate, waitFor, check }) {
  const dir = mkdtempSync(join(root, ".midicoach-upgrade-"));
  let server;
  const ui = code => evaluate(`(el => { ${code} })(id => document.getElementById(id))`);
  const until = async (condition, label) => {
    try {
      await waitFor(() => ui("return " + condition), label);
    } catch (err) {
      const state = await ui(`return [document.visibilityState, el("resumePrompt")?.hidden, el("practiceScope")?.value,
        ...["state", "expected", "errors", "libraryStatus", "message"].map(id => el(id)?.textContent)]`);
      throw new Error(err.message + " · " + state.join(" · "));
    }
  };
  const click = id => ui(`el("${id}").click()`);
  const dataPanel = async () => {
    await ui('el("libraryBtn").click(); el("dataBtn").click()');
    await until('!el("dataPanel").hidden && !el("dataPanel").inert', "abrir datos");
  };
  const exportBackup = () => evaluate(`(${exportData})()`);
  const equivalent = (a, b) => ["songs", "sessions", "fingers", "points"].every(key => isDeepStrictEqual(a[key], b[key]));
  const choose = async backup => {
    await ui(`
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(JSON.stringify(backup))}], "copia.json"));
      el("backupFile").files = transfer.files;
      el("backupFile").dispatchEvent(new Event("change"));
    `);
    await until('!el("backupPreview").hidden && !el("dataPanel").inert', "revisar el respaldo");
  };
  const openSaved = async () => {
    await click("libraryBtn");
    await until('el("libraryList").textContent.includes("Estudio.mid")', "leer Estudio.mid");
    await ui('Array.from(el("libraryList").children).find(row => row.textContent.includes("Estudio.mid")).querySelector("button").click()');
    await until('!el("library").open && !el("resumePrompt").hidden', "continuar Estudio.mid");
    await click("continuePractice");
    await until('el("playLabel").textContent === "Reanudar"', "recuperar la pausa");
  };
  try {
    await buildPrevious(root, dir);
    server = await serve(dir);
    const port = server.httpServer.address().port;
    const origin = "http://127.0.0.1:" + port;
    await navigate(origin + "/");
    await waitFor(() => evaluate("!!navigator.serviceWorker.controller"), "instalación anterior");
    const cache = () => evaluate('caches.keys().then(keys => keys.filter(k => k.startsWith("mipiano-app-")))');
    const before = await cache();
    await evaluate("fetch('/samples/salamander/C4.mp3').then(r => r.arrayBuffer()).then(b => b.byteLength)");
    check("Se instala la PWA del roadmap " + (scores ? 4 : fromThird ? 3 : 2), before.length === 1 &&
      await ui('return !!el("language")') === fromThird && await ui('return !!el("pianoBank")') === scores);
    // En la primera visita se anuncia la instalación. Reabrir la versión instalada
    // con su controlador activo antes de iniciar la práctica que recibirá el aviso.
    await navigate(origin + "/");
    await waitFor(() => evaluate("!!navigator.serviceWorker.controller"), "controlador anterior");

    const midi = new tone.Midi();
    midi.addTrack().addNote({ midi: 60, time: 0, duration: 0.4 }).addNote({ midi: 64, time: 1, duration: 0.5 });
    await evaluate(`(${practice})(${JSON.stringify([...midi.toArray()])})`);
    await until('el("songInfo").textContent.includes("Estudio")', "cargar la canción anterior");
    await click("libraryBtn");
    await until('!el("saveSong").hidden', "guardar la canción anterior");
    await click("saveSong");
    await until('el("libraryList").children.length === 1', "guardar el archivo anterior");
    await ui('el("closeLibrary").click(); window.startPractice()');
    await until('el("state").textContent.includes("Esper") && el("expected").textContent === "Do4"', "esperar Do4");
    await evaluate("window.playNotes()");
    await until('el("state").textContent.includes("Esper") && el("expected").textContent === "Mi4"', "esperar Mi4");
    await click("play");
    await dataPanel();
    const old = await exportBackup();
    check("El respaldo antiguo contiene MIDI, digitación, historial y el acorde pendiente",
      old.songs.length === 1 && old.fingers.length === 1 && old.sessions.length === 1 &&
      old.sessions[0].wrong === 1 && !!old.sessions[0].progress === fromThird && old.points[0]?.value.time === 1);
    await click("closeLibrary");
    await click("play");

    // Mantener exactamente el mismo origen y perfil durante el cambio de versión.
    await server.close();
    server = await serve(root, port);
    await evaluate("navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => true)");
    await waitFor(async () => {
      const keys = await cache();
      return keys.length === 1 && !before.includes(keys[0]);
    }, "sustituir la caché anterior");
    await until('el("message").textContent.includes("versión nueva")', "aviso de actualización");
    check("La actualización mantiene la práctica activa hasta recargar",
      await ui('return el("expected").textContent === "Mi4"'));
    // El tercer roadmap contabiliza el tiempo practicado desde el primer respaldo.
    // Tomar la referencia con esa sesión ya pausada en la página anterior.
    await click("play");
    await dataPanel();
    const beforeReload = await exportBackup();
    check("Antes de recargar se mantienen el error y el acorde pendiente",
      beforeReload.sessions[0].wrong === 1 && beforeReload.points[0].value.time === 1);
    if (scores) {
      const { verifyScores } = await import("./score-checks.mjs");
      return await verifyScores({ root, origin, navigate, send, evaluate, check, ui, until, click, choose,
        openSaved, dataPanel, exportBackup, beforeReload, equivalent, waitFor,
        stop: async () => { await server.close(); server = null; },
        start: async () => { server = await serve(root, port); } });
    }
    // Una preferencia distinta al valor inicial permite detectar si se perdió.
    const language = value => ui(`el("language").value = "${value}";
      el("language").dispatchEvent(new Event("change", { bubbles: true }))`);
    if (fromThird) await language("en");
    await server.close();
    server = null;
    await navigate(origin + "/");
    if (fromThird) {
      check("La actualización conserva el idioma inglés sin conexión",
        await ui('return el("language").value === "en" && document.documentElement.lang === "en" && el("dryPiano").textContent === "Dry sound"'));
      await language("es");
    }
    check("La nueva versión funciona sin red en español y conserva las 61 teclas",
      await ui('return el("language").value === "es" && el("keys").value === "61" && el("pianoBank").value === "light"'));
    check("La actualización conserva la muestra del banco Ligero sin red",
      await evaluate(`(async () => {
        const bytes = await (await fetch('/samples/salamander/C4.mp3')).arrayBuffer();
        const sample = await new OfflineAudioContext(2, 128, 48000).decodeAudioData(bytes.slice(0));
        return bytes.byteLength === 78718 && sample.duration > 1 && sample.getChannelData(0).some(x => Math.abs(x) > 0.001);
      })()`));
    await dataPanel();
    check("La actualización conserva todos los datos anteriores sin inventar métricas",
      equivalent(beforeReload, await exportBackup()));
    await navigate(origin + "/");
    await openSaved();
    check("Se recuperan el tramo, el 75 % y el error de la sesión anterior", await ui(`
      return el("practiceScope").value === "repeat" && el("practiceSpeed").value === "0.75" &&
        el("errors").textContent === "1" && !el("practiceRhythm").checked;
    `));
    await click("play");
    await until('el("expected").textContent === "Mi4"', "reanudar en Mi4");
    await ui('el("play").click(); el("restart").click(); el("practiceRhythm").click(); el("play").click()');
    await until('Number(el("laps").textContent) >= 1', "completar una vuelta en Ritmo");
    await click("play");
    await dataPanel();
    const current = await exportBackup();
    const rhythm = current.sessions.find(s => s.progress?.mode === "rhythm");
    check("El nuevo respaldo combina el resumen antiguo con las omisiones y los pasajes de Ritmo",
      current.sessions.length === 2 && rhythm?.progress.rhythm.missed >= 2 &&
      rhythm.groupErrors.complete.length === 2 && current.points[0]?.value.progress.mode === "rhythm");

    await send("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (const [label, backup, width, height] of [["antiguo", old, 320, 680], ["nuevo", current, 740, 360]]) {
      await navigate("about:blank");
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
      // Borrar solo los datos del origen efímero del perfil de prueba. Mantener la caché sin conexión.
      await send("Storage.clearDataForOrigin", { origin, storageTypes: "indexeddb,local_storage" });
      await navigate(origin + "/");
      await dataPanel();
      await choose(backup);
      if (backup === current) {
        await evaluate(`(${fillStorage})()`);
        await click("applyBackup");
        await until('el("libraryStatus").textContent.includes("Falta espacio")', "avisar de cuota agotada");
        await ui('for (const k of Object.keys(localStorage)) if (k.startsWith("test-")) localStorage.removeItem(k)');
        await click("dataBtn");
        await until('!el("dataPanel").hidden && !el("dataPanel").inert', "revisar el almacenamiento");
        check("La falta de espacio deja la biblioteca vacía sin una importación parcial",
          await ui('return el("exportBackup").disabled'));
        await choose(backup);
      }
      const point = await ui(`
        const button = el("applyBackup");
        button.scrollIntoView({ block: "center", behavior: "instant" });
        const bounds = button.getBoundingClientRect();
        return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      `);
      check("La vista previa permite combinar a " + width + " × " + height, await ui(`
        return el("library").scrollWidth <= el("library").clientWidth &&
          document.elementFromPoint(${point.x}, ${point.y}) === el("applyBackup");
      `));
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await until('el("libraryStatus").textContent.includes("Respaldo combinado")', "restaurar " + label);
      check("Restaurar y exportar sin red conserva el respaldo " + label, equivalent(backup, await exportBackup()));
      await navigate(origin + "/");
      await openSaved();
      check("La copia restaurada recupera el modo del respaldo " + label,
        await ui('return el("practiceRhythm").checked') === (backup === current));
      await ui('el("practiceOptionsTitle").click(); el("fingeringChoice").click(); el("editFingering").click()');
      check("La digitación del respaldo " + label + " sigue editable", await ui(`
        el("fingeringNote").selectedIndex = 0;
        el("fingeringNote").dispatchEvent(new Event("change"));
        return !el("fingeringEditor").hidden && el("fingeringFinger").value === "3";
      `));
    }
  } finally {
    await server?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
