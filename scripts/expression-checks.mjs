// Se ejecuta en el perfil temporal de verify-practice.mjs sobre la aplicación compilada.
export async function runExpressionChecks(frame, inventory, log) {
  const win = frame.contentWindow;
  const el = id => frame.contentDocument.getElementById(id);
  const select = (id, value) => {
    el(id).value = value;
    el(id).dispatchEvent(new win.Event("change", { bubbles: true }));
  };
  const check = (ok, label) => {
    if (!ok) throw new Error(label + " · " + el("message").textContent + " · " + el("expected").textContent);
    log.push("OK " + label);
  };
  const until = async (fn, label) => {
    const end = Date.now() + 8000;
    while (!fn() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 25));
    check(fn(), label);
  };

  // Identificar las tomas que realmente arrancan en Web Audio por el RMS
  // estéreo de los primeros 500 ms, medido al convertir los MP3.
  const played = [];
  const voices = [];
  let decoded = 0;
  const decode = win.BaseAudioContext.prototype.decodeAudioData;
  win.BaseAudioContext.prototype.decodeAudioData = async function (...args) {
    const buffer = await decode.apply(this, args);
    decoded++;
    return buffer;
  };
  const proto = win.AudioBufferSourceNode.prototype;
  const start = proto.start;
  proto.start = function (...args) {
    const buffer = this.buffer;
    const result = start.apply(this, args);
    if (buffer?.numberOfChannels === 2) {
      played.push(buffer);
      const voice = { start: args[0], stops: [], ended: false, context: this.context };
      voices.push(voice);
      this.addEventListener("ended", () => { voice.ended = true; });
      const stop = this.stop.bind(this);
      this.stop = when => { voice.stops.push(when); stop(when); };
    }
    return result;
  };
  const attack = buffer => {
    const frames = Math.floor(buffer.sampleRate / 2);
    let power = 0;
    for (let c = 0; c < 2; c++) {
      const samples = buffer.getChannelData(c);
      for (let i = 0; i < frames; i++) power += samples[i] ** 2;
    }
    return 10 * Math.log10(power / (frames * 2));
  };
  const verify = (files, label) => {
    const db = played.map(attack);
    const expected = files.map(name => inventory.find(s => s.path.endsWith("/" + name + ".mp3")).attackDb);
    check(db.length === files.length && db.every((v, i) => Math.abs(v - expected[i]) < 0.2),
      label + " · " + files.join(", ") + " · " + db.map(v => v.toFixed(1)).join(", ") + " dBFS");
    played.length = 0;
  };

  select("pianoBank", "expressive");
  el("pianoResonance").click();
  el("pianoRoom").click();
  check(!el("dryPiano").disabled, "Activar la mezcla antes de crear el contexto de audio");
  // Do4 es la octava tecla blanca en la bienvenida (Do3–Do6).
  const canvas = el("stage");
  const rect = canvas.getBoundingClientRect();
  canvas.setPointerCapture = () => {};
  const touch = pressure => {
    for (const type of ["pointerdown", "pointerup"]) {
      canvas.dispatchEvent(new win.PointerEvent(type, {
        pointerId: 7, pointerType: "touch", pressure,
        clientX: rect.left + rect.width * 7.5 / 22, clientY: rect.bottom - 8,
      }));
    }
  };
  touch(0.2);
  await until(() => decoded >= 5, "Preparar el piano de bienvenida sin activar el acompañamiento");
  touch(0.1);
  touch(0.95);
  verify(["C4v11", "C4v11"], "Las pulsaciones de pantalla usan la misma intensidad");
  delete canvas.setPointerCapture;
  check(!el("audio").checked, "La bienvenida no activa el audio de la canción");
  const input = { id: "expressive", name: "Piano de 61 teclas", type: "input", state: "connected" };
  const access = { inputs: new Map([[input.id, input]]) };
  Object.defineProperty(win.navigator, "requestMIDIAccess", { value: async () => access });
  el("connect").click();
  await until(() => !!input.onmidimessage, "Conectar el piano MIDI simulado");
  select("keys", "61");
  const openExercise = async (path, name) => {
    const transfer = new win.DataTransfer();
    const bytes = await (await fetch(location.pathname + path)).arrayBuffer();
    transfer.items.add(new win.File([bytes], name + ".mid", { type: "audio/midi" }));
    el("file").files = transfer.files;
    el("file").dispatchEvent(new win.Event("change"));
    await until(() => el("songInfo").textContent.includes(name), "Abrir el ejercicio " + name);
  };
  await openExercise("/range", "expresion");
  decoded = 0;
  el("audio").click();
  await until(() => decoded >= 12, "Preparar las cuatro capas de las tres teclas del acorde");
  let tick = win.performance.now();
  Object.defineProperty(win.performance, "now", { value: () => tick });
  const press = (midi, velocity) => input.onmidimessage({ data: Uint8Array.of(0x92, midi, velocity), timeStamp: tick });
  const pedal = (value, channel = 2) => input.onmidimessage({ data: Uint8Array.of(0xb0 + channel, 64, value), timeStamp: tick });
  for (const rhythm of [false, true]) {
    if (rhythm) el("practiceRhythm").click();
    played.length = 0;
    el("play").click();
    if (rhythm) tick += 1000;
    press(36, 0);
    press(43, 120);
    press(36, 20);
    press(40, 85);
    verify(["Fs2v15", "C2v1", "Ds2v11"], (rhythm ? "Ritmo" : "Practicar") + " conserva cada intensidad al transponer");
    const [high, low, middle] = voices.slice(-3);
    if (!rhythm) {
      await until(() => high.context.currentTime - high.start > 3.2, "Mantener una tecla más de tres segundos");
      check(!high.ended && !high.stops.length, "El límite anterior no interrumpe la grabación");
    }
    pedal(64);
    if (!rhythm) {
      el("dryPiano").click();
      check(el("dryPiano").disabled && !high.stops.length, "Volver a seco no interrumpe la tecla ni el pedal");
    }
    press(36, 0);
    press(40, 0);
    if (!rhythm) {
      el("pianoResonance").click();
      el("pianoRoom").click();
    }
    pedal(0, 1);
    check(!low.stops.length && !middle.stops.length, "El pedal de otro canal no corta las notas");
    pedal(63);
    check(low.stops.length === 1 && middle.stops.length === 1 && !high.stops.length,
      "CC64 libera solo las dos teclas levantadas");
    press(43, 0);
    check(high.stops.length === 1, "Soltar la última tecla inicia su caída");
    pedal(127);
    for (const velocity of [50, 85, 120]) {
      tick += 1000;
      press(36, 0);
      press(36, velocity);
    }
    verify(["C2v6", "C2v11", "C2v15"], "Repeticiones con velocidad distinta y liberación con cero");
    const repeated = voices.slice(-3);
    check(repeated.every(v => !v.stops.length), "Las tres pulsaciones se superponen con pedal");
    pedal(0);
    check(repeated[0].stops.length && repeated[1].stops.length && !repeated[2].stops.length,
      "La repetición pulsada continúa al levantar el pedal");
    await until(() => !el("practiceReport").hidden && el("errors").textContent === "0" && el("done").textContent === "6 / 6",
      "Los seis aciertos se conservan sin errores");
    if (rhythm) check(el("rhythmTotals").textContent === "A tiempo 4 · Anticipaciones 0 · Retrasos 0 · Omisiones 0",
      "El volumen no altera la puntuación rítmica");
    el("restart").click();
    check(repeated[2].stops.length, "Reiniciar silencia la última voz");
  }
  decoded = 0;
  select("mode", "listen");
  await until(() => decoded >= 3 && !el("play").disabled, "Decodificar la pista original de Escuchar");
  el("play").click();
  await until(() => played.length >= 3, "Reproducir el acorde original");
  verify(["C1v6", "Ds1v6", "Fs1v6"], "Escuchar mantiene las intensidades y alturas escritas");
  const original = voices.slice(-3);
  const duration = v => v.stops[0] - v.start;
  check(original.every(v => Math.abs(duration(v) - 2.1) < 0.01), "El pedal escrito prolonga el acorde hasta 1,8 s más la caída");
  const seek = time => {
    el("seek").value = String(time);
    el("seek").dispatchEvent(new win.Event("input"));
  };
  seek(1);
  check(original.every(v => v.stops.length === 2) && Math.abs(duration(voices.at(-1)) - 1.1) < 0.01,
    "Saltar con el pedal bajado corta las voces anteriores y recupera el final correcto");
  seek(2);
  check(Math.abs(duration(voices.at(-1)) - 0.7) < 0.01, "Tras levantar el pedal se respeta la duración escrita");
  el("play").click();
  select("mode", "practice");
  if (el("practiceRhythm").checked) el("practiceRhythm").click();
  decoded = 0;
  await openExercise("/loop", "pedal");
  const tracks = el("tracks").querySelectorAll("input");
  if (!tracks[0].checked) tracks[0].click();
  if (tracks[1].checked) tracks[1].click();
  select("practiceScope", "repeat");
  select("practiceStart", el("practiceStart").options[1].value);
  select("practiceEnd", el("practiceEnd").options[2].value);
  await until(() => decoded > 0 && !el("play").disabled, "Preparar el acompañamiento A–B");
  const before = voices.length;
  el("play").click();
  await until(() => voices.length > before, "Iniciar el acompañamiento en A");
  const first = voices.at(-1);
  press(36, 85);
  press(36, 0);
  tick += 1000;
  press(36, 50);
  press(36, 0);
  await until(() => el("laps").textContent === "1", "Completar la vuelta con cambio de pedal");
  tick += 600;
  await until(() => voices.length >= before + 4, "Reanudar el acompañamiento en A");
  const second = voices.at(-1);
  check(first.stops.length === 2 && [first, second].every(v => Math.abs(duration(v) - 1.1) < 0.01),
    "Volver a A recupera el pedal anterior al tramo y silencia la primera vuelta");
  el("play").click();
  await until(() => second.ended, "Pausar silencia el acompañamiento con pedal");
  el("play").click();
  press(36, 85);
  const held = voices.at(-1);
  check(!held.stops.length, "El acierto espera la liberación del piano");
  input.state = "disconnected";
  access.inputs.clear();
  access.onstatechange({ port: input });
  await until(() => held.ended, "Desconectar el piano silencia la voz pendiente");
}
