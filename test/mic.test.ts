import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NoteTracker } from "../src/audio/noteTracker";
import type { TrackerFrame } from "../src/audio/noteTracker";
import { MicInput } from "../src/audio/micInput";
import { analyzeChord, isChordUndertone } from "../src/audio/chordDetector";

import type { MicEnv, MicState } from "../src/audio/micInput";
import { detectPitch, midiToFreq, rms } from "../src/audio/pitch";
import { PracticeEngine } from "../src/motor/index";
import type { NoteEvent } from "../src/motor/index";

const FRAME = 40;

function matchesChord(...args: Parameters<typeof analyzeChord>): boolean {
  return analyzeChord(...args).complete;
}

const note = (midi: number, rms = 0.2, clarity = 0.95, cents = 0): TrackerFrame => ({
  rms,
  pitch: { freq: midiToFreq(midi) * 2 ** (cents / 1200), clarity },
});
const silence: TrackerFrame = { rms: 0.001, pitch: null };

/** Alimenta el tracker con fotogramas cada 40 ms y devuelve las notas emitidas. */
function run(frames: TrackerFrame[], tracker = new NoteTracker()): number[] {
  const out: number[] = [];
  frames.forEach((f, i) => {
    const r = tracker.process(f, i * FRAME);
    if (r.emit !== null) out.push(r.emit);
  });
  return out;
}
const repeat = (f: TrackerFrame, n: number): TrackerFrame[] => Array.from({ length: n }, () => f);

describe("Detección de acordes", () => {
  it("distingue un Do2 tocado sobre Do4 + Mi4 de la frecuencia común del acorde", () => {
    const spectrum = new Float32Array(4096).fill(-100);
    const residual = () => isChordUndertone(spectrum, 1, [60, 64], 36, 35, 0.01);
    spectrum[262] = -35;
    assert.equal(residual(), false, "una tecla sola no basta para atribuir el bajo al acorde");
    spectrum[330] = -36;
    assert.equal(residual(), true);
    spectrum[65] = -48;
    assert.equal(residual(), false, "el bajo también está presente en el espectro");
  });

  it("separa una resonancia del pedal de una tecla extra que vuelve a sonar", () => {
    const before = new Float32Array(4096).fill(-100);
    before[262] = -35;
    before[330] = -30;
    const after = before.slice();
    after[330] = -37;
    after[392] = -34;
    const analyze = () => analyzeChord(after, 1, [60, 67], 35, 0.01, undefined, before);
    assert.equal(analyze().complete, true);
    assert.equal(analyze().rising, true);
    after[330] = -28;
    assert.equal(analyze().complete, false);
    assert.equal(analyze().extra, 64);
  });

  it("reconoce un bajo débil y señala la nota que falta en un acorde de cuatro teclas", () => {
    const spectrum = new Float32Array(4096).fill(-100);
    spectrum[65] = -65;
    spectrum[131] = -40;
    spectrum[196] = -45;
    spectrum[330] = -35;
    spectrum[392] = -40;
    const result = analyzeChord(spectrum, 1, [36, 64, 67, 69], 35, 0.01);
    assert.deepEqual(result.heard, [36, 64, 67]);
    assert.equal(result.complete, false);
  });

  it("distingue el refuerzo de Do5 cuando el micrófono atenúa los parciales agudos", () => {
    const spectrum = new Float32Array(4096).fill(-100);
    spectrum[262] = -35;
    spectrum[523] = -46;
    const matches = () => matchesChord(spectrum, 1, [60, 72], 35, 0.01, -11);
    assert.equal(matches(), false);
    spectrum[523] = -38;
    assert.equal(matches(), true);
    spectrum[262] = -100;
    assert.equal(matches(), false);
  });

  it("respeta la tolerancia, el umbral calibrado y las teclas extra", () => {
    const spectrum = new Float32Array(4096).fill(-100);
    spectrum[262] = -44;
    spectrum[335] = -45; // Mi4 unos 28 cents alto.
    assert.equal(matchesChord(spectrum, 1, [60, 64], 20, 0.01), false);
    assert.equal(matchesChord(spectrum, 1, [60, 64], 35, 0.01), true);
    assert.equal(matchesChord(spectrum, 1, [60, 64], 35, 0.08), false);
    spectrum[392] = -44;
    assert.equal(matchesChord(spectrum, 1, [60, 64], 35, 0.01), false);
    assert.equal(matchesChord(spectrum, 1, [60, 64, 67], 35, 0.01), true);
  });
});

