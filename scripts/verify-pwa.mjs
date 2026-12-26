// Verificación de la PWA en un navegador real (Edge o Chrome, sin ventana) sobre `vite preview`.
// Uso: npm run build && node scripts/verify-pwa.mjs
// No añade dependencias: usa el protocolo de depuración (CDP) por WebSocket (Node >= 22).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { preview } from "vite";
import tone from "@tonejs/midi";
import { backupChecks } from "./backup-checks.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const BROWSERS = [
  process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "OK    " : "FALLO "} ${name}${detail ? " — " + detail : ""}`);
};

async function waitFor(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch { /* se reintenta */ }
    if (Date.now() > end) throw new Error("Tiempo agotado esperando: " + what);
    await sleep(200);
  }
}

const browserPath = BROWSERS.find((p) => existsSync(p));
if (!browserPath) {
  console.error("No se encontró Edge ni Chrome. Indica la ruta con BROWSER_PATH.");
  process.exit(2);
}

let server = null;
let bankProject;
let browser = null;
const profile = mkdtempSync(join(tmpdir(), "mipiano-pwa-"));

async function runChecks() {
  browser = spawn(browserPath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--disable-gpu", "--in-process-gpu", "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding", "about:blank"], { stdio: "ignore", windowsHide: true });
  const CDP_PORT = await waitFor(() => parseInt(readFileSync(join(profile, "DevToolsActivePort"), "utf8"), 10), "puerto del navegador");
  await waitFor(() => fetch(`http://127.0.0.1:${CDP_PORT}/json/version`).then((r) => r.ok), "navegador");
  const target = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === "page"), "pesta\u00f1a");

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
  let id = 0;
  const pending = new Map();
  const events = [];
  const exceptions = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === "Runtime.exceptionThrown") exceptions.push(msg.params.exceptionDetails.exception?.description);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "error en evaluate");
    return r.result.value;
  };
  const navigate = async (url) => {
    events.length = 0;
    await send("Page.bringToFront");
    await send("Page.navigate", { url });
    await waitFor(() => events.some((e) => e.method === "Page.loadEventFired"), "carga de " + url);
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  // Edge puede ocultar la pestaña de prueba al abrir otra en segundo plano.
  // La aplicación pausa el reloj al perder visibilidad y necesita cuadros para dibujar.
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });

  if (process.argv.includes("--upgrade") || process.argv.includes("--scores")) {
    const { verifyUpgrade } = await import("./upgrade-checks.mjs");
    await verifyUpgrade({ root: ROOT, send, evaluate, navigate, waitFor, check });
    check("Sin excepciones de JavaScript al actualizar y restaurar", !exceptions.length, exceptions.join(" | "));
    ws.close();
    return;
  }
  if (process.argv.includes("--banks")) {
    const { buildBankProject } = await import("./bank-project.mjs");
    bankProject = mkdtempSync(join(ROOT, "node_modules", "bank-test-"));
    await buildBankProject(ROOT, bankProject);
  }
  server = await preview({ root: bankProject ?? ROOT, configFile: false, preview: { host: "127.0.0.1", port: 0, open: false } });
  const ORIGIN = `http://127.0.0.1:${server.httpServer.address().port}`;
  await waitFor(() => fetch(ORIGIN + "/").then((r) => r.ok), "servidor de vista previa");

  // ---- 1. Primera visita con conexi\u00f3n ----
  await navigate(ORIGIN + "/");
  check("Contexto seguro (localhost)", await evaluate("window.isSecureContext"));
  await waitFor(() => evaluate("navigator.serviceWorker.getRegistration().then(r => !!r && !!r.active)"), "service worker activo");
  check("Service worker registrado y activo", true, await evaluate("navigator.serviceWorker.getRegistration().then(r => r.scope + ' ' + r.active.scriptURL)"));

  // Una recarga con red puede ocultar fallos en la primera lectura del precaché.
  await waitFor(() => evaluate("!!navigator.serviceWorker.controller"), "página controlada");
  check("El service worker controla la primera visita sin recargar", true);

  const cacheInfo = () => evaluate("(async()=>{const o={};for(const k of await caches.keys()){o[k]=(await (await caches.open(k)).keys()).map(r=>new URL(r.url).pathname)}return o})()");
  const c1 = await cacheInfo();
  check("Ligero es el predeterminado y Expresivo no se descarga", !c1["mipiano-expressive-v1"]?.length &&
    await evaluate("document.getElementById('pianoBank').value === 'light'"));
  const appKey = Object.keys(c1).find((k) => k.startsWith("mipiano-app-"));
  check("Cach\u00e9 de la aplicaci\u00f3n creada", !!appKey, appKey ?? "");
  const appFiles = c1[appKey] ?? [];
  check("Precach\u00e9: index, JS, CSS, manifiesto e iconos", ["/", "/manifest.webmanifest", "/icons/icon-192.png"].every((p) => appFiles.includes(p)) && appFiles.some((p) => p.endsWith(".js")) && appFiles.some((p) => p.endsWith(".css")), appFiles.length + " archivos");
  check("La primera visita NO descarga las muestras de piano", !(c1["mipiano-samples-v1"]?.length), JSON.stringify(Object.fromEntries(Object.entries(c1).map(([k, v]) => [k, v.length]))));

  const manifest = await send("Page.getAppManifest");
  check("Manifiesto sin errores", (manifest.errors ?? []).length === 0, manifest.url + (manifest.errors?.length ? " " + JSON.stringify(manifest.errors) : ""));
  const inst = await send("Page.getInstallabilityErrors");
  check("El navegador no reporta errores de instalabilidad", (inst.installabilityErrors ?? []).length === 0, JSON.stringify(inst.installabilityErrors ?? []));

  await evaluate(`(() => {
    const keys = document.getElementById("keys");
    keys.value = "61";
    keys.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);

  const midi = new tone.Midi();
  midi.addTrack().addNote({ midi: 60, time: 0, duration: 1 });
  const openOriginal = name => evaluate(`(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([${midi.toArray().join(",")}])], ${JSON.stringify(name)}));
    const picker = document.getElementById("file");
    picker.files = transfer.files;
    picker.dispatchEvent(new Event("change"));
  })()`);
  await openOriginal("local.mid");
  await waitFor(() => evaluate("document.getElementById('songInfo').textContent.includes('local')"), "abrir MIDI local");
  await evaluate("document.getElementById('libraryBtn').click()");
  await waitFor(() => evaluate("!document.getElementById('saveSong').hidden"), "ofrecer guardado");
  await evaluate("document.getElementById('saveSong').click()");
  await waitFor(() => evaluate("document.querySelectorAll('#libraryList li').length === 1"), "guardar MIDI");
  await evaluate("document.getElementById('closeLibrary').click()");
  await evaluate("document.getElementById('play').click()");
  await waitFor(() => evaluate("document.getElementById('state').textContent.includes('Esper')"), "guardar punto de práctica");

  // Muestra bajo demanda
  const sampleOnline = await evaluate("fetch('/samples/salamander/C4.mp3').then(async r => r.status + ':' + (await r.arrayBuffer()).byteLength)");
  check("Una muestra se descarga bajo demanda", sampleOnline.startsWith("200:"), sampleOnline);
  const c2 = await cacheInfo();
  const pianoUI = code => evaluate(`(() => {
    const el = id => document.getElementById(id);
    const select = value => { el("pianoBank").value = value; el("pianoBank").dispatchEvent(new Event("change")); };
    ${code}
  })()`);
  check("Alternar los pianos conserva el acorde, los errores y el avance", await pianoUI(`
    const snapshot = () => ["state","done","expected","errors"].map(id => el(id).textContent).join("|");
    const before = snapshot();
    select("expressive"); select("light"); select("expressive");
    return snapshot() === before && el("pianoProgress").max === 120;
  `));
  check("Los efectos se activan por separado y Sonido seco conserva el avance", await pianoUI(`
    const snapshot = () => ["state","done","expected","errors","volume","pianoBank"].map(id => el(id).value ?? el(id).textContent).join("|");
    const before = snapshot();
    const dry = () => el("dryPiano").disabled && !el("pianoResonance").checked && !el("pianoRoom").checked;
    if (!dry()) return false;
    el("pianoRoom").click();
    if (el("dryPiano").disabled || el("pianoResonance").checked || !el("pianoRoom").checked) return false;
    el("pianoResonance").click();
    el("dryPiano").click();
    if (!dry()) return false;
    el("pianoResonance").click();
    el("pianoRoom").click();
    return before === snapshot();
  `));
  await pianoUI(`
    const progress = el("pianoProgress");
    const observer = new MutationObserver(() => {
      if (progress.value >= 4) { observer.disconnect(); el("savePiano").click(); }
    });
    observer.observe(progress, { attributes: true });
    el("savePiano").click();
  `);
  await waitFor(() => pianoUI('return el("savePiano").textContent !== "Pausar"'), "pausa de la descarga");
  check("Se ofrece reanudar la descarga", await pianoUI('return el("savePiano").textContent === "Reanudar"'),
    await pianoUI('return el("pianoNotice").textContent + " · " + el("pianoSaved").textContent'));
  const partial = (await cacheInfo())["mipiano-expressive-v1"];
  check("Pausar conserva la parte descargada", partial.length >= 4 && partial.length < 120);
  // Provocar el error de cuota en las escrituras de MP3 del perfil temporal.
  // No llenar el disco ni modificar las cuotas reales del navegador.
  await pianoUI(`
    const put = Cache.prototype.put;
    window.restoreCachePut = () => { Cache.prototype.put = put; delete window.restoreCachePut; };
    Cache.prototype.put = function (url, response) {
      if (String(url).endsWith(".mp3")) return Promise.reject(new DOMException("full", "QuotaExceededError"));
      return put.call(this, url, response);
    };
    el("savePiano").click();
  `);
  try {
    await waitFor(() => pianoUI('return el("savePiano").textContent === "Reintentar"'), "aviso de falta de espacio");
    const quotaFiles = (await cacheInfo())["mipiano-expressive-v1"];
    check("La cuota agotada conserva las muestras anteriores y ofrece reintentar", await pianoUI(
      'return !el("savePiano").disabled && el("pianoNotice").textContent.includes("almacenamiento")') &&
      partial.every(path => quotaFiles.includes(path)));
  } finally {
    await evaluate("window.restoreCachePut()");
  }
  await pianoUI('el("savePiano").click()');
  await waitFor(() => pianoUI('return el("pianoProgress").value === 120'), "banco expresivo completo");
  const complete = await cacheInfo();
  check("Se completan las 120 muestras sin alterar Ligero", complete["mipiano-expressive-v1"].length === 120 &&
    complete["mipiano-samples-v1"].length === 1);
  if (bankProject) {
    const snapshot = () => pianoUI('return ["state","done","expected","errors"].map(id => el(id).textContent).join("|")');
    const before = await snapshot();
    await evaluate('caches.open("mipiano-bank-stage-v1").then(c => c.put("/samples/stage/old.mp3", new Response("old")))');
    for (const [id, count, version] of [["studio", 120, 1], ["stage", 6, 2]]) {
      await pianoUI(`select("${id}")`);
      if (id === "stage") {
        await waitFor(() => pianoUI('return el("savePiano").textContent === "Actualizar piano"'), "ofrecer actualización de Stage");
      }
      await pianoUI('el("savePiano").click()');
      await waitFor(() => pianoUI(`return el("pianoBank").value === "${id}" && el("pianoProgress").max === ${count}
        && el("savePiano").textContent === "Listo sin conexión"`), "descargar " + id);
      check(id + " se registra y descarga sin alterar la práctica", before === await snapshot() &&
        (await cacheInfo())["mipiano-bank-" + id + "-v" + version].length === count);
    }
    check("La actualización retira la versión anterior de Stage", !(await cacheInfo())["mipiano-bank-stage-v1"]?.length);
    await pianoUI('select("expressive")');
  }
  await pianoUI('el("settingsBtn").click()');
  for (const [width, height] of [[320, 680], [740, 360]]) for (const lang of ["es", "en"]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    check("Los controles de piano caben en " + lang + " a " + width + " × " + height, await pianoUI(`
      el("language").value = "${lang}";
      el("language").dispatchEvent(new Event("change"));
      const controls = ["audio", "volume", "pianoBank", "pianoResonance", "pianoRoom", "dryPiano",
        "savePiano", "removePiano", "metronome", "metronomeVolume"];
      return !el("settings").hidden && el("settings").scrollWidth <= el("settings").clientWidth &&
        controls.every(id => {
          const control = el(id).closest(".toggle") ?? el(id);
          control.scrollIntoView({block: "center", behavior: "instant"});
          const r = control.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth &&
            control.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }) &&
        el("pianoRoom").parentElement.textContent.trim() === "${lang === "en" ? "Room reverb" : "Reverberación de sala"}" &&
        el("pianoResonance").parentElement.textContent.trim() === "${lang === "en" ? "Pedal resonance" : "Resonancia con pedal"}" &&
        el("pianoBank").selectedOptions[0].textContent.includes("${lang === "en" ? "Expressive" : "Expresivo"}") &&
        el("dryPiano").textContent === "${lang === "en" ? "Dry sound" : "Sonido seco"}" &&
        el("savePiano").textContent === "${lang === "en" ? "Ready offline" : "Listo sin conexión"}" &&
        el("removePiano").textContent === "${lang === "en" ? "Free up space" : "Liberar espacio"}";
    `));
  }
  await send("Emulation.clearDeviceMetricsOverride");
  await pianoUI('el("language").value = "es"; el("language").dispatchEvent(new Event("change")); el("closeSettings").click()');
  check("...y queda guardada (solo esa)", JSON.stringify(c2["mipiano-samples-v1"]) === JSON.stringify(["/samples/salamander/C4.mp3"]), JSON.stringify(c2["mipiano-samples-v1"]));
  if (bankProject) await pianoUI('select("stage")');

  // ---- 2. Sin conexi\u00f3n: se apaga el servidor ----
  await navigate("about:blank");
  await server.close();
  server = null;
  await waitFor(() => fetch(ORIGIN + "/").then(() => false, () => true), "servidor apagado");
  check("Servidor apagado (sin red hacia la aplicaci\u00f3n)", true);

  await navigate(ORIGIN + "/");
  const offline = await evaluate("({title: document.title, play: !!document.getElementById('play'), stage: !!document.getElementById('stage'), css: getComputedStyle(document.body).backgroundColor})");
  check("Sin conexi\u00f3n: la p\u00e1gina carga desde la cach\u00e9", offline.title === "MIDICoach · Pr\u00e1ctica de piano" && offline.play && offline.stage, JSON.stringify(offline));
  check("Sin conexi\u00f3n: el CSS se aplic\u00f3", offline.css !== "rgba(0, 0, 0, 0)" && offline.css !== "rgb(255, 255, 255)", offline.css);

  check("Sin conexión: se recupera el teclado de 61 teclas al volver a abrir",
    await evaluate("document.getElementById('keys').value === '61'"));
  await evaluate("document.getElementById('libraryBtn').click()");
  await waitFor(() => evaluate("!!document.querySelector('#libraryList button')"), "leer biblioteca sin red");
  await evaluate("document.querySelector('#libraryList button').click()");
  await waitFor(() => evaluate("!document.getElementById('library').open"), "abrir copia sin conexión");
  check("Sin conexión: la biblioteca recupera el MIDI tras cerrar la página",
    await evaluate("document.getElementById('songInfo').textContent.includes('local')"));
  check("Sin conexión: se ofrece continuar", await evaluate("!document.getElementById('resumePrompt').hidden"));
  await evaluate("document.getElementById('continuePractice').click()");
  await waitFor(() => evaluate("document.getElementById('playLabel').textContent === 'Reanudar'"), "continuar en pausa");
  check("Sin conexión: continuar no inicia la reproducción", await evaluate("document.getElementById('state').textContent === 'En pausa'"));
  await openOriginal("renombrado.mid");
  await waitFor(() => evaluate("document.getElementById('songInfo').textContent.includes('renombrado')"), "volver a elegir el original");
  check("El archivo renombrado recupera el mismo punto", await evaluate("!document.getElementById('resumePrompt').hidden"));
  await evaluate("document.getElementById('startFresh').click()");
  await openOriginal("original.mid");
  await waitFor(() => evaluate("document.getElementById('songInfo').textContent.includes('original')"), "volver a abrir desde el inicio");
  check("Desde el inicio descarta el punto de continuación", await evaluate("document.getElementById('resumePrompt').hidden"));
  await evaluate("document.getElementById('demo').click()");
  const song = await evaluate("document.getElementById('songInfo').textContent");
  check("Sin conexi\u00f3n: el JavaScript funciona (cargar la canci\u00f3n de prueba)", /pistas?/.test(song), song);

  const startMode = async mode => {
    await evaluate(`(() => {
      const selector = document.getElementById("mode");
      selector.value = "${mode}";
      selector.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await waitFor(() => evaluate("!document.getElementById('play').disabled"), "habilitar reproducción");
    await evaluate("document.getElementById('play').click()");
  };
  await startMode("listen");
  check("La mezcla elegida se recupera sin conexión", await pianoUI('return el("pianoResonance").checked && el("pianoRoom").checked && !el("dryPiano").disabled'));
  if (bankProject) {
    await waitFor(() => pianoUI('return el("pianoBank").value === "stage" && el("pianoProgress").value === 6'), "reabrir Stage sin red");
    await pianoUI('el("listenAudio").click()');
    await waitFor(() => pianoUI('return el("message").textContent === "Sonido de piano listo"'), "decodificar Stage sin red");
    check("Stage suena sin descargar tras reabrir", await pianoUI('return el("pianoMemory").textContent.includes("0,00 MB.") && !el("pianoMemory").textContent.endsWith(" 0,00 MB.")'));
    await pianoUI('el("listenAudio").click(); select("studio")');
    await waitFor(() => pianoUI('return el("pianoProgress").value === 120'), "reabrir Studio");
    await pianoUI('el("removePiano").click()');
    await waitFor(async () => !(await cacheInfo())["mipiano-bank-studio-v1"].length, "liberar Studio");
    check("Liberar Studio conserva Stage y el progreso", (await cacheInfo())["mipiano-bank-stage-v2"].length === 6 &&
      await pianoUI('return Number(el("seek").value) > 0'));
    await pianoUI('select("expressive")');
  }
  await waitFor(() => pianoUI('return el("pianoProgress").value === 120'), "preferencia y caché tras cerrar sin conexión");
  await pianoUI('el("listenAudio").click()');
  await waitFor(() => pianoUI('return el("message").textContent === "Sonido de piano listo"'), "decodificar sin conexión");
  check("Expresivo sin conexión usa memoria sin descargar de nuevo", await pianoUI(`
    return el("pianoBank").value === "expressive" && el("pianoMemory").textContent.includes("0,00 MB.") &&
      !el("pianoMemory").textContent.endsWith(" 0,00 MB.");
  `));
  check("Alternar efectos no interrumpe Escuchar", await pianoUI(`
    const label = el("playLabel").textContent;
    el("dryPiano").click();
    el("pianoRoom").click();
    el("dryPiano").click();
    return el("playLabel").textContent === label && el("listenAudio").getAttribute("aria-pressed") === "true";
  `));
  await pianoUI('el("listenAudio").click()');
  await waitFor(() => evaluate("Number(document.getElementById('seek').value) > 0"), "avanzar sin red");
  check("Sin conexión: Escuchar avanza", true);
  await evaluate("document.getElementById('play').click()");
  await startMode("practice");
  await waitFor(() => evaluate("document.getElementById('expected').textContent.includes('Mi4')"), "esperar Mi4");
  check("Sin conexión: Practicar espera la primera nota", true);
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.getElementById('helpLink').click()");
  await waitFor(() => evaluate("!document.getElementById('help').hidden && document.getElementById('state').textContent === 'En pausa'"), "abrir ayuda y pausar");
  await evaluate("document.querySelector('#ayuda-tramos > summary').click()");
  check("Sin conexión: la ayuda móvil muestra cómo repetir un pasaje", await evaluate(
    "document.getElementById('ayuda-tramos').open && document.getElementById('ayuda-tramos').innerText.includes('Repetir A–B')"));
  await evaluate("location.hash = '#ayuda-instalar'");
  await waitFor(() => evaluate("document.getElementById('ayuda-instalar').open"), "abrir instalación");
  check("Sin conexión: la instalación y los créditos siguen disponibles", await evaluate(
    "document.getElementById('ayuda-instalar').innerText.includes('Sin conexión') && !!document.querySelector('#ayuda-creditos a[href*=creativecommons]')"));
  await evaluate("document.getElementById('helpBack').click()");
  await waitFor(() => evaluate("document.getElementById('help').hidden"), "volver de la ayuda");
  check("Sin conexión: volver conserva la pausa", await evaluate("document.getElementById('playLabel').textContent === 'Reanudar'"));
  await evaluate("document.getElementById('play').click()");
  await waitFor(() => evaluate("document.getElementById('state').textContent.includes('Esper')"), "reanudar sin red");
  check("Sin conexión: la práctica espera la misma nota tras consultar la ayuda", await evaluate(
    "document.getElementById('expected').textContent.includes('Mi4') && document.getElementById('done').textContent === '0 / 15'"));

  const backups = await evaluate(`(${backupChecks})()`);
  for (const result of backups) check("Sin conexión: " + result, true);

  // El servidor sigue apagado. Guardar una omisión y completar el tramo después de recargar.
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 680, deviceScaleFactor: 1, mobile: true });
  check("Sin conexión: el metrónomo está apagado por defecto", await evaluate(
    "!document.getElementById('metronome').checked && document.getElementById('metronomeVolume').disabled"));
  await send("Runtime.evaluate", { userGesture: true, expression: `(() => {
    const el = id => document.getElementById(id);
    const start = OscillatorNode.prototype.start;
    window.clickFrequencies = [];
    OscillatorNode.prototype.start = function (...args) {
      window.clickFrequencies.push(this.frequency.value);
      return start.apply(this, args);
    };
    el("settingsBtn").click();
    el("metronome").click();
    el("metronomeVolume").value = "35";
    el("metronomeVolume").dispatchEvent(new Event("input"));
  })()` });
  check("Sin conexión: volumen propio del metrónomo con el piano apagado a 320 px", await evaluate(`(() => {
    const el = id => document.getElementById(id);
    return el("metronome").checked && !el("metronomeVolume").disabled && el("metronomeValue").textContent === "35 %" &&
      !el("audio").checked && el("volume").value === "70" && el("settings").scrollWidth <= el("settings").clientWidth;
  })()`));
  await evaluate("document.getElementById('closeSettings').click()");
  await evaluate(`(() => {
    const el = id => document.getElementById(id);
    el("demo").click();
    el("startFresh").click();
    el("practiceOptionsTitle").click();
    el("sectionChoice").click();
    el("practiceScope").value = "section";
    el("practiceScope").dispatchEvent(new Event("change"));
    el("practiceEnd").selectedIndex = 1;
    el("practiceEnd").dispatchEvent(new Event("change"));
    el("rhythmChoice").click();
    el("practiceRhythm").click();
  })()`);
  check("Sin conexión: Ritmo cabe a 320 px", await evaluate(`!document.getElementById("rhythmPanel").hidden &&
    document.getElementById("practiceOptions").scrollWidth <= document.getElementById("practiceOptions").clientWidth`));
  await evaluate("document.getElementById('practiceOptionsTitle').click(); document.getElementById('play').click()");
  await waitFor(() => evaluate("document.getElementById('errors').textContent === '1'"), "primera omisión");
  await evaluate("document.getElementById('play').click()");
  check("Sin conexión: el primer pulso de la demo emite un único acento de Web Audio", await evaluate(
    "window.clickFrequencies.filter(hz => hz === 1600).length === 1 && !document.getElementById('audio').checked"));
  const priorErrors = events.filter(e => e.method === "Runtime.exceptionThrown" || e.method === "Log.entryAdded");
  await navigate(ORIGIN + "/");
  events.push(...priorErrors);
  await evaluate("document.getElementById('demo').click(); document.getElementById('continuePractice').click()");
  await waitFor(() => evaluate("document.getElementById('playLabel').textContent === 'Reanudar'"), "continuar en Ritmo");
  check("Sin conexión: continúa en Ritmo con la primera omisión", await evaluate(
    "document.getElementById('practiceRhythm').checked && document.getElementById('errors').textContent === '1'"));
  await evaluate("document.getElementById('play').click()");
  await waitFor(() => evaluate("!document.getElementById('practiceReport').hidden"), "terminar en Ritmo");
  check("Sin conexión: el resumen cuenta dos omisiones sin duplicar la primera", await evaluate(
    "document.getElementById('rhythmTotals').textContent.includes('Omisiones 2')"));
  await evaluate("document.getElementById('libraryBtn').click(); document.getElementById('historyBtn').click()");
  await waitFor(() => evaluate("!document.getElementById('historyPanel').hidden"), "historial de Ritmo");
  check("Sin conexión: el historial conserva el intento sin pulsaciones", await evaluate(
    "document.getElementById('libraryList').textContent.includes('Sin pulsaciones') && document.getElementById('libraryList').textContent.includes('Omisiones 2')"));

  // Un nombre que coincide con el catálogo sigue siendo texto del usuario.
  const ui = expression => evaluate(`(el => { ${expression} })(id => document.getElementById(id))`);
  const changeLanguage = value => ui(`
    el("settingsBtn").click();
    el("language").value = "${value}";
    el("language").dispatchEvent(new Event("change", { bubbles: true }));
  `);
  await ui(`return new Promise(resolve => {
    el("library").addEventListener("close", () => resolve(true), { once: true });
    el("closeLibrary").click();
  })`);
  midi.tracks[0].name = "Ajustes";
  await openOriginal("Canción.mid");
  await waitFor(() => ui('return el("songInfo").textContent.includes("Canción")'), "MIDI de una nota");
  await ui('el("libraryBtn").click()');
  await waitFor(() => ui('return !el("saveSong").hidden'), "guardar MIDI para cambiar de idioma");
  await ui('el("saveSong").click()');
  await waitFor(() => ui('return el("libraryList").textContent.includes("Canción.mid")'), "copia guardada");
  await ui('el("closeLibrary").click(); el("play").click()');
  await waitFor(() => ui('return !el("practiceReport").hidden'), "terminar el MIDI en Ritmo");
  const volume = await ui('return el("metronomeVolume").value');
  await changeLanguage("en");
  check("Inglés a 320 px sin conexión, con resumen y controles accesibles", await ui(`
    return document.documentElement.lang === "en" && el("settings").ariaLabel === "Settings" &&
      el("rhythmTotals").textContent.includes("Missed 1") && el("metronomeValue").textContent === "${volume}%" &&
      el("stage").ariaLabel === "Song notes and piano keyboard";
  `));
  check("Ajustes y resumen en inglés caben a 320 px", await ui(`
    return ["settings", "practiceReport"].every(id => el(id).scrollWidth <= el(id).clientWidth) &&
      document.body.scrollWidth <= innerWidth;
  `));
  check("Se traduce el singular y se respetan los nombres del MIDI y su pista", await ui(`
    return el("songInfo").textContent.includes("Canción") && el("songInfo").textContent.includes("1 note · 1 track") &&
      el("tracks").textContent.includes("Ajustes");
  `));
  await ui('el("closeSettings").click(); el("practiceRhythm").click(); el("play").click()');
  await waitFor(() => ui('return el("expected").textContent === "C4"'), "esperar Do4 en inglés");
  await changeLanguage("es");
  check("Cambiar de idioma conserva la nota pendiente y la espera", await ui(`
    return el("expected").textContent === "Do4" && el("state").textContent === "Esperando tu nota";
  `));
  await ui('el("closeSettings").click()');
  await changeLanguage("en");
  await ui('el("closeSettings").click(); el("helpLink").click()');
  await waitFor(() => ui('return !el("help").hidden'), "abrir la ayuda en inglés");
  check("La ayuda funciona en inglés a 320 px", await ui(`
    return el("ayuda-tramos").textContent.includes("Loop a passage") &&
      el("help").scrollWidth <= el("help").clientWidth;
  `));
  const beforeReopen = events.filter(e => e.method === "Runtime.exceptionThrown" || e.method === "Log.entryAdded");
  await navigate("about:blank");
  await navigate(ORIGIN + "/");
  events.push(...beforeReopen);
  check("Al volver sin conexión se conserva el idioma", await ui(`
    return document.title === "MIDICoach · Piano practice" && el("language").value === "en" &&
      el("keys").value === "61" && el("settingsBtn").ariaLabel === "Settings";
  `));
  await ui('el("libraryBtn").click(); el("historyBtn").click()');
  await waitFor(() => ui('return !el("historyPanel").hidden'), "historial en inglés");
  check("Se conserva un solo resumen de la canción con las omisiones en inglés", await ui(`
    const rows = [...el("libraryList").children].filter(row => row.textContent.includes("Canción"));
    return rows.length === 1 && rows[0].textContent.includes("Missed 1") && rows[0].textContent.includes("No keys played");
  `));
  await ui('el("songsBtn").click()');
  await waitFor(() => ui('return el("libraryList").textContent.includes("Canción.mid")'), "copia en inglés");
  await ui('el("libraryList").querySelector("button").click()');
  await waitFor(() => ui('return !el("library").open'), "abrir la copia en inglés");
  check("El punto de continuación sigue asociado al MIDI guardado", await ui(`
    return !el("resumePrompt").hidden && el("resumeDetails").textContent.includes("Last practice") &&
      el("resumeDetails").textContent.includes("At your pace");
  `));
  await ui('el("continuePractice").click()');
  await waitFor(() => ui('return el("playLabel").textContent === "Resume"'), "reanudar en inglés");
  check("La práctica se restaura en pausa y con la pista original", await ui(`
    return el("state").textContent === "Paused" && el("tracks").textContent.includes("Ajustes");
  `));

  const sampleOffline = await evaluate("fetch('/samples/salamander/C4.mp3').then(async r => r.status + ':' + (await r.arrayBuffer()).byteLength)");
  await pianoUI('select("expressive"); el("removePiano").click()');
  await waitFor(async () => !(await cacheInfo())["mipiano-expressive-v1"]?.length, "liberar Expresivo");
  check("Liberar Expresivo conserva Ligero y el avance de práctica", (await cacheInfo())["mipiano-samples-v1"].length === 1 &&
    await pianoUI('return el("state").textContent === "Paused"'));
  check("Sin conexi\u00f3n: la muestra ya usada sigue disponible", sampleOffline === sampleOnline, sampleOffline);
  const notCached = await evaluate("fetch('/samples/salamander/A0.mp3').then(r => 'respuesta ' + r.status, e => 'error de red')");
  check("Sin conexi\u00f3n: una muestra nunca usada NO est\u00e1 (el piano usar\u00e1 el sonido b\u00e1sico)", notCached === "error de red", notCached);

  const errors = events.filter((e) => (e.method === "Runtime.exceptionThrown") || (e.method === "Log.entryAdded" && e.params.entry.level === "error" && !/Failed to load resource|ERR_CONNECTION/.test(e.params.entry.text)));
  check("Sin excepciones de JavaScript en la p\u00e1gina sin conexi\u00f3n", errors.length === 0, errors.map((e) => JSON.stringify(e.params).slice(0, 200)).join(" | "));

  ws.close();
}

try {
  await runChecks();
} catch (err) {
  check("Ejecuci\u00f3n de la verificaci\u00f3n", false, String(err?.message ?? err));
} finally {
  await server?.close();
  if (bankProject) rmSync(bankProject, { recursive: true, force: true });
  browser?.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* el navegador puede tardar en soltar el perfil */ }
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones correctas (${browserPath})`);
process.exit(failed === 0 ? 0 : 1);
