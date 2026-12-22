/** Envíos de piano en paralelo al sonido directo. No requieren archivos ni conexión. */
export interface PianoMix {
  resonance: boolean;
  room: boolean;
}

export const dryPiano: PianoMix = { resonance: false, room: false };

// Respuesta aproximada de cuerdas sin amortiguador. Cada modo simpatiza con
// los parciales próximos a su frecuencia, sin volver a disparar la nota.
function strings(ctx: BaseAudioContext) {
  const hz = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(0.44 * hz), hz);
  const data = buffer.getChannelData(0);
  const from = Math.ceil(0.012 * hz);
  for (let key = 36; key <= 91; key++) {
    const frequency = 440 * 2 ** ((key - 69) / 12);
    const angle = 2 * Math.PI * frequency / hz;
    const decay = Math.exp(-1 / (hz * (0.09 - (key - 36) * 0.0009)));
    const a = 2 * Math.cos(angle) * decay;
    const b = decay * decay;
    // Oscilador amortiguado por recurrencia, con fases distintas por cuerda.
    let x = Math.sin(key * 2.4), y = Math.sin(key * 2.4 - angle) / decay;
    for (let i = from; i < data.length; i++) {
      data[i] += x;
      const next = a * x - b * y;
      y = x;
      x = next;
    }
  }
  for (let i = from; i < data.length; i++) {
    data[i] *= Math.min(1, (i - from) / (hz * 0.016)) * 30 / hz;
  }
  return buffer;
}

// Reflexiones estéreo de una sala corta. Semilla fija para poder comparar
// interpretaciones idénticas. Se normaliza la energía de cada canal.
function room(ctx: BaseAudioContext) {
  const hz = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, Math.ceil(hz * 0.72), hz);
  let seed = 2329;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let energy = 0;
    for (let i = Math.ceil(hz * 0.018); i < data.length; i++) {
      const t = i / hz - 0.018;
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648 - 1) * Math.min(1, t / 0.012) * Math.exp(-10 * t);
      energy += data[i] ** 2;
    }
    const scale = 1 / Math.sqrt(energy);
    for (let i = 0; i < data.length; i++) data[i] *= scale;
  }
  return buffer;
}

class Send {
  input: GainNode;
  private readonly ctx: BaseAudioContext;
  private readonly output: AudioNode;
  private readonly kind: keyof PianoMix;
  private impulse?: AudioBuffer;
  private wet?: GainNode;

  constructor(ctx: BaseAudioContext, output: AudioNode, kind: keyof PianoMix) {
    this.ctx = ctx;
    this.output = output;
    this.kind = kind;
    this.input = ctx.createGain();
  }

  enable(on: boolean) {
    if (on === Boolean(this.wet)) return;
    const ctx = this.ctx;
    if (!on) {
      const old = this.wet!;
      this.input.disconnect();
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.006);
      setTimeout(() => old.disconnect(), 80);
      this.wet = undefined;
      return;
    }
    const isRoom = this.kind === "room";
    const convolver = ctx.createConvolver();
    convolver.normalize = false;
    this.impulse ??= isRoom ? room(ctx) : strings(ctx);
    convolver.buffer = this.impulse;
    const wet = ctx.createGain();
    wet.gain.value = isRoom ? 0.13 : 0.12;
    this.input.connect(convolver);
    if (isRoom) {
      const damp = ctx.createBiquadFilter();
      damp.type = "lowpass";
      damp.frequency.value = Math.min(4800, ctx.sampleRate * 0.45);
      convolver.connect(damp);
      damp.connect(wet);
    } else convolver.connect(wet);
    wet.connect(this.output);
    this.wet = wet;
  }

  reset() {
    // Las voces en fundido y las reflexiones antiguas no pasan a la vuelta nueva.
    const enabled = !!this.wet;
    this.enable(false);
    this.input = this.ctx.createGain();
    if (enabled) this.enable(true);
  }
}

export class PianoEffects {
  private readonly ctx: BaseAudioContext;
  private readonly room: Send;
  private readonly resonance: Send;
  private readonly channels = new Map<number, GainNode>();
  private readonly pedals = new Set<number>();
  private dirty = false;

  constructor(ctx: BaseAudioContext, output: AudioNode) {
    this.ctx = ctx;
    this.room = new Send(ctx, output, "room");
    this.resonance = new Send(ctx, output, "resonance");
  }

  setMix(mix: PianoMix) {
    this.room.enable(mix.room);
    this.resonance.enable(mix.resonance);
  }

  pedal(channel: number, down: boolean) {
    if (down) this.pedals.add(channel);
    else this.pedals.delete(channel);
    this.channels.get(channel)?.gain.setTargetAtTime(down ? 1 : 0, this.ctx.currentTime, 0.004);
  }

  connect(voice: GainNode, start: number, channel?: number, spans?: [number, number][]) {
    this.dirty = true;
    voice.connect(this.room.input);
    if (channel !== undefined) {
      if (channel >= 16) return; // Punteros de pantalla, sin CC64.
      let gate = this.channels.get(channel);
      if (!gate) {
        gate = this.ctx.createGain();
        gate.gain.value = this.pedals.has(channel) ? 1 : 0;
        gate.connect(this.resonance.input);
        this.channels.set(channel, gate);
      }
      voice.connect(gate);
    } else if (spans?.length) {
      const gate = this.ctx.createGain();
      gate.gain.value = 0;
      for (const [down, up] of spans) {
        gate.gain.setTargetAtTime(1, start + down, 0.004);
        gate.gain.setTargetAtTime(0, start + up, 0.004);
      }
      voice.connect(gate);
      gate.connect(this.resonance.input);
    }
  }

  reset() {
    if (!this.dirty) return;
    this.dirty = false;
    this.channels.clear();
    this.room.reset();
    this.resonance.reset();
  }
}
