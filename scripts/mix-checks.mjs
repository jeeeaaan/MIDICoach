// Renderizar el mismo pasaje con el sintetizador de producción, sin altavoces.
import { GmSynth } from "../src/audio/synth";
import { PianoSampler } from "../src/audio/pianoSampler";
import { ClickOutput } from "../src/audio/metronome";

const hz = 48000;
const variants = {
  seco: { resonance: false, room: false },
  resonancia: { resonance: true, room: false },
  sala: { resonance: false, room: true },
  ambos: { resonance: true, room: true },
};
const note = (time, midi, duration, velocity = 0.66, program = 0) =>
  ({ time, midi, duration, velocity, program, percussion: false });

function passage() {
  const notes = [];
  for (const [time, chord] of [[0.1, [48, 55, 64]], [0.6, [67]], [1.1, [72]], [1.6, [65, 69]], [2.1, [64]]]) {
    for (const midi of chord) {
      const duration = 2.65 - time;
      notes.push({ ...note(time, midi, duration, midi < 60 ? 0.42 : 0.66), pedal: [[0, duration]] });
    }
  }
  for (let i = 0; i < 12; i++) notes.push(note(3.5 + i * 0.125, i % 3 === 2 ? 67 : 60, 0.076, i % 3 ? 0.55 : 0.85));
  return notes;
}

function render(piano, mix, notes, volume = 0.7, clicks = false) {
  const ctx = new OfflineAudioContext(2, hz * 6, hz);
  const synth = new GmSynth(ctx, volume);
  synth.setPiano(piano);
  synth.effects.setMix(mix);
  for (const n of notes) synth.playNote(n.time, n);
  if (clicks) {
    const click = new ClickOutput(ctx, 1);
    for (let i = 0; i < 8; i++) click.play(i % 4 === 0, 0.1 + i * 0.5);
  }
  return ctx.startRendering();
}

function measure(buffer, from = 0, to = buffer.duration, reference) {
  let peak = 0, energy = 0, onset = Infinity;
  const start = Math.round(from * hz), end = Math.round(to * hz);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const ref = reference?.getChannelData(ch);
    for (let i = start; i < end; i++) {
      const x = data[i] - (ref ? ref[i] : 0);
      energy += x * x;
      peak = Math.max(peak, Math.abs(x));
      if (Math.abs(x) > 0.0001) onset = Math.min(i, onset);
    }
  }
  return { peak, onset, db: 10 * Math.log10(energy / (2 * (end - start))) };
}

async function save(name, buffer) {
  // PCM estéreo de 16 bits sin normalizar, misma ganancia en todas las tomas.
  const bytes = new Uint8Array(44 + buffer.length * 4);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => bytes.set(new TextEncoder().encode(s), at);
  const word = (at, n) => view.setUint16(at, n, true);
  const size = (at, n) => view.setUint32(at, n, true);
  text(0, "RIFF"); size(4, bytes.length - 8); text(8, "WAVEfmt "); size(16, 16);
  word(20, 1); word(22, 2); size(24, hz); size(28, hz * 4); word(32, 4); word(34, 16);
  text(36, "data"); size(40, bytes.length - 44);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) view.setInt16(44 + i * 4 + ch * 2, Math.round(32767 * data[i]), true);
  }
  const res = await fetch(location.pathname + "/audio/" + name + ".wav", { method: "POST", body: bytes });
  if (!res.ok) throw new Error("No se pudo guardar " + name);
}

async function live(mix, channel, action) {
  const ctx = new OfflineAudioContext(2, hz, hz);
  const synth = new GmSynth(ctx);
  synth.effects.setMix(mix);
  synth.effects.pedal(2, true);
  synth.playKey(note(0, 60, 1), channel);
  const change = ctx.suspend(0.25).then(async () => {
    if (action === "dry") synth.effects.setMix(variants.seco);
    if (action === "stop") synth.stopAll();
    if (action === "up") synth.effects.pedal(2, false);
    await ctx.resume();
  });
  const result = await ctx.startRendering();
  await change;
  return result;
}

