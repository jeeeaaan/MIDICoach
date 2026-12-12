// Se ejecuta en el navegador contra la aplicación compilada, dentro de un perfil temporal.
export async function runPracticeChecks(frame, filename, log) {
  const win = () => frame.contentWindow;
  const el = id => frame.contentDocument.getElementById(id);
  const check = (ok, message) => {
    if (!ok) throw new Error(message);
    log.push("OK " + message);
  };
  const until = async (predicate, message) => {
    const end = Date.now() + 8000;
    while (!predicate()) {
      if (Date.now() >= end) throw new Error(message);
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
    if (!el("practiceOptions").open) el("practiceOptions").querySelector("summary").click();
    click("editFingering");
  };

  check(el("welcome").getClientRects().length && !el("panelView").getClientRects().length,
    "La bienvenida muestra el piano antes de cargar una canción");
  const originalStyle = frame.style.cssText;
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
  select("mode", "listen");
  click("play");
  await until(() => Number(el("seek").value) > 0, "Avanzar en Escuchar");
  click("play");
  check(!el("seek").hidden && el("state").textContent !== "Esperando tu nota",
    "Escuchar avanza sin entrada MIDI y permite pausar");
  select("mode", "practice");
  el("practiceOptions").open = true;
  el("practiceSection").open = true;
  select("practiceScope", "repeat");
  click("clearSection");
  check(el("practiceScope").value === "song" && el("clearSection").hidden,
    "Quitar el tramo desde la canción recupera la práctica completa");
  el("practiceOptions").open = false;
  const input = { id: "virtual-piano", name: "Piano de prueba", type: "input", state: "connected" };
  Object.defineProperty(win().navigator, "requestMIDIAccess", {
    value: async () => ({ inputs: new Map([[input.id, input]]) }),
  });
  click("connect");
  await until(() => typeof input.onmidimessage === "function", "Conexión MIDI simulada");
  click("play");
  await until(() => el("expected").textContent.includes("Mi4"), "Esperar Mi4");
  const playNote = midi => {
    input.onmidimessage({ data: Uint8Array.of(0x90, midi, 80) });
    input.onmidimessage({ data: Uint8Array.of(0x80, midi, 0) });
  };
  playNote(62);
  await until(() => el("errors").textContent === "1", "Registrar tecla equivocada");
  check(el("done").textContent === "0 / 15", "Una tecla equivocada registra el error y mantiene la práctica en espera");
  playNote(64);
  await until(() => el("done").textContent === "1 / 15", "Avanzar al tocar Mi4");
  log.push("OK La nota MIDI correcta avanza la canción");
  click("restart");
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
    await until(() => el("micStatus").textContent.includes("escuchando"), "Activar micrófono virtual");
    check(el("audio").disabled, "El acompañamiento se desactiva al practicar con micrófono");
    const hum = ctx.createOscillator();
    const humGain = ctx.createGain();
    hum.frequency.value = 60;
    humGain.gain.value = 0.0012;
    hum.connect(humGain);
    humGain.connect(destination);
    hum.start();
    click("micOptions");
    click("micCalibrate");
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
    available = ["Escritorio"];
    currentTrack.dispatchEvent(new Event("ended"));
    await until(() => !el("micRetry").hidden, "Detectar desconexión");
    await until(() => el("micDevice").options.length === 2, "Actualizar las entradas disponibles");
    available.push("Piano");
    devices.dispatchEvent(new Event("devicechange"));
    await until(() => el("micStatus").textContent.includes("Calibrado"), "Reconectar tras devicechange");
    check(currentTrack.getSettings().deviceId === "Piano", "Se recupera el micrófono original al reconectarlo");
    check(el("errors").textContent === "0" && el("done").textContent === "0 / 15", "Calibrar conserva el progreso");
    click("play");
    await until(() => el("expected").textContent.includes("Mi4"), "Esperar Mi4 con micrófono");
    const softE = playSoft(329.63);
    await until(() => el("done").textContent === "1 / 15", "Reconocer un Mi4 por debajo del umbral inicial");
    softE.stop();
    check(el("errors").textContent === "0", "La sensibilidad calibrada reconoce una nota suave");
    hum.stop();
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
      const start = ctx.currentTime + 0.03;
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
    };
    click("micExercise");
    click("play");
    await until(() => el("expected").textContent.includes("Do4"), "Empezar el ejercicio de acordes");
    await playKeys([60]);
    await playKeys([60, 65]);
    check(el("done").textContent === "0 / 20", "Do solo y Do + Fa no completan Do + Mi");
    await playKeys([60, 64], 1400);
    check(el("done").textContent === "2 / 20", "Do + Mi sostenido avanza una sola vez");
    await playKeys([60, 67]);
    check(el("done").textContent === "4 / 20", "El micrófono reconoce Do + Sol");
    await until(() => el("state").textContent.includes("Esper"), "Esperar la octava");
    await playKeys([60]);
    check(el("done").textContent === "4 / 20", "Los armónicos de Do4 solo no completan la octava");
    await playKeys([60, 72]);
    check(el("done").textContent === "6 / 20", "El micrófono reconoce Do4 + Do5");
    await until(() => el("state").textContent.includes("Esper"), "Esperar la tríada");
    await playKeys([60, 64, 67]);
    check(el("done").textContent === "9 / 20", "El micrófono reconoce la tríada de Do");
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
    await until(() => el("micFeedback").textContent.includes("Faltan La4"), "Indicar la nota que falta");
    shared.push(playSoft(440));
    await until(() => el("done").textContent === "20 / 20", "Añadir La4 sin soltar las tres teclas anteriores");
    shared.forEach(tone => tone.stop());
    check(el("errors").textContent === "0", "Cuatro notas simultáneas completan el ejercicio");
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
    click("micReset");
    check(el("micStatus").textContent.includes("predeterminada"), "Restablecer la sensibilidad");
    click("micStop");
    click("demo");
    check(currentTrack.readyState === "ended", "Detener el micrófono libera la entrada");
  } finally {
    if (originalList) Object.defineProperty(devices, "enumerateDevices", originalList);
    else delete devices.enumerateDevices;
    if (original) Object.defineProperty(devices, "getUserMedia", original);
    else delete devices.getUserMedia;
    destination.stream.getTracks().forEach(track => track.stop());
    await ctx.close();
  }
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
  select("fingeringNote", "0:11");
  check(el("fingeringFinger").value === "", "La vista previa todavía no modifica la nota");
  click("applyRepetitions");
  await new Promise(resolve => {
    frame.addEventListener("load", resolve, { once: true });
    win().location.reload();
  });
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
