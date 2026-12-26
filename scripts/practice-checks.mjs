// Se ejecuta en el navegador contra la aplicación compilada, dentro de un perfil temporal.
export async function runPracticeChecks(frame, filename, log) {
  const win = () => frame.contentWindow;
  win().addEventListener("error", event => log.push("FALLO en la página: " + event.message));
  const el = id => frame.contentDocument.getElementById(id);
  const check = (ok, message) => {
    if (!ok) throw new Error(message);
    log.push("OK " + message);
  };
  const until = async (predicate, message) => {
    const end = Date.now() + 8000;
    while (!predicate()) {
      if (Date.now() >= end) {
        const state = ["state", "expected", "done", "errors", "lastKey", "message"].map(id => el(id)?.textContent);
        throw new Error([message, frame.contentDocument.visibilityState, ...state].join(" · "));
      }
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  };
  const click = id => {
    const control = el(id);
    if (!control?.getClientRects().length || control.disabled) throw new Error("Control inaccesible: " + id);
    control.click();
  };
  const select = (id, value) => {
    const input = el(id);
    input.value = value;
    if (input.value !== value) throw new Error("Opción ausente: " + id + " / " + value);
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const editor = () => {
    if (el("practiceOptions").hidden) click("practiceOptionsTitle");
    click("fingeringChoice");
    click("editFingering");
    el("generationOptions").querySelector("summary").click();
  };

  check(el("welcome").getClientRects().length && !el("panelView").getClientRects().length,
    "La bienvenida muestra el piano antes de cargar una canción");
  click("settingsBtn");
  check(!el("metronome").checked && el("metronomeVolume").disabled, "El metrónomo empieza apagado");
  click("metronome");
  check(!el("metronomeVolume").disabled && el("volume").disabled && !el("audio").checked,
    "El metrónomo se activa sin MIDI y sin activar el audio de la canción");
  click("metronome");
  check(!el("midiField").hidden && el("toleranceField").hidden && !el("audioHint").hidden,
    "Ajustes muestra la entrada MIDI y explica cómo activar el audio");
  click("closeSettings");
  check(el("settings").hidden && frame.contentDocument.activeElement === el("settingsBtn"),
    "Cerrar Ajustes devuelve el foco al botón");
  const originalStyle = frame.style.cssText;
  check(el("language").value === "es" && frame.contentDocument.documentElement.lang === "es",
    "El idioma inicial es español");
  for (const [width, height] of [[360, 740], [740, 360]]) {
    frame.style.width = width + "px";
    frame.style.height = height + "px";
    const stage = el("stage").getBoundingClientRect();
    const actions = el("songActions").getBoundingClientRect();
    check(actions.bottom <= stage.bottom - 84 && actions.left >= 0 && actions.right <= width,
      "La bienvenida deja libre el teclado a " + width + " × " + height);
  }
  frame.style.cssText = originalStyle;
  click("demo");
  check(el("welcome").hidden && el("panelView").getClientRects().length,
    "Cargar la demo muestra los controles de práctica");
  for (const width of [320, 360, 408, 570, 571, 670, 740, 1061]) {
    frame.style.width = width + "px";
    frame.style.height = width === 670 || width === 740 ? "360px" : "740px";
    for (const mode of ["listen", "practice"]) {
      select("mode", mode);
      const panel = el("panelView");
      const controls = el("practiceOptionsTitle").getBoundingClientRect();
      const lastControl = el(mode === "listen" ? "listenAudio" : "practiceSpeed").getBoundingClientRect();
      check(panel.scrollWidth <= panel.clientWidth &&
        (lastControl.right <= controls.left || lastControl.bottom <= controls.top),
        "La barra cabe a " + width + " px en " + el("mode").selectedOptions[0].text);
    }
  }
  frame.style.cssText = originalStyle;
  select("language", "en");
  for (const [width, height] of [[320, 740], [740, 360]]) {
    frame.style.width = width + "px";
    frame.style.height = height + "px";
    for (const mode of ["listen", "practice"]) {
      select("mode", mode);
      const panel = el("panelView");
      const options = el("practiceOptionsTitle").getBoundingClientRect();
      const control = el(mode === "listen" ? "listenAudio" : "practiceSpeed").getBoundingClientRect();
      check(panel.scrollWidth <= panel.clientWidth && (control.right <= options.left || control.bottom <= options.top),
        "La barra en inglés cabe a " + width + " px en " + el("mode").selectedOptions[0].text);
    }
  }
  frame.style.cssText = originalStyle;
  select("language", "es");
  select("mode", "listen");
  click("practiceOptionsTitle");
  check(el("optionPicker").hidden && !el("tracks").hidden && el("practiceSection").hidden &&
    el("fingeringPanel").hidden, "Escuchar solo muestra las pistas");
  click("practiceOptionsTitle");
  click("play");
  await until(() => Number(el("seek").value) > 0, "Avanzar en Escuchar");
  click("play");
  await until(() => el("state").textContent === "En pausa", "Pausar en Escuchar");
  check(!el("seek").hidden && el("errorStat").hidden && el("expectedStat").hidden,
    "Escuchar avanza sin entrada MIDI y permite pausar");
  el("seek").value = "3";
  el("seek").dispatchEvent(new Event("input", { bubbles: true }));
  await until(() => el("listenTime").textContent.startsWith("0:03 / "), "Actualizar el tiempo al buscar");
  check(!el("listenTime").hidden && el("pct").hidden, "Escuchar muestra tiempo transcurrido y duración");
  // Sin gesto de usuario, la vista también debe funcionar dentro del navegador.
  click("enterFullscreen");
  for (const [width, height] of [[320, 680], [360, 740], [740, 360], [844, 390], [1100, 780]]) {
    frame.style.width = width + "px";
    frame.style.height = height + "px";
    const stage = el("stage").getBoundingClientRect();
    const panel = el("panelView");
    const exit = el("exitFullscreen").getBoundingClientRect();
    check(stage.width === width && stage.height === height && !el("songView").getClientRects().length &&
      panel.scrollWidth <= panel.clientWidth && exit.left >= el("listenAudio").getBoundingClientRect().right &&
      exit.right <= width && panel.getBoundingClientRect().bottom < height - 84,
      "Pantalla completa deja libre el teclado a " + width + " × " + height);
  }
  click("exitFullscreen");
  check(el("enterFullscreen").getClientRects().length && Number(el("seek").value) === 3 &&
    el("state").textContent === "En pausa", "Salir conserva la pausa y el tiempo de Escuchar");
  frame.style.cssText = originalStyle;
  select("mode", "practice");
  click("practiceOptionsTitle");
  click("sectionChoice");
  select("practiceScope", "repeat");
  click("tracksChoice");
  check(!el("tracks").hidden && el("practiceSection").hidden && !el("clearSection").hidden,
    "Cambiar de panel conserva el tramo activo");
  click("clearSection");
  check(el("practiceScope").value === "song" && el("clearSection").hidden,
    "Quitar el tramo desde la canción recupera la práctica completa");
  click("fingeringChoice");
  click("editFingering");
  check(!el("fingeringEditor").hidden && !el("generationOptions").open,
    "La edición manual empieza con las sugerencias plegadas");
  click("tracksChoice");
  check(el("fingeringEditor").hidden, "Cambiar a Pistas cierra la edición");
  click("practiceOptionsTitle");
  const input = { id: "virtual-piano", name: "Piano de prueba", type: "input", state: "connected" };
  Object.defineProperty(win().navigator, "requestMIDIAccess", {
    value: async () => ({ inputs: new Map([[input.id, input]]) }),
  });
  click("connect");
  await until(() => typeof input.onmidimessage === "function", "Conexión MIDI simulada");
  const playNote = midi => {
    input.onmidimessage({ data: Uint8Array.of(0x90, midi, 80) });
    input.onmidimessage({ data: Uint8Array.of(0x80, midi, 0) });
  };
  // Controlar el reloj de la práctica evita que la carga del navegador altere la puntuación.
  let tick = win().performance.now();
  Object.defineProperty(win().performance, "now", { configurable: true, value: () => tick });
  click("practiceOptionsTitle");
  click("tracksChoice");
  el("tracks").querySelectorAll("input")[1].click();
  click("sectionChoice");
  select("practiceScope", "section");
  select("practiceEnd", el("practiceEnd").options[4].value);
  click("practiceOptionsTitle");
  // Dos acordes de la misma ventana de cuatro segundos. El segundo solo falla en un intento.
  for (let attempt = 1; attempt <= 2; attempt++) {
    click(attempt === 1 ? "play" : "playAgain");
    playNote(61);
    [48, 52, 55, 64].forEach(playNote);
    for (const midi of [64, 65, 67]) {
      tick += 600;
      playNote(midi);
    }
    tick += 600;
    if (attempt === 2) [61, 61, 61].forEach(playNote);
    [43, 50, 55, 67].forEach(playNote);
    await until(() => !el("practiceReport").hidden, "Cerrar intento " + attempt);
    if (attempt === 1) check(el("recurringPassage").hidden, "Un solo intento no se presenta como dificultad recurrente");
  }
  await until(() => !el("recurringPassage").hidden, "Detectar el fallo repetido en el primer acorde");
  check(el("recurringPassage").textContent.includes("2 sesiones") && el("recurringPassage").textContent.includes("MIDI") &&
    el("recurringPassage").textContent.includes("Sin cambio por vuelta") &&
    el("practiceReportPrompt").textContent.includes("0:00,6"), "El resumen explica por qué repasar el primer acorde y no el fallo aislado");
  click("reviewPassage");
  check(el("practiceScope").value === "repeat" && el("practiceStart").selectedIndex === 0 &&
    el("practiceEnd").selectedIndex === 1 && !el("practiceSpeed").disabled && !el("practiceStart").disabled,
    "El repaso recurrente deja ajustar límites y velocidad antes de empezar");
  click("practiceOptionsTitle");
  click("play");
  [48, 52, 55, 64].forEach(playNote);
  tick += 600;
  playNote(64);
  click("play");
  await until(() => !el("passageImprovement").hidden, "Comparar un repaso limpio con el acorde anterior");
  check(el("passageImprovement").textContent.includes("de 1 a 0") && el("recurringPassage").hidden,
    "Al pausar el repaso limpio se confirma la mejora sin sugerir de nuevo el acorde");
  select("language", "en");
  check(el("passageImprovement").textContent.includes("from 1 to 0") && el("playLabel").textContent === "Resume",
    "La mejora se traduce sin perder la pausa ni volver a practicar");
  select("language", "es");
  click("restart");
  click("practiceOptionsTitle");
  click("sectionChoice");
  select("practiceScope", "section");
  select("practiceEnd", el("practiceEnd").options[5].value);
  select("practiceStart", el("practiceStart").options[3].value);
  click("rhythmChoice");
  check(!el("practiceRhythm").checked, "La práctica predeterminada espera cada acorde");
  click("practiceRhythm");
  check(el("inputMode").querySelector('[value="mic"]').disabled && !el("rhythmWindow").hidden,
    "Ritmo explica la tolerancia y excluye la entrada de micrófono");
  click("practiceOptionsTitle");
  click("play");
  tick += 860;
  playNote(67);
  tick += 1140;
  await until(() => el("expected").textContent === "Fa4", "El reloj supera el acorde sin tocarlo");
  tick += 200;
  playNote(65);
  await until(() => !el("practiceReport").hidden, "Terminar el tramo en Ritmo");
  check(el("rhythmTotals").textContent === "A tiempo 1 · Anticipaciones 1 · Retrasos 0 · Omisiones 1" &&
    el("practiceReportTitle").textContent.includes("Ritmo"), "Una anticipación, un acorde omitido y un acierto MIDI se registran una sola vez");

  click("practiceOptionsTitle");
  click("tracksChoice");
  el("tracks").querySelectorAll("input")[1].click();
  click("sectionChoice");
  select("practiceStart", el("practiceStart").options[0].value);
  select("practiceEnd", el("practiceEnd").options[0].value);
  click("practiceOptionsTitle");
  click("play");
  tick += 1130;
  const canvas = el("stage");
  const rect = canvas.getBoundingClientRect();
  // En la melodía de la demo, Mi4 es la duodécima de 22 teclas blancas.
  canvas.setPointerCapture = () => {};
  for (const type of ["pointerdown", "pointerup"]) {
    const pointer = new (win().PointerEvent)(type, { pointerId: 3, pointerType: "touch",
      clientX: rect.left + rect.width * 11.5 / 22, clientY: rect.bottom - 8 });
    Object.defineProperty(pointer, "timeStamp", { value: tick });
    canvas.dispatchEvent(pointer);
  }
  delete canvas.setPointerCapture;
  await until(() => !el("practiceReport").hidden, "Terminar con Mi4 en pantalla");
  await until(() => el("errors").textContent === "1", "Actualizar el contador de retrasos");
  check(el("rhythmTotals").textContent === "A tiempo 0 · Anticipaciones 0 · Retrasos 1 · Omisiones 0",
    "La tecla de pantalla pulsada 130 ms tarde registra un retraso");
  click("libraryBtn");
  click("historyBtn");
  await until(() => !el("historyPanel").hidden, "Leer los dos intentos de ritmo");
  const failures = Array.from(el("libraryList").querySelectorAll("details")).find(d =>
    d.closest("li").textContent.includes("Teclas equivocadas 4"));
  failures.querySelector("summary").click();
  await until(() => failures.querySelectorAll("small").length === 2, "Ver ambos grupos con fallos");
  check(failures.textContent.includes("2,4 s · Teclas equivocadas 3"), "El historial muestra los fallos por instante de la canción");
  check(el("libraryList").textContent.includes("Teclado en pantalla") &&
    el("libraryList").textContent.includes("Omisiones 1") && el("libraryList").textContent.includes("MIDI"),
    "El historial distingue el ritmo con MIDI y pantalla");
  click("closeLibrary");
  delete win().performance.now;
  click("practiceOptionsTitle");
  click("rhythmChoice");
  click("practiceRhythm");
  click("clearSection");
  click("practiceOptionsTitle");
  click("play");
  await until(() => el("expected").textContent.includes("Mi4"), "Esperar Mi4");
  check(!el("expectedStat").hidden && !el("errorStat").hidden && !el("pct").hidden,
    "Practicar muestra la nota pendiente, errores y porcentaje");
  check(el("state").textContent === "Esperando tu nota", "Al salir de Ritmo se vuelve a esperar Mi4");
  playNote(62);
  await until(() => el("errors").textContent === "1", "Registrar tecla equivocada");
  check(el("done").textContent === "0 / 15", "Una tecla equivocada registra el error y mantiene la práctica en espera");
  // click() sintético conserva el foco de teclado de Quitar tramo en el botón Reproducir.
  el("enterFullscreen").focus();
  click("enterFullscreen");
  const panelStyle = () => win().getComputedStyle(el("panelView"));
  await until(() => panelStyle().opacity === "0" && panelStyle().pointerEvents === "none",
    "Ocultar controles mientras se espera una nota");
  const tap = new (win().PointerEvent)("pointerdown", { clientX: 50, clientY: 50, pointerType: "touch" });
  el("stage").dispatchEvent(tap);
  await until(() => panelStyle().opacity === "1", "Mostrar los controles al tocar la zona de notas");
  check(el("errors").textContent === "1" && el("expected").textContent.includes("Mi4"),
    "Recuperar los controles no toca una tecla");
  playNote(64);
  await until(() => el("done").textContent === "1 / 15", "Avanzar al tocar Mi4");
  win().dispatchEvent(new (win().KeyboardEvent)("keydown", { key: "Escape" }));
  check(el("songView").getClientRects().length && el("done").textContent === "1 / 15" &&
    el("errors").textContent === "1" && el("playLabel").textContent === "Pausar",
    "MIDI avanza en pantalla completa y Esc conserva la práctica y los errores");

  frame.style.width = "320px";
  frame.style.height = "680px";
  click("helpLink");
  const help = el("help");
  await until(() => !help.hidden && el("state").textContent === "En pausa", "Abrir la ayuda en plena práctica");
  const tasks = [...help.querySelectorAll(".help-start > details")];
  check(tasks.map(task => task.id).join() === "ayuda-prueba,ayuda-inicio,ayuda-tramos" &&
    tasks.every(task => task.getBoundingClientRect().bottom <= 680),
    "A 320 px las tres tareas principales están a la vista");
  const toggleTopic = id => el(id).querySelector("summary").click();
  toggleTopic("ayuda-tramos");
  check(el("ayuda-tramos").open && el("ayuda-tramos").textContent.includes("Repetir A–B"),
    "La guía permite consultar cómo repetir sin alterar el tramo");
  toggleTopic("ayuda-controles");
  el("ayuda-controles").querySelector('a[href="#ayuda-digitacion"]').click();
  const fingers = el("ayuda-digitacion");
  await until(() => fingers.open, "Seguir el enlace a la digitación");
  check(fingers.querySelectorAll(".help-fingers li").length === 5 &&
    fingers.querySelectorAll(".help-more:not([open])").length === 2 &&
    fingers.getBoundingClientRect().top >= el("helpBack").getBoundingClientRect().bottom,
    "La digitación abre con los cinco dedos y las opciones avanzadas plegadas");
  for (const [width, height] of [[320, 680], [740, 360]]) {
    frame.style.width = width + "px";
    frame.style.height = height + "px";
    help.scrollTop = help.scrollHeight;
    const back = el("helpBack").getBoundingClientRect();
    check(help.scrollWidth <= help.clientWidth && back.top >= 0 && back.bottom <= height && back.right <= width,
      "Volver a la práctica sigue visible al final de la ayuda a " + width + " × " + height);
  }
  playNote(64);
  click("helpBack");
  await until(() => help.hidden, "Salir de la guía");
  check(el("done").textContent === "1 / 15" && el("errors").textContent === "1" &&
    el("playLabel").textContent === "Reanudar" && frame.contentDocument.activeElement === el("play"),
    "Volver de la ayuda conserva la pausa y los aciertos y enfoca Reanudar");
  click("play");
  await until(() => el("expected").textContent.includes("Mi4") && el("state").textContent.includes("Esper"),
    "Reanudar en el segundo Mi4 tras consultar la ayuda");
  playNote(64);
  await until(() => el("done").textContent === "2 / 15", "Completar el segundo Mi4 después de la ayuda");
  check(el("errors").textContent === "1", "La canción sigue desde la nota pendiente al cerrar la guía");
  frame.style.cssText = originalStyle;
  click("restart");
  // Pasaje de la demo que comienza en la tercera nota. El repaso debe conservar el límite A.
  click("practiceOptionsTitle");
  click("sectionChoice");
  select("practiceScope", "section");
  select("practiceStart", el("practiceStart").options[2].value);
  select("practiceEnd", el("practiceEnd").options[4].value);
  click("practiceOptionsTitle");
  click("enterFullscreen");
  click("play");
  await until(() => el("expected").textContent === "Fa4", "Esperar el inicio del tramo");
  playNote(61);
  playNote(65);
  for (const done of [1, 2]) {
    await until(() => el("done").textContent === done + " / 3" && el("state").textContent.includes("Esper"),
      "Esperar Sol4 en el tramo");
    playNote(67);
  }
  await until(() => el("playLabel").textContent === "Terminó", "Terminar el tramo en pantalla completa");
  check(!el("practiceReport").hidden && !el("practiceReportDetails").open &&
    el("practiceReportTitle").textContent.includes("3 notas") && el("practiceReportPrompt").textContent.includes("0:01,2"),
    "El resumen destaca el pasaje y deja el detalle plegado");
  for (const [width, height] of [[320, 680], [740, 360]]) {
    frame.style.width = width + "px";
    frame.style.height = height + "px";
    const panel = el("panelView");
    const action = el("reviewPassage").getBoundingClientRect();
    check(panel.scrollWidth <= panel.clientWidth && action.width > 0 && action.right <= width &&
      action.bottom <= height - 84, "El repaso cabe en pantalla completa a " + width + " × " + height);
  }
  frame.style.cssText = originalStyle;
  click("reviewPassage");
  await until(() => el("state").textContent === "Listo", "Preparar un tramo sin iniciarlo");
  check(!el("practiceSection").hidden && !el("practiceOptions").hidden && el("practiceScope").value === "repeat" &&
    el("practiceStart").selectedIndex === 2 && el("practiceEnd").selectedIndex === 3 &&
    el("done").textContent === "0 / 2", "Un toque prepara A–B dentro del tramo original sin iniciar la reproducción");
  select("practiceEnd", el("practiceEnd").options[4].value);
  await until(() => el("done").textContent === "0 / 3", "Ampliar el tramo sugerido");
  click("clearSection");
  click("practiceOptionsTitle");
  await until(() => el("done").textContent === "0 / 15", "Volver a la canción completa tras el repaso");
  // Archivo local reproducible para el teclado Do2–Do7.
  select("keys", "61");
  select("practiceSpeed", "0.75");
  const fileData = new (win().DataTransfer)();
  const rangeBytes = await (await fetch(location.pathname + "/range")).arrayBuffer();
  fileData.items.add(new (win().File)([rangeBytes], "rango.mid", { type: "audio/midi" }));
  el("file").files = fileData.files;
  el("file").dispatchEvent(new Event("change", { bubbles: true }));
  await until(() => el("songInfo").textContent.includes("rango"), "Abrir MIDI de rango");
  click("libraryBtn");
  await until(() => !el("saveSong").hidden, "Ofrecer guardar el MIDI");
  click("saveSong");
  await until(() => el("libraryList").children.length === 1, "Guardar la canción localmente");
  check(el("saveSong").hidden, "La biblioteca evita duplicar el mismo MIDI");
  click("closeLibrary");
  click("practiceOptionsTitle");
  let tracks = el("tracks").querySelectorAll("input");
  tracks[1].click();
  tracks[0].click();
  // Los selectores A y B deben ofrecer exactamente los grupos que se pueden tocar.
  const ranges = [
    [25, "Do3,Do4", 3], [37, "Do3,Do4", 3], [49, "Do2,Do3", 2],
    [61, "Do2,Do7", 2], [76, "Do2,Do7", 2], [88, "Do1,Do2,Do7,Do8", 1],
  ];
  const groups = () => Array.from(el("practiceStart").options, o => o.text.split(" · ").at(-1)).join();
  click("sectionChoice");
  select("practiceScope", "section");
  for (const [keys, notes] of ranges) {
    select("keys", String(keys));
    const notice = keys === 88 ? el("adapt").hidden :
      !el("adapt").hidden && el("adapt").textContent.includes("2 de 4 notas");
    check(groups() === notes && notice && el("practiceStart").selectedIndex === 0 &&
      el("practiceEnd").selectedIndex === el("practiceEnd").options.length - 1,
      keys + " teclas incluye todos los extremos tocables " + notes);
  }
  click("tracksChoice");
  tracks[0].click();
  tracks[1].click();
  click("sectionChoice");
  for (const [keys, , octave] of ranges) {
    select("keys", String(keys));
    const first = "Do" + octave + " + Mi" + octave + " + Sol" + octave;
    const second = "Sol" + octave + " + Si" + octave + " + Re" + (octave + 1);
    check(groups() === first + "," + second && el("adapt").hidden === (keys === 88) &&
      el("practiceStart").selectedIndex === 0 && el("practiceEnd").selectedIndex === 1,
      keys + " teclas conserva los dos acordes completos desde Do" + octave);
  }
  select("practiceStart", el("practiceStart").options[1].value);
  select("keys", "61");
  check(el("practiceStart").selectedIndex === 1 && el("practiceEnd").selectedIndex === 1,
    "Cambiar de teclado respeta el tramo elegido a mano");
  select("practiceStart", el("practiceStart").options[0].value);
  check(el("adapt").textContent.includes("una octava") && el("practiceSpeed").value === "0.75",
    "61 teclas adapta la pista grave una octava al 75 %");
  select("practiceScope", "repeat");
  click("practiceOptionsTitle");
  click("play");
  for (let lap = 1; lap <= 3; lap++) {
    await until(() => el("expected").textContent.includes("Do2") && el("state").textContent.includes("Esper"),
      "Esperar el acorde A en vuelta " + lap);
    if (lap === 1) playNote(61);
    [36, 40, 43].forEach(playNote);
    await until(() => el("expected").textContent.includes("Si2") && el("state").textContent.includes("Esper"),
      "Esperar el acorde B en vuelta " + lap);
    [43, 47, 50].forEach(playNote);
    check(el("practiceReport").hidden && el("laps").textContent === String(lap),
      "La vuelta " + lap + " se cuenta sin abrir el resumen");
  }
  click("play");
  check(!el("practiceReport").hidden && el("practiceReportTitle").textContent.includes("18 notas") &&
    el("practiceReportTotals").textContent.includes("Teclas equivocadas: 1"),
    "Pausar muestra el total de las tres vueltas y conserva el único error");
  click("play");
  check(el("practiceReport").hidden, "Reanudar oculta el resumen");
  await until(() => el("expected").textContent.includes("Do2") && el("state").textContent.includes("Esper"),
    "Volver a A tras reanudar");
  [36, 40, 43].forEach(playNote);
  click("play");
  check(el("practiceReportTitle").textContent.includes("21 notas"), "La pausa incluye el acorde de la vuelta parcial");
  click("play");
  await until(() => el("expected").textContent.includes("Si2") && el("state").textContent.includes("Esper"),
    "Esperar el acorde pendiente antes de recargar");
  playNote(43);
  await new Promise(resolve => {
    frame.addEventListener("load", resolve, { once: true });
    win().location.reload();
  });
  select("keys", "61");
  click("libraryBtn");
  await until(() => el("libraryList").querySelector("button"), "Localizar el MIDI tras recargar");
  el("libraryList").querySelector("button").click();
  await until(() => !el("library").open && !el("resumePrompt").hidden, "Ofrecer continuar");
  click("continuePractice");
  await until(() => el("state").textContent === "En pausa", "Restaurar en pausa");
  tracks = el("tracks").querySelectorAll("input");
  check(el("done").textContent === "3 / 6" && el("laps").textContent === "3" &&
    el("practiceSpeed").value === "0.75" && el("practiceScope").value === "repeat" &&
    tracks[0].checked && !tracks[1].checked, "Continuar conserva el tramo, las pistas, la velocidad y las vueltas");
  const previousHandler = input.onmidimessage;
  Object.defineProperty(win().navigator, "requestMIDIAccess", {
    value: async () => ({ inputs: new Map([[input.id, input]]) }),
  });
  click("connect");
  await until(() => input.onmidimessage !== previousHandler && typeof input.onmidimessage === "function", "Reconectar MIDI");
  click("play");
  await until(() => el("expected").textContent === "Sol2 · Si2 · Re3", "Recuperar acorde completo");
  click("play");
  check(el("practiceReportTitle").textContent.includes("21 notas") &&
    el("practiceReportTotals").textContent.includes("Acordes fuera de tiempo: 0"),
    "El acorde interrumpido no suma errores ni notas al reanudar");
  click("reviewPassage");
  check(el("keys").value === "61" && el("practiceSpeed").value === "0.75" && tracks[0].checked &&
    !tracks[1].checked && el("practiceStart").selectedIndex === 0 && el("practiceEnd").selectedIndex === 1,
    "El repaso conserva rango, velocidad, pistas y acordes completos");
  select("practiceScope", "song");
  click("practiceOptionsTitle");
  click("play");
  await until(() => el("expected").textContent.includes("Do2"), "Esperar Do2 en la canción completa");
  [36, 40, 43].forEach(playNote);
  await until(() => el("expected").textContent.includes("Si2") && el("state").textContent.includes("Esper"),
    "Esperar el último acorde de la canción");
  [43, 47, 50].forEach(playNote);
  await until(() => el("playLabel").textContent === "Terminó", "Terminar sin fallos");
  check(el("reviewPassage").hidden && el("practiceReportDetails").hidden &&
    el("practiceReportPrompt").textContent.includes("Sin errores"), "Sin errores se ofrece otra vuelta sin inventar un pasaje");
  click("playAgain");
  await until(() => el("expected").textContent.includes("Do2") && el("practiceReport").hidden,
    "Volver a tocar empieza desde el primer acorde");
  [36, 40, 43].forEach(playNote);
  await until(() => el("expected").textContent.includes("Si2") && el("state").textContent.includes("Esper"),
    "Esperar el acorde final para probar la ventana de tiempo");
  playNote(43);
  await until(() => !el("expected").textContent.includes("Sol2"), "Registrar la primera tecla del acorde");
  await until(() => el("expected").textContent.includes("Sol2"), "Expirar la ventana del acorde incompleto");
  [43, 47, 50].forEach(playNote);
  await until(() => el("playLabel").textContent === "Terminó", "Terminar tras repetir el acorde");
  check(el("practiceReportTotals").textContent.includes("Acordes fuera de tiempo: 1") &&
    el("errors").textContent === "0" && !el("reviewPassage").hidden,
    "El resumen distingue un acorde fuera de tiempo de una tecla equivocada");
  click("reviewPassage");
  await until(() => el("done").textContent === "0 / 6", "Preparar el repaso de la canción desde el resumen");
  check(el("practiceScope").value === "repeat" && el("practiceEnd").selectedIndex === 1 &&
    el("practiceStart").selectedIndex === 0, "El repaso del último acorde incluye el anterior completo");
  click("practiceOptionsTitle");
  for (const rate of ["0.75", "1"]) {
    click("restart");
    select("practiceSpeed", rate);
    click("play");
    await until(() => el("expected").textContent.includes("Do2") && el("state").textContent.includes("Esper"),
      "Iniciar un nuevo intento al " + rate);
    [36, 40, 43].forEach(playNote);
    await until(() => el("expected").textContent.includes("Si2") && el("state").textContent.includes("Esper"),
      "Completar la vuelta al " + rate);
    [43, 47, 50].forEach(playNote);
    await until(() => el("expected").textContent.includes("Do2") && el("state").textContent.includes("Esper"),
      "Empezar la vuelta parcial");
    playNote(61);
    click("play");
  }
  click("practiceOptionsTitle");
  click("sectionChoice");
  click("clearSection");
  click("practiceOptionsTitle");
  select("practiceSpeed", "1");
  select("keys", "88");
  click("demo");
  // La muestra entra por MediaStream y atraviesa el mismo analizador que el micrófono físico.
  const ctx = new (win().AudioContext)();
  const destination = ctx.createMediaStreamDestination();
  const devices = win().navigator.mediaDevices;
  const original = Object.getOwnPropertyDescriptor(devices, "getUserMedia");
  const originalList = Object.getOwnPropertyDescriptor(devices, "enumerateDevices");
  let available = ["Piano", "Escritorio"];
  let currentTrack;
  Object.defineProperty(devices, "enumerateDevices", { configurable: true, value: async () =>
    available.map(deviceId => ({ kind: "audioinput", deviceId, label: deviceId })) });
  Object.defineProperty(devices, "getUserMedia", { configurable: true, value: async ({ audio }) => {
    const deviceId = audio.deviceId?.exact ?? "Piano";
    if (!available.includes(deviceId)) throw new DOMException("Dispositivo ausente", "NotFoundError");
    const stream = destination.stream.clone();
    currentTrack = stream.getAudioTracks()[0];
    currentTrack.getSettings = () => ({ deviceId });
    return stream;
  } });
  try {
    const sample = await fetch("/samples/salamander/Ds4.mp3");
    const source = ctx.createBufferSource();
    source.buffer = await ctx.decodeAudioData(await sample.arrayBuffer());
    source.playbackRate.value = 2 ** (1 / 12); // Mi bemol a Mi natural, primera nota de la demo.
    source.connect(destination);
    await ctx.resume();
    select("inputMode", "mic");
    check(el("midiField").hidden && !el("toleranceField").hidden,
      "El micrófono muestra la tolerancia en lugar del dispositivo MIDI");
    await until(() => el("micStatus").textContent.includes("escuchando"), "Activar micrófono virtual");
    check(el("audio").disabled, "El acompañamiento se desactiva al practicar con micrófono");
    check(el("micState").textContent === "Escuchando" && el("micSettings").hidden &&
      !el("micLevel").getClientRects().length && el("micSequential").getClientRects().length,
      "El micrófono empieza compacto con Nota por nota a mano");
    const measureMic = (width, height) => {
      frame.style.width = width + "px";
      frame.style.height = height + "px";
      const bar = el("micBar");
      const stop = el("micStop").getBoundingClientRect();
      const stage = el("stage").getBoundingClientRect();
      if (!stop.width || stop.right > width || bar.scrollWidth > bar.clientWidth) {
        throw new Error("Barra de micrófono fuera de pantalla a " + width + " × " + height);
      }
      // Al pasar a escritorio desaparece el desplazamiento vertical de la vista móvil.
      // Compara la posición en el documento, independientemente de ese desplazamiento.
      return [stage.top + win().scrollY, stage.height, bar.offsetHeight].join("/");
    };
    const hum = ctx.createOscillator();
    const humGain = ctx.createGain();
    hum.frequency.value = 60;
    humGain.gain.value = 0.0012;
    hum.connect(humGain);
    humGain.connect(destination);
    hum.start();
    click("micOptions");
    check(["micDevice", "micLevel", "micCalibrate", "micExercise"].every(id => el(id).getClientRects().length),
      "Configurar reúne la entrada, el nivel, la calibración y el ejercicio");
    click("micCalibrate");
    check(el("micOptions").disabled && !el("micCalibrate").disabled,
      "Durante la medición permanecen visibles las instrucciones y la opción de cancelar");
    await until(() => el("micStatus").textContent.includes("Toca una nota suave"), "Medir ruido ambiente");
    await until(() => el("micStatus").textContent.includes("no se distinguió"), "Rechazar una medición sin nota");
    click("micCalibrate");
    click("micCalibrate");
    check(el("micStatus").textContent.includes("cancelada"), "La calibración se puede cancelar");
    click("micCalibrate");
    await until(() => el("micStatus").textContent.includes("Toca una nota suave"), "Repetir la medición");
    const gain = ctx.createGain();
    gain.gain.value = 0.006; // RMS por debajo del umbral inicial de 0.01.
    gain.connect(destination);
    const playSoft = frequency => {
      const tone = ctx.createOscillator();
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start();
      return tone;
    };
    const reference = playSoft(440);
    await until(() => el("micStatus").textContent.includes("Sensibilidad ajustada"), "Calibrar con una nota suave");
    reference.stop();
    await new Promise(resolve => setTimeout(resolve, 250));
    select("micDevice", "Escritorio");
    await until(() => el("micStatus").textContent.includes("escuchando"), "Cambiar de micrófono");
    check(!el("micStatus").textContent.includes("Calibrado"), "Las calibraciones se aíslan por dispositivo");
    select("micDevice", "Piano");
    await until(() => el("micStatus").textContent.includes("Calibrado"), "Recuperar la calibración guardada");
    click("micOptions");
    const sizes = [[320, 680], [360, 740], [740, 360], [1100, 780]];
    const beforeLoss = sizes.map(size => measureMic(...size));
    available = ["Escritorio"];
    currentTrack.dispatchEvent(new Event("ended"));
    await until(() => !el("micRetry").hidden, "Detectar desconexión");
    await until(() => el("micDevice").options.length === 2, "Actualizar las entradas disponibles");
    check(el("micSettings").hidden && el("micFeedback").textContent.includes("Conecta"),
      "Reconectar aparece sin abrir el panel de configuración");
    sizes.forEach((size, i) => {
      const afterLoss = measureMic(...size);
      if (afterLoss !== beforeLoss[i]) log.push("Geometría: " + beforeLoss[i] + " → " + afterLoss);
      check(afterLoss === beforeLoss[i], "El aviso de desconexión no mueve el piano a " + size.join(" × "));
    });
    frame.style.width = "360px";
    frame.style.height = "740px";
    click("micFeedback");
    await until(() => !el("help").hidden && el("ayuda-microfono").open, "Abrir la ayuda desde el aviso del micrófono");
    const micTopic = el("ayuda-microfono").getBoundingClientRect();
    check(micTopic.top >= el("helpBack").getBoundingClientRect().bottom && micTopic.top < 740 &&
      el("ayuda-microfono").textContent.includes("Reconectar"), "El aviso abre las soluciones del micrófono");
    click("helpBack");
    await until(() => el("help").hidden, "Volver de la ayuda del micrófono");
    check(frame.contentDocument.activeElement === el("micRetry"), "La ayuda devuelve el foco a Reconectar");
    frame.style.cssText = originalStyle;
    click("micRetry");
    await until(() => !el("micRetry").hidden, "Conservar Reconectar si el dispositivo sigue ausente");
    available.push("Piano");
    devices.dispatchEvent(new Event("devicechange"));
    await until(() => el("micStatus").textContent.includes("Calibrado"), "Reconectar tras devicechange");
    check(currentTrack.getSettings().deviceId === "Piano", "Se recupera el micrófono original al reconectarlo");
    check(el("errors").textContent === "0" && el("done").textContent === "0 / 15", "Calibrar conserva el progreso");
    await until(() => !el("play").disabled, "Habilitar Iniciar tras reconectar el micrófono");
    click("play");
    await until(() => el("expected").textContent.includes("Mi4"), "Esperar Mi4 con micrófono");
    const softE = playSoft(329.63);
    await until(() => el("done").textContent === "1 / 15", "Reconocer un Mi4 por debajo del umbral inicial");
    softE.stop();
    check(el("errors").textContent === "0", "La sensibilidad calibrada reconoce una nota suave");
    hum.stop();
    click("enterFullscreen");
    const full = measureMic(740, 360);
    click("micOptions");
    check(el("micSettings").getBoundingClientRect().bottom <= 360 && measureMic(740, 360) === full,
      "En pantalla completa la configuración se superpone sin mover el piano");
    click("micOptions");
    available = ["Escritorio"];
    currentTrack.dispatchEvent(new Event("ended"));
    await until(() => el("state").textContent === "En pausa", "Pausar al perder la entrada");
    check(el("done").textContent === "1 / 15" && el("play").disabled &&
      measureMic(740, 360) === full && el("exitFullscreen").getClientRects().length,
      "Una desconexión conserva el progreso y la pantalla completa sin mover el piano");
    available.push("Piano");
    click("micRetry");
    await until(() => !el("play").disabled, "Habilitar Reanudar al reconectar");
    click("play");
    await until(() => el("expected").textContent.includes("Mi4") &&
      el("state").textContent.includes("Esper"), "Esperar el segundo Mi4");
    const secondE = playSoft(329.63);
    await until(() => el("done").textContent === "2 / 15", "Avanzar tras reconectar");
    secondE.stop();
    check(el("errors").textContent === "0", "Reconectar permite reanudar en la siguiente nota");
    click("exitFullscreen");
    frame.style.cssText = originalStyle;
    click("restart");
    click("play");
    await until(() => el("expected").textContent.includes("Mi4"), "Esperar Mi4 para la muestra de piano");
    source.start();
    await until(() => el("done").textContent === "1 / 15", "Reconocer la muestra de Mi4 por micrófono");
    check(el("errors").textContent === "0", "La muestra de piano avanza la práctica sin errores");
    source.stop();
    const sound = async name => ctx.decodeAudioData(await (await fetch("/samples/salamander/" + name + ".mp3")).arrayBuffer());
    const [c4, fs4, c5] = await Promise.all(["C4", "Fs4", "C5"].map(sound));
    const samples = new Map([[60, c4], [63, source.buffer], [66, fs4], [72, c5]]);
    const playKeys = async (midis, duration = 650) => {
      const before = el("done").textContent;
      const target = el("expected").textContent;
      const visibility = [frame.contentDocument.visibilityState];
      const onVisibility = () => visibility.push(frame.contentDocument.visibilityState);
      frame.contentDocument.addEventListener("visibilitychange", onVisibility);
      const start = ctx.currentTime + 0.03;
      const chordTrace = [];
      let peak = 0;
      let readings = 0;
      let lastReading = performance.now();
      let longestGap = 0;
      const meter = new MutationObserver(() => {
        const now = performance.now();
        longestGap = Math.max(longestGap, now - lastReading);
        lastReading = now;
        readings++;
        peak = Math.max(peak, el("micLevel").value);
      });
      meter.observe(el("micLevel"), { attributes: true, attributeFilter: ["value"] });
      const record = () => {
        const feedback = el("micFeedback").textContent;
        const heard = el("micNote").textContent;
        if (!feedback && heard === "Se oye: —") return;
        const detail = [heard, feedback].filter(Boolean).join(" · ");
        if (chordTrace.at(-1) !== detail) chordTrace.push(detail);
      };
      const observer = new MutationObserver(record);
      for (const id of ["micNote", "micFeedback"]) {
        observer.observe(el(id), { childList: true });
      }
      for (const midi of midis) {
        const base = Math.round(midi / 3) * 3;
        const key = ctx.createBufferSource();
        key.buffer = samples.get(base);
        key.playbackRate.value = 2 ** ((midi - base) / 12);
        key.connect(destination);
        key.start(start);
        key.stop(start + duration / 1000);
      }
      await new Promise(resolve => setTimeout(resolve, duration + 320));
      observer.disconnect();
      meter.disconnect();
      frame.contentDocument.removeEventListener("visibilitychange", onVisibility);
      log.push("MUESTRA " + JSON.stringify({
        midis, target, before, after: el("done").textContent, errors: el("errors").textContent,
        state: el("state").textContent, visibility, peak: Number(peak.toFixed(3)), readings,
        gapMs: Math.round(Math.max(longestGap, performance.now() - lastReading)),
        audioMs: Math.round((ctx.currentTime - start) * 1000), trace: chordTrace.slice(-8),
      }));
      return chordTrace;
    };
    const checkChord = (completed, message) => {
      const progress = el("done").textContent;
      if (progress !== completed + " / 20") {
        log.push("Progreso " + progress + " · " + el("state").textContent +
          " · Pendiente " + el("expected").textContent + " · Errores " + el("errors").textContent);
      }
      check(progress === completed + " / 20", message);
    };
    click("micOptions");
    click("micExercise");
    click("play");
    await until(() => el("expected").textContent.includes("Do4"), "Empezar el ejercicio de acordes");
    const partial = await playKeys([60]);
    check(partial.some(line => line.includes("Falta Mi4")), "El aviso identifica la nota pendiente del acorde");
    checkChord(0, "Do4 solo no completa Do + Mi");
    await playKeys([60, 65]);
    checkChord(0, "Do + Fa no completa Do + Mi");
    await playKeys([60, 64], 1400);
    checkChord(2, "Mantener Do4 y Mi4 pulsados avanza una sola vez");
    const fifthTrace = await playKeys([60, 67]);
    checkChord(4, "El micrófono reconoce Do + Sol");
    await until(() => el("state").textContent.includes("Esper"), "Esperar la octava");
    await playKeys([60]);
    check(el("done").textContent === "4 / 20", "Los armónicos de Do4 solo no completan la octava");
    await playKeys([60, 72]);
    checkChord(6, "El micrófono reconoce Do4 + Do5");
    await until(() => el("state").textContent.includes("Esper"), "Esperar la tríada");
    const triadTrace = await playKeys([60, 64, 67]);
    checkChord(9, "El micrófono reconoce la tríada de Do");
    await until(() => el("state").textContent.includes("Esper"), "Esperar la melodía");
    const melody = playSoft(261.63);
    for (const [frequency, completed] of [[261.63, 10], [293.66, 11], [329.63, 12]]) {
      melody.frequency.value = frequency;
      await until(() => el("done").textContent === completed + " / 20", "Avanzar la melodía ligada a " + completed);
      await until(() => el("state").textContent.includes("Esper"), "Esperar la siguiente nota de la melodía");
    }
    melody.stop();
    await new Promise(resolve => setTimeout(resolve, 250));
    await playKeys([64]);
    check(el("done").textContent === "13 / 20" && el("errors").textContent === "0",
      "La melodía ligada y el Mi repetido avanzan sin errores");
    await until(() => el("state").textContent.includes("Esper"), "Esperar las notas compartidas");
    const shared = [261.63, 329.63, 392].map(playSoft);
    await until(() => el("done").textContent === "16 / 20", "Reconocer el acorde compartido");
    await until(() => el("state").textContent.includes("Esper"), "Esperar el acorde de cuatro notas");
    await until(() => el("micFeedback").textContent.includes("Falta La4"), "Indicar la nota que falta");
    measureMic(320, 680);
    check(["micNote", "micFeedback"].every(id => el(id).scrollWidth <= el(id).clientWidth) &&
      el("micFeedback").hash === "#ayuda-microfono" &&
      el("micNote").textContent.includes("Do4 Mi4 Sol4"), "A 320 px caben las tres notas detectadas y la que falta");
    frame.style.cssText = originalStyle;
    shared.push(playSoft(440));
    await until(() => el("done").textContent === "20 / 20", "Añadir La4 sin soltar las tres teclas anteriores");
    shared.forEach(tone => tone.stop());
    check(el("errors").textContent === "0", "Cuatro notas simultáneas completan el ejercicio");
    check(!triadTrace.some(line => /^Se oye: Do[23](?:$| ·)/.test(line)),
      "Al soltar la tríada no se muestra un Do grave inexistente");
    check(!fifthTrace.some(line => /Faltan? Do5/.test(line)),
      "Mientras suena Do + Sol no se reclama la octava siguiente por adelantado");
    await new Promise(resolve => setTimeout(resolve, 250));
    click("restart");
    click("micSequential");
    await until(() => !el("play").disabled, "Volver a iniciar después de completar el ejercicio");
    click("play");
    await playKeys([64]);
    check(el("done").textContent === "0 / 20" && el("expected").textContent === "Do4",
      "El modo nota por nota conserva el Mi y pide el Do");
    await playKeys([60]);
    check(el("done").textContent === "2 / 20", "La segunda tecla completa el acorde fuera de la ventana normal");
    click("micOptions");
    click("micReset");
    check(el("micStatus").textContent.includes("predeterminada"), "Restablecer la sensibilidad");
    click("micStop");
    click("demo");
    check(currentTrack.readyState === "ended" && el("micBar").hidden && el("inputMode").value === "midi",
      "Detener el micrófono libera la entrada y oculta la barra al volver a MIDI");
  } catch (error) {
    // El verificador marca cualquier FALLO y aún puede comprobar el editor de la demo.
    log.push("FALLO Micrófono: " + error.message + " · " + el("micStatus").textContent +
      " · Visibilidad " + frame.contentDocument.visibilityState);
    frame.style.cssText = originalStyle;
    if (el("exitFullscreen").getClientRects().length) click("exitFullscreen");
    if (!el("micBar").hidden) click("micStop");
    click("demo");
  } finally {
    if (originalList) Object.defineProperty(devices, "enumerateDevices", originalList);
    else delete devices.enumerateDevices;
    if (original) Object.defineProperty(devices, "getUserMedia", original);
    else delete devices.getUserMedia;
    destination.stream.getTracks().forEach(track => track.stop());
    await ctx.close();
  }
  // Carga las muestras de reproducción después de medir el micrófono virtual.
  select("mode", "listen");
  const expressive = win().location.search === "?piano=expresivo";
  win().performance.clearResourceTimings();
  click("listenAudio");
  await until(() => el("message").textContent === "Sonido de piano listo", "Decodificar el piano en Escuchar");
  const samples = new Set(win().performance.getEntriesByType("resource")
    .map(entry => new URL(entry.name).pathname).filter(path => path.endsWith(".mp3")));
  const memory = el("pianoMemory").textContent;
  check(el("pianoBank").value === (expressive ? "expressive" : "light") &&
    !memory.endsWith(" 0,00 MB.") && el("pianoProgress").value > 0 &&
    samples.size < (expressive ? 120 : 30) &&
    [...samples].every(path => path.includes("/expressive-v1/") === expressive),
    "Escuchar carga solo las muestras necesarias del banco elegido (" + samples.size + " de red, " + memory + ")");
  check(el("audio").checked && el("listenAudio").getAttribute("aria-pressed") === "true",
    "Activar audio desde la barra sincroniza Ajustes");
  click("listenAudio");
  select("mode", "practice");
  click("restart");
  editor();
  select("fingeringNote", "0:0");
  select("fingeringFinger", "2");
  select("fingeringNote", "0:6");
  select("fingeringFinger", "");
  click("fingeringFragment");
  select("fingeringEnd", el("fingeringEnd").options[11].value);
  el("repetitionOptions").querySelector("summary").click();
  select("patternEnd", el("patternEnd").options[0].value);
  click("previewRepetitions");
  check(el("repetitionPreview").textContent.includes("encontradas: 3. Con cambios: 1."), "La vista previa cuenta tres repeticiones y propone un cambio");
  select("language", "en");
  check(el("fingeringNote").value === "0:6" && el("fingeringEnd").selectedIndex === 11 &&
    el("patternEnd").selectedIndex === 0 && el("repetitionPreview").textContent.includes("Repeats found: 3"),
    "Traducir la digitación conserva la nota, los límites y la vista previa");
  select("language", "es");
  select("fingeringNote", "0:11");
  check(el("fingeringFinger").value === "", "La vista previa todavía no modifica la nota");
  click("applyRepetitions");
  await new Promise(resolve => {
    frame.addEventListener("load", resolve, { once: true });
    win().location.reload();
  });
  frame.style.width = "320px";
  click("libraryBtn");
  await until(() => el("libraryList").children.length === 1, "Recuperar biblioteca tras recargar");
  check(el("library").scrollWidth <= el("library").clientWidth, "La biblioteca cabe en 320 px");
  click("historyBtn");
  await until(() => !el("clearHistory").hidden, "Leer historial tras recargar");
  check(el("library").scrollWidth <= el("library").clientWidth, "Los filtros y resultados caben en 320 px");
  const songOption = Array.from(el("historySong").options).find(o => o.text === "rango");
  select("historySong", songOption.value);
  select("historyDays", "7");
  check(el("historySummary").textContent.includes("5 sesiones") && el("historySummary").textContent.includes("Tiempo efectivo") &&
    Array.from(el("libraryList").children).every(li => li.textContent.includes("rango")),
    "Los filtros delimitan el historial y el tiempo efectivo por canción y periodo");
  const loops = Array.from(el("libraryList").children).filter(li => li.textContent.includes("Repetición") &&
    li.textContent.includes("rango"));
  check(loops.length === 3 && loops[2].textContent.includes("Notas 21") && loops[2].textContent.includes("61 teclas"),
    "El historial conserva una sesión acumulada al pausar dos veces el bucle");
  check(loops[1].textContent.includes("Anterior 0,33 → Actual 0") && loops[1].textContent.includes("Teclas equivocadas 1") &&
    loops[1].textContent.includes("75 %") && loops[1].textContent.includes("MIDI") && loops[1].textContent.includes("A–B"),
    "Al 75 % compara tres vueltas con una y excluye el error de la vuelta parcial");
  check(loops[0].textContent.includes("100 %") && loops[0].textContent.includes("Sin intento previo comparable"),
    "El intento al 100 % se muestra por separado");
  select("historySong", "");
  select("historyDays", "0");
  Array.from(el("libraryList").children).find(li => li.textContent.includes("Notas 21")).querySelector("button").click();
  await until(() => !el("library").open && el("songInfo").textContent.includes("rango"), "Abrir desde historial");
  click("libraryBtn");
  await until(() => el("libraryList").children.length === 1 && el("clearHistory").hidden, "Ver copia guardada");
  const originalConfirm = win().confirm;
  win().confirm = () => true;
  el("libraryList").querySelectorAll("button")[1].click();
  await until(() => !el("saveSong").hidden, "Quitar copia local");
  click("historyBtn");
  await until(() => !el("clearHistory").hidden, "Recuperar historial independiente");
  check(el("libraryList").textContent.includes("rango") &&
    !Array.from(el("libraryList").querySelectorAll("button")).some(b => b.textContent === "Abrir"),
    "Quitar la copia conserva el historial sin enlaces rotos");
  const previousCount = el("libraryList").children.length;
  el("libraryList").querySelector("button").click();
  await until(() => el("libraryList").children.length === previousCount - 1 && el("libraryStatus").textContent !== "Cargando…", "Borrar solo una sesión");
  check(previousCount > 1 && !el("clearHistory").hidden, "Las demás sesiones siguen disponibles");
  click("dataBtn");
  await until(() => !el("dataPanel").hidden, "Ver uso de almacenamiento");
  check(el("library").scrollWidth <= el("library").clientWidth, "El panel de datos cabe en 320 px");
  click("historyBtn");
  await until(() => !el("clearHistory").hidden, "Volver al historial");
  click("clearHistory");
  await until(() => el("libraryStatus").textContent.includes("Todavía"), "Borrar historial");
  win().confirm = originalConfirm;
  click("closeLibrary");
  frame.style.cssText = originalStyle;
  click("demo");
  editor();
  for (const [index, expected] of [[0, "2"], [1, "3"], [6, ""], [11, "2"], [12, ""]]) {
    select("fingeringNote", "0:" + index);
    check(el("fingeringFinger").value === expected, "Digitación al reabrir la demo, nota " + (index + 1));
  }

  select("fingeringNote", "0:5");
  click("nextMissingFinger");
  check(el("fingeringNote").value === "0:7", "Siguiente pendiente salta la omisión manual guardada");
  select("fingeringNote", "0:14");
  click("nextMissingFinger");
  check(el("fingeringNote").value === "0:4", "Al final vuelve a la primera nota pendiente");
  click("generateFingering");
  check(el("nextMissingFinger").disabled && el("missingFingerCount").textContent === "0 notas pendientes",
    "Al generar la digitación se actualiza el contador y termina la revisión");

  if (!filename) return;
  const bytes = await (await fetch(location.pathname + "/song")).arrayBuffer();
  const app = win();
  const transfer = new app.DataTransfer();
  transfer.items.add(new app.File([bytes], filename, { type: "audio/midi" }));
  el("file").files = transfer.files;
  el("file").dispatchEvent(new Event("change", { bubbles: true }));
  await until(() => {
    if (el("message").classList.contains("error")) throw new Error(el("message").textContent);
    return el("message").textContent.startsWith("Cargado:");
  }, "Abrir " + filename);
  editor();
  select("automaticHand", "both");
  click("generateFingering");
  const status = el("fingeringStatus").textContent;
  check(/Sugerencias aplicadas: [1-9]/.test(status), filename + " · " + status);
  if (!el("nextMissingFinger").disabled) {
    click("nextMissingFinger");
    check(el("fingeringFinger").value === "" && el("releaseFingering").hidden,
      "El editor selecciona una nota pendiente del archivo cargado. " + el("missingFingerCount").textContent);
  }
  const opening = [];
  for (const option of Array.from(el("fingeringNote").options).slice(0, 8)) {
    select("fingeringNote", option.value);
    opening.push(option.text + " → " + el("fingeringHand").value + " " + (el("fingeringFinger").value || "—"));
  }
  log.push(...opening);
}
