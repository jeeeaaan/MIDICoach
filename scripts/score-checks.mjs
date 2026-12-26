import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

// El perfil y el servidor pertenecen a verify-pwa. Las obras y copias entran por sus selectores reales.
export async function verifyScores({ root, origin, navigate, send, evaluate, check, ui, until, click,
  choose, openSaved, dataPanel, exportBackup, beforeReload, equivalent, stop, start, waitFor }) {
  const select = (id, value) => ui(`const input = el("${id}");
    input.value = "${value}"; input.dispatchEvent(new Event("change", { bubbles: true }))`);
  const load = (name, content) => ui(`const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob("${content}"), c => c.charCodeAt(0))], "${name}"));
    el("scoreFile").files = transfer.files;
    el("scoreFile").dispatchEvent(new Event("change"))`);
  const cold = async (route = "") => {
    await navigate("about:blank");
    await navigate(origin + "/" + route);
    await until('!!el("chooseScore") && !!navigator.serviceWorker.controller', "arrancar la PWA");
  };
  const drawn = () => until('el("scoreViewport").dataset.state === "ready" && !el("scoreCursor").hidden', "dibujar la partitura");
  const openScore = async () => {
    await click("libraryBtn");
    await until('el("libraryList").textContent.includes("Dos vueltas")', "leer biblioteca mixta");
    await ui('Array.from(el("libraryList").children).find(row => row.textContent.includes("Dos vueltas")).querySelector("button").click()');
    await until('!el("library").open && !el("scoreView").hidden', "abrir la copia MXL");
    await drawn();
  };
  await cold("#midi");
  check("MIDI abre sin solicitar ni precargar los módulos de partitura", await evaluate(`(async () => {
    const score = /\\/(engraving|import|mxl)-/;
    const app = (await caches.keys()).find(k => k.startsWith("mipiano-app-"));
    return !performance.getEntriesByType("resource").some(r => score.test(r.name)) &&
      !(await (await caches.open(app)).keys()).some(r => score.test(r.url));
  })()`));
  await dataPanel();
  check("La actualización del roadmap 4 conserva el MIDI, sesiones, digitación y punto", equivalent(beforeReload, await exportBackup()));
  await click("closeLibrary");
  await stop();
  await click("homeBtn");
  await until('!el("homeView").hidden', "inicio");
  await click("chooseScore");
  await until('!el("scoreOfflineRetry").hidden', "detectar los recursos ausentes");
  check("La descarga sin red permite reintentar", await ui('return el("scoreOffline").dataset.ready === "false"'));
  await start();
  await click("scoreOfflineRetry");
  await until('el("scoreOffline").dataset.ready === "true"', "preparar el visor");
  check("El reintento completa el visor y los dos importadores", true);
  await stop();
  await cold("#partitura");
  await until('el("scoreOffline").dataset.ready === "true"', "confirmar caché sin servidor");
  const mxl = readFileSync(join(root, "examples/piano.mxl")).toString("base64");
  await load("original.mxl", mxl);
  await drawn();
  await click("libraryBtn");
  await until('!el("saveSong").hidden', "ofrecer guardar partitura");
  await click("saveSong");
  await until('el("libraryList").children.length === 2', "guardar la partitura");
  check("La biblioteca identifica MIDI y MXL", await ui('return ["MIDI · Estudio.mid","MXL · original.mxl"].every(t => el("libraryList").textContent.includes(t))'));
  await click("closeLibrary");
  await click("practiceOptionsTitle");
  await click("fingeringChoice");
  await click("editFingering");
  await select("fingeringNote", "0:2");
  await select("fingeringFinger", "5");
  await click("tracksChoice");
  await select("practiceHands", "left");
  await click("scoreBacking");
  await click("sectionChoice");
  await select("practiceScope", "repeat");
  await select("practiceStart", "4.5");
  await select("scoreDisplay", "both");
  await select("practiceSpeed", "0.75");
  await click("practiceOptionsTitle");
  await ui(`const input = { id: "piano", name: "Prueba 61", type: "input", state: "connected" };
    Object.defineProperty(navigator, "requestMIDIAccess", { value: async () => ({ inputs: new Map([[input.id, input]]) }) });
    window.testPiano = input; el("connect").click();`);
  await until('!!window.testPiano.onmidimessage', "conectar MIDI simulado");
  await click("play");
  await until('el("state").textContent.includes("Esper")', "esperar la mano izquierda");
  await ui('for (const key of [48,47]) for (const code of [144,128]) window.testPiano.onmidimessage({data: Uint8Array.of(code,key,80)})');
  await until('el("done").textContent === "1 / 3" && el("scoreLocation").dataset.visit === "4"', "segunda visita al compás 2");
  await click("play");
  const restored = () => ui(`return el("scoreDisplay").value === "both" && el("practiceHands").value === "left" &&
    !el("scoreBacking").checked && el("practiceSpeed").value === "0.75" && el("practiceScope").value === "repeat" &&
    el("practiceStart").selectedIndex === 3 && el("practiceEnd").selectedIndex === 4 && el("done").textContent === "1 / 3" &&
    el("errors").textContent === "1" && el("playLabel").textContent === "Reanudar" &&
    el("scoreLocation").dataset.visit === "4" && el("scoreMarks").querySelector('[data-note="m1n1"]')?.textContent === "5"`);
  await cold();
  await openScore();
  check("Cerrar y reabrir sin red recupera vista, manos, tramo, pasada, errores y dedo", await restored());
  await dataPanel();
  const backup = await exportBackup();
  check("El respaldo mixto conserva el MXL original y el historial", backup.version === 2 &&
    backup.songs.find(s => s.format === "mxl")?.data === mxl && backup.sessions.some(s => s.songId.startsWith("score-")) &&
    backup.fingers.length === 2 && backup.points.length === 2);
  await navigate("about:blank");
  await send("Storage.clearDataForOrigin", { origin, storageTypes: "indexeddb,local_storage" });
  await cold();
  await dataPanel();
  await choose(backup);
  await click("applyBackup");
  await until('el("libraryStatus").textContent.includes("Respaldo combinado")', "aplicar respaldo mixto");
  const copy = await exportBackup();
  check("Restaurar en almacenamiento vacío conserva ambas obras y su progreso", equivalent(backup, copy) &&
    isDeepStrictEqual(backup.scores, copy.scores));
  await click("closeLibrary");
  await openScore();
  check("La partitura restaurada vuelve al mismo acorde", await restored());
  await click("play");
  await until('el("state").textContent.includes("Esper")', "reanudar la práctica restaurada");
  check("La reanudación espera el acorde de la mano izquierda", await ui('return el("expected").textContent.includes("Sol3") && el("expected").textContent.includes("Si3")'));
  await click("play");
  await select("mode", "listen");
  await ui('el("seek").value = "5.25"; el("seek").dispatchEvent(new Event("input"))');
  await cold();
  await openScore();
  check("Escuchar recupera su posición en pausa y la vista combinada", await ui(`return el("mode").value === "listen" &&
    el("playLabel").textContent === "Reanudar" && el("scoreDisplay").value === "both" &&
    Math.abs(Number(el("seek").value) - 5.25) < 0.02 && el("scoreLocation").dataset.visit === "3"`));
  await cold();
  await openSaved();
  check("El MIDI histórico reabre en su pantalla con su tramo y velocidad", await ui('return !el("stageView").hidden && el("scoreView").hidden && el("practiceSpeed").value === "0.75" && el("errors").textContent === "1"'));
  await cold("#partitura");
  const sample = readFileSync(join(root, "examples/piano.musicxml"), "utf8");
  const section = sample.slice(sample.indexOf('<measure number="1">'), sample.indexOf("</part>"));
  const long = Buffer.from(sample.replace("</part>", section.repeat(48) + "</part>")).toString("base64");
  for (const [width, height, mobile] of [[1280,800,false],[360,740,true],[740,360,true]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    await send("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    await send("HeapProfiler.collectGarbage");
    const base = (await send("Runtime.getHeapUsage")).usedSize;
    const t = await evaluate("performance.now()");
    await load("larga.xml", long);
    await drawn();
    const ms = Math.round(await evaluate("performance.now()") - t);
    await select("mode", "listen");
    await click("play");
    const fps = await evaluate(`new Promise(resolve => {
      const start = performance.now(); let frames = 0;
      function tick(now) {
        frames++;
        if (now - start >= 1500) resolve(Math.round(1000 * frames / (now - start)));
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })`);
    await click("play");
    await ui('el("seek").value = "366"; el("seek").dispatchEvent(new Event("input"))');
    await waitFor(() => ui('return Number(el("scoreLocation").dataset.visit) > 160 && !el("scoreCursor").hidden'), "seguir la obra larga");
    const fits = await ui(`const bounds = el("scoreViewport").getBoundingClientRect(), cursor = el("scoreCursor").getBoundingClientRect();
      return document.documentElement.scrollWidth <= ${width} && cursor.top >= bounds.top - 1 && cursor.bottom <= bounds.bottom + 1 &&
        el("stage").clientHeight >= 80 && el("scorePaper").querySelectorAll("[data-measure-index]").length === 198`);
    await send("HeapProfiler.collectGarbage");
    const memory = ((await send("Runtime.getHeapUsage")).usedSize - base) / 1048576;
    check("99 compases · " + width + "×" + height + (mobile ? " emulado" : " escritorio"), fits,
      ms + " ms · +" + memory.toFixed(1) + " MiB de heap JS · " + fps + " fps");
    if (mobile) {
      const point = await ui('el("scoreLarger").scrollIntoView({block:"center"}); const b = el("scoreLarger").getBoundingClientRect(); return {x:b.left+b.width/2,y:b.top+b.height/2}');
      await send("Input.dispatchTouchEvent", { type:"touchStart", touchPoints:[point] });
      await send("Input.dispatchTouchEvent", { type:"touchEnd", touchPoints:[] });
      await until('el("scoreScale").textContent.includes("120")', "ampliar con el control táctil");
    }
    await click("homeBtn");
    await until('!el("homeView").hidden', "liberar la obra larga");
    check("Salir libera el SVG y las etiquetas a " + width + " px", await ui('return !el("scorePaper").childElementCount && !el("scoreMarks").childElementCount'));
    await cold("#partitura");
  }
}