export async function compare(log) {
  const check = (ok, message) => log.push((ok ? "OK " : "FALLO ") + message);
  const notes = passage();
  const direct = await live(variants.seco, 2);
  const other = await live(variants.resonancia, 3);
  const pedal = await live(variants.resonancia, 2, "up");
  const bypass = await live(variants.ambos, 2, "dry");
  const stopped = await live(variants.ambos, 2, "stop");
  check(measure(other, 0, 1, direct).peak < 1e-5, "El pedal de otro canal no excita las cuerdas");
  check(measure(pedal, 0.05, 0.24, direct).peak > 0.001 &&
    measure(pedal, 0.84, 1, direct).peak < 0.0001, "La resonancia decae al levantar el pedal con la tecla pulsada");
  check(measure(bypass, 0.85, 1, direct).peak < 0.0001, "Volver al sonido seco conserva la voz directa");
  check(measure(stopped, 0.45, 1).peak < 0.0001, "Detener corta las dos colas de efectos");
  const dense = [36, 48, 52, 55, 60, 64, 67, 72, 76, 79].map(midi =>
    ({ ...note(0.1, midi, 1, 1), pedal: [[0, 1]] }));
  const band = [{ ...note(0.1, 36, 0.5, 1), percussion: true }, note(0.1, 40, 1, 1, 33), note(0.1, 55, 1, 1, 48)];
  const dryClick = await render(null, variants.seco, [], 1, true);
  const wetClick = await render(null, variants.ambos, [], 1, true);
  check(measure(dryClick).peak > 0.4 && measure(wetClick, 0, 6, dryClick).peak === 0, "Clic idéntico muestra a muestra");
  for (const part of band) {
    const dry = await render(null, variants.seco, [part], 1);
    const wet = await render(null, variants.ambos, [part], 1);
    // Al finalizar los osciladores, incluso dos renders secos de las cuerdas
    // pueden diferir en el último bloque. Exigir igualdad durante la nota
    // y medir también la energía residual de toda la cola.
    const held = measure(wet, 0, part.time + part.duration, dry);
    const residual = measure(wet, 0, 6, dry).db - measure(dry).db;
    check(held.peak < 1e-5 && residual < -65, (part.percussion ? "Batería" : "Programa " + part.program) +
      " sin efectos · diferencia máxima durante la nota " + held.peak + ", residuo relativo " + residual.toFixed(1) + " dB");
  }
  for (const bank of ["light", "expressive"]) {
    const piano = new PianoSampler(new OfflineAudioContext(2, 128, hz), { baseUrl: "/samples/" });
    // Las tomas largas de Ligero del acorde de estrés sobrepasan la ventana
    // de 48 MiB. La carga completa solo se usa en esta comparación de escritorio.
    if (bank === "light") await piano.load();
    else await piano.prepare(bank, notes, 0);
    check(notes.every(n => piano.pick(n.midi, n.velocity)), bank + " usa las muestras reales");
    let dry;
    for (const [name, mix] of Object.entries(variants)) {
      const sound = await render(piano, mix, notes);
      dry ??= sound;
      const { peak, onset, db } = measure(sound);
      const delta = db - measure(dry).db;
      const slow = measure(sound, 0, 3.45, dry).db - measure(dry, 0, 3.45).db;
      const fast = measure(sound, 3.5, 6, dry).db - measure(dry, 3.5, 6).db;
      const attack = Math.max(...notes.map(({ time }) =>
        Math.abs(measure(sound, time + 0.008, time + 0.048).db - measure(dry, time + 0.008, time + 0.048).db)));
      const label = bank + " " + name;
      log.push(label + " · pico " + peak.toFixed(3) + " · cambio RMS " + delta.toFixed(2) +
        " dB · diferencia relativa lenta/rápida " + slow.toFixed(1) + "/" + fast.toFixed(1) + " dB");
      check(peak < 1 && Math.abs(delta) < 1 && onset === measure(dry).onset && attack < 1.5,
        label + " · mismo inicio y variación máxima de ataques " + attack.toFixed(2) + " dB");
      if (name !== "seco") check(slow > -45 && slow < -12 && measure(sound, 5.8).peak < 0.0001,
        label + " · efecto discreto y final en silencio");
      if (name === "resonancia") check(fast < -90, label + " · sin pedal no hay resonancia");
      if (name === "sala") check(fast > -45 && fast < -12, label + " · sala en repeticiones");
      if (bank === "expressive") await save(name, sound);
    }
    if (bank !== "light") await piano.prepare(bank, dense, 0);
    const missing = dense.filter(n => !piano.pick(n.midi, n.velocity)).map(n => n.midi);
    check(!missing.length, bank + " · notas del acorde sin muestra " + JSON.stringify(missing));
    const full = await render(piano, variants.ambos, [...dense, ...band], 1, true);
    const peak = measure(full).peak;
    check(peak < 0.98, bank + " · pico con diez teclas, banda y clic al máximo " + peak.toFixed(3));
  }
}
