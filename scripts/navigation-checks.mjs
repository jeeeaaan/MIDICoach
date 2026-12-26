// El servidor de desarrollo y el perfil temporal se cierran al terminar la prueba.
export async function runNavigationChecks(frame, _filename, log) {
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  const el = id => doc.getElementById(id);
  const visible = id => !!el(id)?.getClientRects().length;
  const check = (ok, label) => {
    if (!ok) throw new Error(label + " · " + win.location.hash + " · " + el("state").textContent);
    log.push("OK " + label);
  };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (fn, label) => {
    const end = Date.now() + 8000;
    while (!fn() && Date.now() < end) await wait(25);
    if (!fn()) throw new Error(label + " · " + win.location.hash + " · " + el("message").textContent);
  };
  const click = id => {
    if (!visible(id) || el(id).disabled) throw new Error("Control inaccesible: " + id);
    el(id).click();
  };
  const go = async (button, view) => {
    click(button);
    await until(() => visible(view), "Abrir " + view);
  };
  const select = (id, value) => {
    el(id).value = value;
    el(id).dispatchEvent(new win.Event("change", { bubbles: true }));
  };
  const file = (name, data, id = "scoreFile") => {
    const transfer = new win.DataTransfer();
    transfer.items.add(new win.File([data], name));
    el(id).files = transfer.files;
    el(id).dispatchEvent(new win.Event("change"));
  };
  const viewport = el("scoreViewport");
  const paper = el("scorePaper");
  const drawn = async () => {
    await until(() => ["ready", "error"].includes(viewport.dataset.state), "Esperar al visor");
    if (viewport.dataset.state !== "ready") throw new Error(el("scoreFeedback").textContent);
  };
  const measure = i => paper.querySelector('[data-measure-index="' + i + '"]');
  const head = id => paper.querySelector('[data-written-id~="' + id + '"]');
  const viewerLoaded = () => win.performance.getEntriesByType("resource").some(r => r.name.includes("opensheetmusicdisplay"));
  win.addEventListener("error", event => log.push("FALLO " + event.message));
  check(visible("homeView") && !visible("stageView") && !visible("scoreView") && visible("homeDemo"),
    "Inicio ofrece los dos formatos y la demo");
  for (const width of [320, 740]) {
    frame.style.width = width + "px";
    frame.style.height = width === 320 ? "680px" : "360px";
    const midi = el("chooseMidi").getBoundingClientRect();
    const score = el("chooseScore").getBoundingClientRect();
    check(doc.documentElement.scrollWidth <= width && (width === 320 ? midi.bottom <= score.top : midi.right <= score.left),
      "Las opciones caben a " + width + " px");
  }
  await go("libraryBtn", "library");
  click("closeLibrary");
  await go("chooseMidi", "welcome");
  check(doc.activeElement === el("openMidi"), "El foco llega a Abrir mi MIDI");
  check(!viewerLoaded(), "MIDI no solicita el visor");
  const input = { id: "virtual", name: "Piano de 61 teclas", state: "connected", type: "input" };
  Object.defineProperty(win.navigator, "requestMIDIAccess", {
    value: async () => ({ inputs: new Map([[input.id, input]]) }),
  });
  const send = (code, key, value) => input.onmidimessage({ data: Uint8Array.of(code, key, value) });
  click("connect");
  await until(() => input.onmidimessage, "Conectar MIDI");
  click("demo");
  click("settingsBtn");
  select("keys", "61");
  el("volume").value = "43";
  el("volume").dispatchEvent(new win.Event("input"));
  let decoded = 0;
  const proto = win.BaseAudioContext.prototype;
  const decode = proto.decodeAudioData;
  proto.decodeAudioData = async function (...args) {
    const buffer = await decode.apply(this, args);
    decoded++;
    return buffer;
  };
  click("audio");
  click("closeSettings");
  await until(() => decoded > 0, "Preparar muestras");
  const voices = [];
  const source = win.AudioBufferSourceNode.prototype;
  const start = source.start;
  source.start = function (...args) {
    if (this.buffer?.numberOfChannels === 2) voices.push(this);
    return start.apply(this, args);
  };
  click("play");
  await until(() => el("state").textContent.includes("Esperando"), "Esperar primera nota");
  send(0xb0, 64, 127);
  send(0x90, 64, 100);
  await until(() => el("done").textContent === "1 / 15" && voices.length, "Tocar la demo con pedal");
  let ended = false;
  voices.at(-1).addEventListener("ended", () => { ended = true; });
  await go("homeBtn", "homeView");
  await until(() => ended, "Silenciar la voz sostenida");
  send(0x90, 61, 90);
  doc.body.dispatchEvent(new win.KeyboardEvent("keydown", { bubbles: true, code: "Space" }));
  check(el("state").textContent === "En pausa" && el("lastKey").textContent.includes("(64)"),
    "Inicio corta la voz sostenida e ignora el piano y la barra espaciadora");

  for (let i = 0; i < 3; i++) {
    await go("chooseScore", "scoreView");
    check(doc.activeElement === el("scoreTitle") && !visible("stageView"), "Partitura recibe el foco");
    if (i === 0) {
      file("otro.mid", "x");
      await until(() => el("scoreStatus").dataset.state === "error", "Extensión incorrecta recuperable");
      file("vacio.xml", "");
      await until(() => el("scoreStatus").textContent.includes("vacío"), "Archivo vacío");
      for (const ext of ["musicxml", "xml", "mxl"]) {
        const data = await (await fetch("/examples/piano." + ext)).arrayBuffer();
        const start = performance.now();
        const old = head("m0n0");
        file("Ajustes." + ext.toUpperCase(), data);
        check(el("scoreStatus").dataset.state === "loading", "Carga local de " + ext);
        await until(() => el("scoreStatus").dataset.state !== "loading", "Importar " + ext);
        check(el("scoreStatus").dataset.state === "selected" && el("scoreName").textContent === "Dos vueltas" &&
          el("scoreDetails").textContent.includes("Compases: 3 · Con repeticiones: 5") &&
          el("scoreTempo").textContent.includes("Ataques: 13 · Duración: 8,50 s"),
          "Resumen de " + ext + " · " + el("scoreStatus").textContent);
        await drawn();
        const ids = ["m0n0", "m0n1", "m1n0", "m1n1", "m1n2", "m1n3", "m2n0", "m2n1", "m2n2", "m2n3"];
        check(new Set(ids.map(head).filter(Boolean)).size === 10 && !old?.isConnected &&
          paper.querySelectorAll("[data-measure-index]").length === 6 &&
          paper.querySelectorAll(".vf-clef").length >= 2 && paper.querySelector(".vf-stavetie") &&
          head("m1n0").getBoundingClientRect().y > head("m1n1").getBoundingClientRect().y,
          ext + " · Dos pentagramas, tres compases, acordes, silencios y ligadura en " + Math.round(performance.now() - start) + " ms");
      }
      check(viewerLoaded() && win.performance.getEntriesByType("resource").every(r =>
        r.name.startsWith(win.location.origin + "/") || r.name.startsWith("data:")), "Visor local sin recursos de terceros");
      click("scoreInfo");
      check(visible("scoreDetails") && visible("scoreTempo"), "El resumen se puede consultar junto a la obra");
      click("scoreInfo");
      click("settingsBtn");
      select("language", "en");
      click("closeSettings");
      check(el("scoreStatus").textContent === "Imported score: Ajustes.MXL" && el("scoreName").textContent === "Dos vueltas"
        && el("scoreFit").textContent === "Fit to width" && el("scoreTempo").textContent.includes("Duration: 8.50 s"),
        "Cambiar a inglés conserva el nombre sin traducirlo");
      file("error.mxl", "x");
      await until(() => el("scoreStatus").dataset.state === "error", "Detectar MXL dañado");
      check(el("scoreStatus").textContent.includes("damaged") && visible("scoreSummary") &&
        el("scoreName").textContent === "Dos vueltas", "El error conserva la obra anterior");
      file("Ajustes.MXL", await (await fetch("/examples/piano.mxl")).arrayBuffer());
      await until(() => el("scoreStatus").dataset.state === "selected", "Reintentar tras error");
      await drawn();
      const sample = await (await fetch("/examples/piano.musicxml")).text();
      const section = sample.slice(sample.indexOf('<measure number="1">'), sample.indexOf("</part>"));
      const long = sample.replace("<fifths>0", "<fifths>2").replace("</part>", section.repeat(8) + "</part>");
      frame.style.width = "320px";
      frame.style.height = "680px";
      file("larga.xml", long);
      await until(() => el("scoreStatus").textContent.includes("larga.xml"), "Abrir varios sistemas");
      await drawn();
      check(paper.querySelector(".vf-keysignature") && paper.querySelectorAll(".vf-stavetie").length > 9 &&
        viewport.scrollWidth <= viewport.clientWidth && doc.documentElement.scrollWidth <= 320,
        "La armadura y las ligaduras entre sistemas caben a 320 px");
      const target = 4;
      const relative = () => measure(target).getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      const retained = () => relative() >= 0 && relative() < viewport.clientHeight && viewport.scrollTop > 0;
      viewport.scrollTop = relative() - 16;
      await wait(80);
      const beforeZoom = head("m4n0");
      click("scoreLarger");
      check(retained() && !beforeZoom.isConnected && head("m4n0") && el("scoreScale").textContent === "120%",
        "Ampliar reconstruye las referencias y conserva el compás visible");
      for (const [w, h] of [[740, 360], [320, 680]]) {
        const previous = measure(target);
        frame.style.width = w + "px";
        frame.style.height = h + "px";
        await until(() => !previous.isConnected, "Redistribuir al girar");
        check(retained() && head("m4n0") && doc.documentElement.scrollWidth <= w,
          "El giro conserva el compás aunque cambie el salto de línea a " + w + " px");
      }
      click("scoreFit");
      check(retained() && viewport.scrollWidth <= viewport.clientWidth, "Ajustar al ancho mantiene el punto de lectura");
      click("scoreSmaller");
      check(retained() && el("scoreScale").textContent === "80%", "Reducir conserva el compás");
      file("una.xml", '<score-partwise><part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list>' +
        '<part id="P"><measure number="1"><note><pitch><step>C</step><octave>4</octave></pitch>' +
        '<duration>1</duration></note></measure></part></score-partwise>');
      await until(() => el("scoreStatus").textContent.includes("una.xml"), "Abrir un pentagrama");
      await drawn();
      check(paper.querySelectorAll("[data-measure-index]").length === 1 && head("m0n0") &&
        paper.querySelector(".vf-timesignature") && el("scoreScale").textContent === "100%",
        "Un pentagrama sin divisiones ni compás explícito usa los valores del importador");
      // Simula un fallo exclusivo del visor después de validar el XML con saxes.
      const parse = win.DOMParser.prototype.parseFromString;
      try {
        win.DOMParser.prototype.parseFromString = () => { throw new Error("Fallo de prueba"); };
        file("Ajustes.MXL", await (await fetch("/examples/piano.mxl")).arrayBuffer());
        await until(() => visible("scoreRetry"), "Ofrecer reintentar tras fallo del visor");
        check(!paper.childElementCount && visible("homeBtn") && visible("openScore") &&
          el("scoreFeedback").textContent.includes("Could not display"), "Un fallo del visor no bloquea la navegación");
      } finally {
        win.DOMParser.prototype.parseFromString = parse;
      }
      click("scoreRetry");
      await drawn();
      check(!!head("m1n1"), "Reintentar dibuja la obra sin volver a elegirla");
      await go("helpLink", "help");
      check(!paper.childElementCount, "Salir libera la representación SVG");
      await go("helpBack", "scoreView");
      await drawn();
    }
    el("scoreFile").dispatchEvent(new win.Event("cancel"));
    check(el("scoreStatus").textContent.includes("Ajustes.MXL"), "Cancelar conserva la selección");
    await go("scoreBack", "homeView");
    await go("chooseMidi", "stageView");
    check(doc.activeElement === el("play") && el("playLabel").textContent === "Resume" &&
      el("done").textContent === "1 / 15" && el("audio").checked && el("volume").value === "43" && el("keys").value === "61",
      "Volver conserva pausa, aciertos, foco, audio, volumen y teclado");
    if (i < 2) await go("homeBtn", "homeView");
  }
  click("play");
  await until(() => el("state").textContent.includes("Waiting"), "Reanudar");
  const before = voices.length;
  send(0x90, 61, 90);
  send(0x80, 61, 0);
  send(0x90, 64, 90);
  send(0x80, 64, 0);
  await until(() => el("done").textContent === "2 / 15", "Segunda nota");
  check(el("errors").textContent === "1" && voices.length === before + 1,
    "Una pulsación incorrecta suma un error y un acierto emite una sola voz");
  select("mode", "listen");
  click("play");
  await until(() => Number(el("seek").value) > 0, "Escuchar");
  await go("homeBtn", "homeView");
  const time = Number(el("seek").value);
  await wait(300);
  await go("chooseMidi", "stageView");
  await wait(100);
  check(el("state").textContent === "Paused" && Number(el("seek").value) === time, "Escuchar conserva el reloj detenido");

  select("mode", "practice");
  file("biblioteca.mid", await (await fetch(location.pathname + "/range")).arrayBuffer(), "file");
  await until(() => el("songInfo").textContent.includes("biblioteca"), "Abrir MIDI local");
  await go("libraryBtn", "library");
  await until(() => visible("saveSong"), "Ofrecer guardar la copia");
  click("saveSong");
  await until(() => el("libraryList").children.length, "Guardar MIDI");
  click("closeLibrary");
  await go("homeBtn", "homeView");
  await go("homeDemo", "stageView");
  check(!el("songInfo").textContent.includes("biblioteca"), "El acceso directo a la demo abre MIDI");
  await go("homeBtn", "homeView");
  await go("libraryBtn", "library");
  await until(() => el("libraryList").querySelector("button"), "Localizar la copia");
  el("libraryList").querySelector("button").click();
  await until(() => visible("stageView") && !el("library").open, "Volver a MIDI desde Biblioteca");
  check(el("songInfo").textContent.includes("biblioteca") && doc.activeElement === el("play"),
    "Abrir desde la biblioteca en Inicio activa el MIDI guardado y enfoca la reproducción");
}