describe("NoteTracker", () => {
  it("detecta una repetición rápida que sube de volumen en dos pasos sin silencio", () => {
    const tracker = new NoteTracker();
    const levels = [0.3, 0.3, 0.29, 0.23, 0.14, 0.1, 0.14, 0.19, 0.19, 0.18];
    const events = levels.map((level, i) => tracker.process(note(60, level), i * 25).emit);
    assert.deepEqual(events.filter(midi => midi !== null), [60, 60]);
  });
  it("confirma una nota estable una sola vez", () => {
    assert.deepEqual(run([...repeat(silence, 3), ...repeat(note(60), 10)]), [60]);
  });

  it("sigue Do–Re–Fa–Do ligados con audio continuo a volumen constante", () => {
    const pitches = [60, 62, 65, 60];
    for (const rate of [44100, 48000]) {
      const step = rate * FRAME / 1000;
      const segment = step * 8;
      const audio = new Float32Array(segment * pitches.length);
      let phase = 0;
      for (let i = 0; i < audio.length; i++) {
        phase += 2 * Math.PI * midiToFreq(pitches[Math.floor(i / segment)]) / rate;
        audio[i] = 0.2 * Math.sin(phase) + 0.07 * Math.sin(phase * 2);
      }
      const frames: TrackerFrame[] = [];
      for (let end = 4096; end <= audio.length; end += step) {
        const block = audio.subarray(end - 4096, end);
        frames.push({ rms: rms(block), pitch: detectPitch(block, rate) });
      }
      assert.deepEqual(run(frames), pitches);
    }
  });

  it("un cambio fugaz o de baja claridad no cuenta como legato", () => {
    assert.deepEqual(run([...repeat(note(60), 6), ...repeat(note(62), 2),
      ...repeat(note(62, 0.2, 0.4), 5), ...repeat(note(60), 5)]), [60]);
  });

  it("ignora el silencio y los volúmenes bajo el umbral", () => {
    assert.deepEqual(run(repeat(silence, 20)), []);
    assert.deepEqual(run(repeat(note(60, 0.005), 20)), []);
  });

  it("ignora detecciones de baja confianza", () => {
    assert.deepEqual(run(repeat(note(60, 0.2, 0.5), 20)), []);
  });

  it("ignora notas desafinadas más allá de la tolerancia y acepta las que están dentro", () => {
    assert.deepEqual(run(repeat(note(60, 0.2, 0.95, 45), 10)), []);
    assert.deepEqual(run(repeat(note(60, 0.2, 0.95, 20), 10)), [60]);
    const strict = new NoteTracker({ toleranceCents: 10 });
    assert.deepEqual(run(repeat(note(60, 0.2, 0.95, 20), 10), strict), []);
  });

  it("ignora estimaciones inestables que cambian de nota en cada fotograma", () => {
    const frames = Array.from({ length: 20 }, (_, i) => note(60 + (i % 3)));
    assert.deepEqual(run([...repeat(silence, 2), ...frames]), []);
  });

  it("una nota sostenida que solo decae no se cuenta varias veces", () => {
    const frames = Array.from({ length: 60 }, (_, i) => note(60, 0.3 * 0.97 ** i));
    assert.deepEqual(run([silence, ...frames]), [60]);
  });

  it("los armónicos o errores de octava durante el sostenido no generan notas nuevas", () => {
    const frames = [
      ...repeat(note(60, 0.3), 5),
      ...repeat(note(72, 0.25), 5),
      ...repeat(note(67, 0.2), 5),
    ];
    assert.deepEqual(run([silence, ...frames]), [60]);
  });

  it("volver a pulsar la misma tecla (nuevo ataque) sí cuenta", () => {
    const first = Array.from({ length: 20 }, (_, i) => note(60, 0.3 * 0.9 ** i));
    const second = repeat(note(60, 0.3), 6);
    assert.deepEqual(run([silence, ...first, ...second]), [60, 60]);
  });

  it("una nota nueva tras silencio cuenta aunque cambie la altura", () => {
    assert.deepEqual(
      run([...repeat(note(60), 6), ...repeat(silence, 3), ...repeat(note(64), 6)]),
      [60, 64],
    );
  });

  it("no emite si la nota no llega a estabilizarse dentro de la ventana del ataque", () => {
    const tracker = new NoteTracker({ armWindowMs: 100 });
    const frames = [note(60, 0.3, 0.3), note(60, 0.3, 0.3), note(60, 0.3, 0.3), ...repeat(note(60, 0.3), 5)];
    assert.deepEqual(run(frames, tracker), []);
  });
});

