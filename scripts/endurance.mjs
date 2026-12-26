// Se ejecuta dentro del perfil temporal de verify-practice. No usa la salida
// física ni modifica datos del perfil habitual del navegador.
export async function runEndurance(frame, { bank, cache, seconds, pattern }, log) {
  const win = frame.contentWindow;
  const el = id => win.document.getElementById(id);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (condition, label, timeout = 10000) => {
    const end = performance.now() + timeout;
    while (!condition()) {
      if (performance.now() >= end) throw new Error(label + " · " + win.document.visibilityState + " · " + el("state").textContent + " · " + el("done").textContent);
      await wait(8);
    }
  };
  const check = (ok, label) => {
    if (!ok) throw new Error(label);
    log.push("OK " + label);
  };
  const input = { id: "long", name: "Simulación MIDI", type: "input", state: "connected" };
  Object.defineProperty(win.navigator, "requestMIDIAccess", {
    value: async () => ({ inputs: new Map([[input.id, input]]) }),
  });
  el("connect").click();
  await until(() => !!input.onmidimessage, "Conexión MIDI");
  el("keys").value = "61";
  el("keys").dispatchEvent(new win.Event("change"));
  const transfer = new win.DataTransfer();
  transfer.items.add(new win.File([await (await fetch(location.pathname + "/range")).arrayBuffer()], "larga.mid"));
  el("file").files = transfer.files;
  el("file").dispatchEvent(new win.Event("change"));
  await until(() => el("songInfo").textContent.includes("larga"), "Abrir la práctica");
  const progress = el("pianoProgress");
  check(el("pianoBank").value === bank && progress.value === 0, "Inicio sin muestras guardadas");
  if (cache === "full") {
    el("savePiano").click();
    await until(() => progress.value === progress.max, "Completar el banco", 50000);
  }
  el("pianoRoom").click();
  el("pianoResonance").click();
  let ctx, master, firstDecode, peakMB = 0, samples = 0, requests = 0;
  const connect = win.AudioNode.prototype.connect;
  win.AudioNode.prototype.connect = function (dest, ...args) {
    if (this instanceof win.WaveShaperNode && dest === this.context.destination) {
      master = this;
      ctx = this.context;
      return dest;
    }
    return connect.call(this, dest, ...args);
  };
  const start = win.AudioBufferSourceNode.prototype.start;
  win.AudioBufferSourceNode.prototype.start = function (...args) {
    samples++;
    return start.apply(this, args);
  };
  const decode = win.BaseAudioContext.prototype.decodeAudioData;
  win.BaseAudioContext.prototype.decodeAudioData = async function (...args) {
    const buffer = await decode.apply(this, args);
    firstDecode ??= performance.now();
    return buffer;
  };
  new win.MutationObserver(() => {
    const value = el("pianoMemory").textContent.match(/memoria: ([\d,]+) MB/);
    if (value) peakMB = Math.max(peakMB, Number(value[1].replace(",", ".")));
  }).observe(el("pianoMemory"), { childList: true });
  // Recursos de muestras, incluidos los iniciados por referencias previas a fetch.
  new win.PerformanceObserver(list => {
    for (const entry of list.getEntries()) if (entry.name.endsWith(".mp3")) requests++;
  }).observe({ type: "resource" });
  const enabled = performance.now();
  el("audio").click();
  await until(() => ctx?.state === "running", "Activar audio");
  const url = URL.createObjectURL(new Blob([`
    registerProcessor("probe", class extends AudioWorkletProcessor {
      first = null; last = 0; gaps = 0; longest = 0;
      process(inputs) {
        const channels = inputs[0];
        const data = channels[0];
        if (!data) return true;
        for (let i = 0; i < data.length; i++) {
          if (Math.abs(data[i]) < 0.0001 && Math.abs(channels[1]?.[i] ?? 0) < 0.0001) continue;
          const at = currentFrame + i;
          if (this.first === null) this.first = at;
          else if (at - this.last > sampleRate * 0.04) {
            this.gaps++;
            this.longest = Math.max(this.longest, at - this.last);
          }
          this.last = at;
        }
        if (!(currentFrame % 2048)) this.port.postMessage([this.first, this.last, this.gaps, this.longest]);
        return true;
      }
    });
  `], { type: "text/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const probe = new win.AudioWorkletNode(ctx, "probe");
  let signal;
  probe.port.onmessage = e => { signal = e.data; };
  master.connect(probe);
  probe.connect(ctx.destination); // La salida del procesador queda en silencio.
  const send = (...bytes) => input.onmidimessage({ data: Uint8Array.from(bytes), timeStamp: win.performance.now() });
  el("play").click();
  const count = seconds * 4;
  let first, previous;
  const played = () => parseInt(el("done").textContent, 10);
  for (let i = 0; i < count; i++) {
    await until(() => played() === i && el("state").textContent.includes("Esper"), "Esperar nota " + i);
    if (i % 8 === 0) send(176, 64, 127);
    if (i % 8 === 5) send(176, 64, 0);
    if (i) send(144, previous, 0);
    previous = pattern[i % pattern.length];
    first ??= ctx.currentTime;
    send(144, previous, [85, 50, 115, 72][i % 4]);
  }
  await wait(250);
  send(144, previous, 0);
  send(176, 64, 0);
  const [onset, last, gaps, longest] = signal ?? [];
  const rate = ctx.sampleRate;
  const duration = ctx.currentTime - first;
  const report = { bank, cache, rate, seconds: +duration.toFixed(2), notes: played(), samples,
    firstDecodeMs: Math.round(firstDecode - enabled), onsetMs: +((onset / rate - first) * 1000).toFixed(2),
    peakMB, gaps, longestMs: Math.round(longest / rate * 1000), requests,
    underruns: ctx.playoutStats?.fallbackFramesEvents ?? null };
  log.push("RESULTADO " + JSON.stringify(report));
  await ctx.close();
  check(played() === count && el("errors").textContent === "0", "Todos los aciertos");
  check(peakMB > 0 && peakMB <= 50.34 && firstDecode && samples > 0, "Memoria y decodificación");
  check(cache === "full" ? !requests : requests > 0, "Procedencia de los MP3");
  check(onset != null && last / rate - first > duration - 0.5 && !gaps && !report.underruns, "Continuidad de la señal");
}