describe("micrófono + motor de práctica", () => {
  const n = (midi: number, time: number): NoteEvent => ({ midi, time, duration: 0.5 });

  function setup(notes: NoteEvent[]) {
    let t = 0;
    const engine = new PracticeEngine(notes, { now: () => t });
    engine.start();
    t += 10_000;
    engine.update();
    const feed = (frames: TrackerFrame[]) => {
      const tracker = new NoteTracker();
      frames.forEach((f, i) => {
        const r = tracker.process(f, i * FRAME);
        if (r.emit !== null) engine.noteOn(r.emit, t);
      });
    };
    return { engine, feed };
  }

  it("una nota correcta avanza la canción", () => {
    const { engine, feed } = setup([n(60, 1), n(62, 2)]);
    feed([silence, ...repeat(note(60), 6)]);
    assert.equal(engine.getSnapshot().completedNotes, 1);
    assert.equal(engine.getSnapshot().errors, 0);
  });

  it("una nota incorrecta no avanza y cuenta como error", () => {
    const { engine, feed } = setup([n(60, 1), n(62, 2)]);
    feed([silence, ...repeat(note(64), 6)]);
    const snap = engine.getSnapshot();
    assert.equal(snap.completedNotes, 0);
    assert.equal(snap.errors, 1);
    assert.deepEqual(snap.pendingMidis, [60]);
  });

  it("el silencio y el ruido no avanzan ni cuentan errores", () => {
    const { engine, feed } = setup([n(60, 1)]);
    feed([...repeat(silence, 20), ...repeat(note(60, 0.2, 0.3), 20)]);
    const snap = engine.getSnapshot();
    assert.equal(snap.completedNotes, 0);
    assert.equal(snap.errors, 0);
  });

  it("una nota sostenida no avanza a la siguiente nota", () => {
    const { engine, feed } = setup([n(60, 1), n(60, 2), n(62, 3)]);
    feed([silence, ...Array.from({ length: 50 }, (_, i) => note(60, 0.3 * 0.97 ** i))]);
    const snap = engine.getSnapshot();
    assert.equal(snap.completedNotes, 1);
    assert.equal(snap.errors, 0);
  });
});

// ---- Liberación de recursos con un entorno simulado ----

function fakeEnv(tones: number[] = []) {
  const log = { trackStops: 0, ctxClosed: false, sourceDisconnected: false, ctxCreated: 0 };
  const track = { stop: () => log.trackStops++, onended: null as null | (() => void) };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  const ctx = {
    sampleRate: 48000,
    state: "running",
    resume: async () => undefined,
    close: async () => {
      log.ctxClosed = true;
      ctx.state = "closed";
    },
    createAnalyser: () => ({
      fftSize: 2048,
      get frequencyBinCount() { return this.fftSize / 2; },
      smoothingTimeConstant: 0,
      connect: () => undefined,
      getFloatTimeDomainData: (samples: Float32Array) => {
        samples.fill(0);
        for (const midi of tones) {
          const step = 2 * Math.PI * midiToFreq(midi) / ctx.sampleRate;
          for (let i = 0; i < samples.length; i++) samples[i] += 0.05 * Math.sin(i * step);
        }
      },
      getFloatFrequencyData(spectrum: Float32Array) {
        spectrum.fill(-100);
        for (const midi of tones) {
          spectrum[Math.round(midiToFreq(midi) * this.fftSize / ctx.sampleRate)] = -40;
        }
      },
    }),
    createMediaStreamSource: () => ({
      connect: () => undefined,
      disconnect: () => (log.sourceDisconnected = true),
    }),
  };
  const env = (getUserMedia: MicEnv["getUserMedia"]): MicEnv => ({
    getUserMedia,
    createContext: () => {
      log.ctxCreated++;
      return ctx as unknown as AudioContext;
    },
  });
  return { log, track, stream, env };
}

describe("MicInput: transición de acorde a nota", () => {
  it("un acorde sostenido no completa la repetición hasta volver a tocarlo", async t => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const chord = [60, 64];
    const tones = [...chord];
    const f = fakeEnv(tones);
    let accepted = 0;
    const mic = new MicInput({
      onState: () => {},
      expectedChord: () => chord,
      onChord: () => { accepted++; },
      onNote: () => assert.fail("nota individual durante un acorde"),
      onDetected: () => {},
    }, {}, f.env(async () => f.stream));
    await mic.start();
    try {
      for (let i = 0; i < 12; i++) t.mock.timers.tick(25);
      assert.equal(accepted, 1);
      tones.length = 0;
      t.mock.timers.tick(25);
      tones.push(...chord);
      for (let i = 0; i < 3; i++) t.mock.timers.tick(25);
      assert.equal(accepted, 2);
    } finally {
      mic.stop();
    }
  });

  for (const chord of [[60, 64], [60, 67], [60, 64, 67]]) {
    it(`mantener ${chord.join("+")} no inventa un bajo y permite tocar un Do2 real`, async t => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const tones = [...chord];
      const f = fakeEnv(tones);
      const notes: number[] = [];
      const displayed: number[] = [];
      let accepted = 0;
      const mic = new MicInput({
        onState: () => {},
        expectedChord: () => accepted ? null : chord,
        onChord: () => { accepted++; },
        onNote: midi => notes.push(midi),
        onDetected: midi => { if (midi !== null) displayed.push(midi); },
      }, {}, f.env(async () => f.stream));
      await mic.start();
      try {
        for (let i = 0; i < 12; i++) t.mock.timers.tick(25);
        assert.equal(accepted, 1);
        assert.deepEqual(notes, [], "el acorde sostenido no debe emitir una nota adicional");
        assert.deepEqual(displayed, [], "la pantalla no debe mostrar una nota fantasma");
        tones.splice(0, tones.length, 36);
        for (let i = 0; i < 5; i++) t.mock.timers.tick(25);
        assert.deepEqual(notes, [36]);
      } finally {
        mic.stop();
      }
    });
  }
});

describe("MicInput: recursos y errores", () => {
  const handlers = () => {
    const states: MicState[] = [];
    const messages: string[] = [];
    return {
      states,
      messages,
      h: {
        onNote: () => undefined,
        onDetected: () => undefined,
        onState: (s: MicState, m: string) => {
          states.push(s);
          messages.push(m);
        },
      },
    };
  };

  it("stop() libera pistas, nodos y contexto de audio", async () => {
    const f = fakeEnv();
    const { h, states } = handlers();
    const mic = new MicInput(h, {}, f.env(async () => f.stream));
    await mic.start();
    assert.equal(mic.active, true);
    mic.stop();
    assert.equal(mic.active, false);
    assert.equal(f.log.trackStops, 1);
    assert.equal(f.log.sourceDisconnected, true);
    assert.equal(f.log.ctxClosed, true);
    assert.deepEqual(states, ["starting", "listening", "off"]);
    mic.stop(); // idempotente
    assert.equal(f.log.trackStops, 1);
  });

  it("permiso denegado: informa con un mensaje claro y no deja recursos abiertos", async () => {
    const f = fakeEnv();
    const { h, states, messages } = handlers();
    const mic = new MicInput(
      h,
      {},
      f.env(async () => {
        throw new DOMException("denied", "NotAllowedError");
      }),
    );
    await mic.start();
    assert.deepEqual(states, ["starting", "error"]);
    assert.match(messages[1]!, /permiso/);
    assert.equal(mic.active, false);
    assert.equal(f.log.ctxCreated, 0);
  });

  it("sin dispositivo: mensaje específico", async () => {
    const f = fakeEnv();
    const { h, messages } = handlers();
    const mic = new MicInput(
      h,
      {},
      f.env(async () => {
        throw new DOMException("none", "NotFoundError");
      }),
    );
    await mic.start();
    assert.match(messages.at(-1)!, /micrófono/i);
    assert.match(messages.at(-1)!, /No se encontró/);
  });

  it("si se cancela mientras espera el permiso, libera el micrófono al concederse", async () => {
    const f = fakeEnv();
    const { h, states } = handlers();
    let grant!: (s: MediaStream) => void;
    const mic = new MicInput(h, {}, f.env(() => new Promise<MediaStream>((r) => (grant = r))));
    const started = mic.start();
    mic.stop();
    grant(f.stream);
    await started;
    assert.equal(f.log.trackStops, 1);
    assert.equal(f.log.ctxCreated, 0);
    assert.equal(mic.active, false);
    assert.equal(states.at(-1), "off");
  });

  it("si el micrófono se desconecta, se libera y se avisa", async () => {
    const f = fakeEnv();
    const { h, states } = handlers();
    const mic = new MicInput(h, {}, f.env(async () => f.stream));
    await mic.start();
    f.track.onended?.();
    assert.equal(mic.active, false);
    assert.equal(f.log.ctxClosed, true);
    assert.equal(states.at(-1), "error");
  });
});
