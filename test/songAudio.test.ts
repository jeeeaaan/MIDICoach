import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { SongAudio } from "../src/audio/songAudio";
import { BeatMap } from "../src/motor/beatMap";
import type { PlayableNote } from "../src/audio/backing";

// ---- AudioContext simulado: cuenta nodos y llamadas, no produce sonido ----

const stats = { contexts: 0, oscillators: 0, sources: 0, stops: 0, suspends: 0, resumes: 0, gains: 0, samples: 0, rates: [] as number[] };

const playedSamples: string[] = [];
const stopTimes: number[] = [];

function param() {
  return {
    value: 0,
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
    cancelAndHoldAtTime() {},
  };
}

function node(kind: string): unknown {
  const own: Record<string, unknown> = {
    connect() {},
    disconnect() {},
    start() {
      if (kind === "osc" || kind === "buf") stats.sources++;
      if (kind === "buf" && (own.buffer as { isSample?: boolean } | undefined)?.isSample) {
        stats.samples++;
        playedSamples.push((own.buffer as { path: string }).path);
        stats.rates.push((own.playbackRate as { value: number }).value);
      }
    },
    stop(when: number) {
      stopTimes.push(when);
      stats.stops++;
    },
  };
  return new Proxy(own, { get: (t, p: string) => (p in t ? t[p] : (t[p] = param())) });
}

let resumeGate: Promise<void> | null = null;

class FakeAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  state: "running" | "suspended" | "closed" = "suspended";
  destination = node("dest");
  constructor() {
    stats.contexts++;
    return new Proxy(this, {
      get: (t, p: string) => {
        if (p in t) return (t as never)[p];
        if (p === "createOscillator")
          return () => {
            stats.oscillators++;
            return node("osc");
          };
        if (p === "createGain")
          return () => {
            stats.gains++;
            return node("gain");
          };
        if (p === "createBufferSource") return () => node("buf");
        if (p === "createBuffer") return (_c: number, l: number) => ({ getChannelData: () => new Float32Array(l) });
        if (typeof p === "string" && p.startsWith("create")) return () => node("other");
        return undefined;
      },
      set: (t, p: string, v: unknown) => {
        (t as unknown as Record<string, unknown>)[p] = v;
        return true;
      },
    });
  }
  async resume() {
    stats.resumes++;
    if (resumeGate) await resumeGate;
    this.state = "running";
  }
  async decodeAudioData(data: ArrayBuffer) {
    return { isSample: true, duration: 2, path: new TextDecoder().decode(data) };
  }
  async suspend() {
    stats.suspends++;
    this.state = "suspended";
  }
  async close() {
    this.state = "closed";
  }
}

const piano = (time: number): PlayableNote => ({
  midi: 60, time, duration: 0.5, velocity: 0.8, program: 0, percussion: false,
});
const drum: PlayableNote = { ...piano(0), midi: 36, percussion: true };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("SongAudio: ciclo de vida", () => {
  const g = globalThis as unknown as { AudioContext?: unknown };
  let original: unknown;
  beforeEach(() => {
    original = g.AudioContext;
    g.AudioContext = FakeAudioContext;
    for (const k of Object.keys(stats) as Array<keyof typeof stats>) {
      if (k === "rates") stats.rates = [];
      else stats[k] = 0;
    }
    resumeGate = null;
  });
  afterEach(() => {
    g.AudioContext = original;
  });

  it("el metrónomo comparte contexto sin activar el piano ni depender de su volumen", async () => {
    const audio = new SongAudio();
    audio.setClickTrack({ beats: new BeatMap(480, [], []), from: 0, to: 3 });
    audio.tick("running", 0, null);
    assert.equal(stats.contexts, 0);
    await audio.setMetronome(true);
    audio.setVolume(0);
    audio.setClickVolume(0.25);
    audio.tick("running", 0, null);
    assert.equal(stats.oscillators, 1);
    assert.equal(audio.enabled, false);
    assert.equal(audio.pianoState, "idle");
    await audio.enable();
    audio.disable();
    await sleep(350);
    assert.equal(stats.contexts, 1);
    assert.equal(stats.suspends, 0);
    const before = stats.oscillators;
    audio.tick("running", 0.45, null);
    assert.equal(stats.oscillators, before + 1);
    await audio.setMetronome(false);
    audio.tick("running", 1, null);
    assert.equal(stats.oscillators, before + 1);
    await sleep(350);
    assert.equal(stats.suspends, 1);
  });

  it("enable() prepara el audio: contexto activo y un instrumento calentado por programa", async () => {
    const a = new SongAudio();
    a.setUserPrograms([0]);
    a.setBacking([piano(1)]);
    assert.equal(stats.oscillators, 0, "sin audio activado no se crea nada");
    await a.enable();
    assert.equal(stats.contexts, 1);
    assert.ok(stats.oscillators > 0, "el precalentamiento hizo sonar el instrumento");
    assert.equal(a.enabled, true);
  });

  it("la precarga es única: repetir la misma canción/pistas no vuelve a calentar", async () => {
    const a = new SongAudio();
    a.setUserPrograms([0]);
    a.setBacking([piano(1)]);
    await a.enable();
    const after = stats.oscillators;
    a.setUserPrograms([0]);
    a.setBacking([piano(1), piano(2)]);
    a.setBacking([piano(3)]);
    assert.equal(stats.oscillators, after);
  });

  it("un instrumento nuevo (otra familia) o la batería se calienta una sola vez", async () => {
    const a = new SongAudio();
    await a.enable();
    const base = stats.oscillators;
    a.setBacking([{ ...piano(1), program: 40 }]); // cuerdas
    const withStrings = stats.oscillators;
    assert.ok(withStrings > base);
    a.setBacking([{ ...piano(1), program: 41 }]); // mismo timbre
    assert.equal(stats.oscillators, withStrings);
    a.setBacking([drum]);
    const withDrums = stats.oscillators;
    assert.ok(withDrums > withStrings);
    a.setBacking([drum]);
    assert.equal(stats.oscillators, withDrums);
  });

  it("desactivar y volver a activar reutiliza el mismo contexto y no recalienta", async () => {
    const a = new SongAudio();
    a.setBacking([piano(1)]);
    await a.enable();
    const osc = stats.oscillators;
    a.disable();
    await a.enable();
    assert.equal(stats.contexts, 1);
    assert.equal(stats.oscillators, osc);
  });

  it("desactivar silencia, ignora notas del usuario y suspende el contexto tras el fundido", async () => {
    const a = new SongAudio();
    await a.enable();
    a.playUser(piano(0));
    const played = stats.oscillators;
    a.disable();
    assert.ok(stats.stops > 0, "las voces se detienen");
    a.playUser(piano(0));
    assert.equal(stats.oscillators, played, "con el audio apagado playUser no crea voces");
    await sleep(350);
    assert.equal(stats.suspends, 1);
  });

  it("si se reactiva antes del fundido, el contexto no se suspende", async () => {
    const a = new SongAudio();
    await a.enable();
    a.disable();
    await a.enable();
    await sleep(350);
    assert.equal(stats.suspends, 0);
    assert.equal(a.enabled, true);
  });

  it("desactivar mientras enable() espera el permiso del navegador no lo deja activo", async () => {
    let release!: () => void;
    resumeGate = new Promise<void>((r) => (release = r));
    const a = new SongAudio();
    const pending = a.enable();
    a.disable();
    release();
    await pending;
    assert.equal(a.enabled, false);
  });

  it("tick no programa nada con el audio apagado y sí cuando está encendido", async () => {
    const a = new SongAudio();
    a.setBacking([piano(1)]);
    a.tick("running", 0.95, 5);
    assert.equal(stats.oscillators, 0);
    await a.enable();
    const warm = stats.oscillators;
    a.tick("running", 0.95, 5);
    assert.ok(stats.oscillators > warm, "la nota de acompañamiento se programó");
  });
});

// ---- piano de muestras integrado ----

describe("SongAudio: piano de muestras", () => {
  const g = globalThis as unknown as { AudioContext?: unknown };
  let original: unknown;
  beforeEach(() => {
    original = g.AudioContext;
    g.AudioContext = FakeAudioContext;
    for (const k of Object.keys(stats) as Array<keyof typeof stats>) {
      if (k === "rates") stats.rates = [];
      else stats[k] = 0;
    }
    resumeGate = null;
  });
  afterEach(() => {
    g.AudioContext = original;
  });

  const okResponse = { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Response;
  const flush = () => sleep(10);

  function make(fetchFn: (u: string) => Promise<Response> = async () => okResponse) {
    const states: string[] = [];
    let fetches = 0;
    const a = new SongAudio({
      pianoBaseUrl: "/samples/",
      fetchFn: async (u) => (fetches++, fetchFn(u)),
      onPianoState: (s) => states.push(s),
    });
    return { a, states, fetches: () => fetches };
  }

  it("Escuchar y el acompañamiento conservan la intensidad MIDI al programar cada nota", async () => {
    const audio = new SongAudio({
      pianoBaseUrl: "/samples/", pianoBank: "expressive",
      fetchFn: async url => new Response(url),
    });
    audio.setBacking([20, 50, 85, 120].map((v, index) => ({ ...piano(index), velocity: v / 127 })));
    await audio.enable();
    await flush();
    assert.equal(audio.pianoState, "ready");
    for (const ceiling of [null, 4]) {
      playedSamples.length = 0;
      audio.seek(0);
      for (let i = 0; i < 4; i++) audio.tick("running", i, ceiling, 0.75);
      assert.deepEqual(playedSamples, [1, 6, 11, 15].map(layer => `/samples/salamander/expressive-v1/C4v${layer}.mp3`));
    }
    audio.disable();
  });

  it("la bienvenida comparte el banco seleccionado y el contexto sin activar el acompañamiento", async () => {
    const a = new SongAudio({ pianoBaseUrl: "/samples/", fetchFn: async url => new Response(url) });
    a.preview(60);
    assert.ok(stats.oscillators > 0, "la primera pulsación no espera a la red");
    await flush();
    playedSamples.length = 0;
    a.preview(60);
    a.setPianoBank("expressive");
    await flush();
    a.preview(60);
    assert.equal(a.enabled, false);
    assert.deepEqual(playedSamples, ["/samples/salamander/C4.mp3", "/samples/salamander/expressive-v1/C4v11.mp3"]);
    a.stopPreview();
    const before = stats.sources;
    a.playUser(piano(0));
    assert.equal(stats.sources, before);
    await a.enable();
    assert.equal(stats.contexts, 1);
    a.disable();
  });

  it("una nota adaptada admite las cuatro intensidades sin modificar el archivo ni consultar la red al tocar", async () => {
    let downloads = 0;
    const a = new SongAudio({
      pianoBaseUrl: "/samples/", pianoBank: "expressive",
      fetchFn: async url => { downloads++; return new Response(url); },
    });
    const adapted = Object.freeze({ ...piano(0), midi: 36, originalMidi: 24, velocity: 0.5 });
    a.setBacking([], [adapted]);
    await a.enable();
    await flush();
    playedSamples.length = 0;
    for (const v of [1, 50, 85, 127]) a.playUser({ ...adapted, velocity: v / 127 });
    assert.deepEqual(playedSamples, [1, 6, 11, 15].map(layer => `/samples/salamander/expressive-v1/C2v${layer}.mp3`));
    assert.equal(downloads, 4);
    assert.equal(adapted.velocity, 0.5);
    a.disable();
  });

  it("alternar bancos no corta voces ni reinicia o duplica el acompañamiento", async () => {
    const a = new SongAudio({
      pianoBaseUrl: "/samples/",
      fetchFn: async url => new Response(url),
    });
    a.setBacking([piano(0), piano(1), piano(2)]);
    await a.enable();
    await flush();
    playedSamples.length = 0;
    a.tick("running", 0, null);
    const stops = stats.stops;
    a.setPianoBank("expressive");
    await flush();
    a.tick("running", 0.01, null);
    assert.equal(stats.stops, stops);
    a.tick("running", 1, null);
    a.setPianoBank("light");
    a.tick("running", 2, null);
    assert.deepEqual(playedSamples, ["/samples/salamander/C4.mp3", "/samples/salamander/expressive-v1/C4v11.mp3", "/samples/salamander/C4.mp3"]);
    assert.equal(stats.contexts, 1);
    a.disable();
  });

  it("sin pianoBaseUrl no se descarga nada y el piano usa el sintetizador", async () => {
    const a = new SongAudio();
    await a.enable();
    a.playUser(piano(0));
    assert.equal(a.pianoState, "idle");
    assert.equal(stats.samples, 0);
  });

  it("soltar dos veces, cambiar de canal y volver a pisar el pedal no relanza la caída", async () => {
    const { a } = make();
    await a.enable();
    await flush();
    const count = stats.stops;
    a.setSustain(0, true);
    a.playUser(piano(0), 0);
    a.playUser(piano(0), 3);
    a.releaseKey(0, 60);
    a.releaseKey(3, 60);
    assert.equal(stats.stops, count + 1);
    a.playUser(piano(0), 0);
    a.setSustain(0, false);
    a.setSustain(0, true);
    a.setSustain(0, false);
    assert.equal(stats.stops, count + 2);
    a.releaseKey(0, 60);
    a.releaseKey(0, 60);
    assert.equal(stats.stops, count + 3);
    a.disable();
  });

  it("el sintetizador de respaldo espera el Note Off, incluso sin acompañamiento", async () => {
    const audio = new SongAudio();
    await audio.enable();
    audio.playUser(piano(0), 0);
    const count = stats.sources;
    assert.ok(count > 0);
    assert.equal(stats.stops, 0);
    audio.setSustain(0, true);
    audio.releaseKey(0, 60);
    audio.tick("waiting", 4, 4);
    assert.equal(stats.stops, 0);
    audio.tick("paused", 4, null);
    assert.equal(stats.stops, count);
    audio.setSustain(0, false);
    assert.equal(stats.stops, count);
    audio.disable();
  });

  it("pausar cancela un ataque pendiente antes de que empiece a sonar", async () => {
    const { a } = make();
    a.setBacking([piano(0.05)]);
    await a.enable();
    await flush();
    a.seek(0);
    stopTimes.length = 0;
    a.tick("running", 0, null);
    a.tick("paused", 0, null);
    assert.equal(stopTimes.length, 2);
    assert.ok(stopTimes[0] > 0.05);
    assert.equal(stopTimes[1], 0);
    a.disable();
  });

  it("al repetir A–B corta el pedal anterior y vuelve a programar la duración a la velocidad elegida", async () => {
    const { a } = make();
    a.setBacking([{ ...piano(1), duration: 0.8 }]);
    await a.enable();
    await flush();
    a.seek(1); // El contexto simulado no emite «ended» para las voces de precalentamiento.
    stopTimes.length = 0;
    a.tick("running", 1, 1, 0.5);
    const first = stopTimes[0];
    assert.ok(Math.abs(first - 1.9) < 1e-6); // 0,8 / 0,5 más caída
    a.playUser(piano(1), 0);
    a.setSustain(0, true);
    a.releaseKey(0, 60);
    a.seek(1);
    assert.equal(stopTimes.length, 3);
    assert.ok(stopTimes.slice(1).every(t => t < 0.2));
    a.tick("running", 1, 1, 0.5);
    assert.equal(stopTimes[3], first);
    a.disable();
  });

  it("un arpegio con pedal limita las voces y el cambio de canción retira las restantes", async () => {
    const { a } = make();
    await a.enable();
    await flush();
    const initial = stats.stops;
    a.setSustain(1, true);
    for (let i = 0; i < 80; i++) {
      a.playUser(piano(0), 1);
      a.releaseKey(1, 60);
    }
    assert.equal(stats.stops - initial, 16);
    a.setBacking([]);
    assert.equal(stats.stops - initial, 80);
    a.setSustain(1, false);
    assert.equal(stats.stops - initial, 80);
    a.disable();
  });

  it("CC64 no sostiene la percusión ni afecta a las notas programadas", async () => {
    const { a } = make();
    await a.enable();
    await flush();
    a.setSustain(2, true);
    const before = stats.stops;
    a.playUser(drum, 2);
    a.playUser(piano(0));
    assert.ok(stats.stops > before + 1);
    const scheduled = stats.stops;
    a.releaseKey(2, drum.midi);
    a.setSustain(2, false);
    a.disconnectInput();
    assert.equal(stats.stops, scheduled);
    a.disable();
  });

  it("el audio se activa sin esperar a las muestras; el piano suena sintetizado hasta que están listas", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { a, states } = make(async () => (await gate, okResponse));
    await a.enable(); // no se queda esperando la descarga
    assert.equal(a.enabled, true);
    assert.equal(a.pianoState, "loading");
    const osc = stats.oscillators;
    a.playUser(piano(0));
    assert.ok(stats.oscillators > osc, "mientras carga usa el sintetizador");
    assert.equal(stats.samples, 0);
    release();
    await flush();
    assert.equal(a.pianoState, "ready");
    assert.deepEqual(states, ["loading", "ready"]);
  });

  it("con las muestras listas, el piano usa muestras (con el cambio de tono correcto) y no osciladores", async () => {
    const { a } = make();
    await a.enable();
    await flush();
    const osc = stats.oscillators;
    a.playUser({ ...piano(0), midi: 60 }); // C4: muestra propia
    a.playUser({ ...piano(0), midi: 61 }); // C#4: un semitono más agudo que C4
    assert.equal(stats.oscillators, osc);
    assert.ok(stats.samples >= 2);
    const last2 = stats.rates.slice(-2);
    assert.equal(last2[0], 1);
    assert.ok(Math.abs(last2[1]! - 2 ** (1 / 12)) < 1e-9);
  });

  it("los demás instrumentos siguen sintetizados aunque el piano esté cargado", async () => {
    const { a } = make();
    await a.enable();
    await flush();
    const samples = stats.samples;
    const osc = stats.oscillators;
    a.playUser({ ...piano(0), program: 40 });
    assert.equal(stats.samples, samples);
    assert.ok(stats.oscillators > osc);
  });

  it("si la descarga falla, el audio sigue funcionando con el sintetizador y se avisa", async () => {
    const { a, states } = make(async () => ({ ok: false, status: 404 }) as Response);
    await a.enable();
    await flush();
    assert.equal(a.pianoState, "error");
    assert.equal(states.at(-1), "error");
    const osc = stats.oscillators;
    a.playUser(piano(0));
    assert.ok(stats.oscillators > osc);
    assert.equal(a.enabled, true);
  });

  it("desactivar y reactivar no vuelve a descargar; tras un error, reactivar reintenta", async () => {
    const ok = make();
    await ok.a.enable();
    await flush();
    const n = ok.fetches();
    ok.a.disable();
    await ok.a.enable();
    await flush();
    assert.equal(ok.fetches(), n);

    let fail = true;
    const retry = make(async () => (fail ? ({ ok: false, status: 500 } as Response) : okResponse));
    await retry.a.enable();
    await flush();
    assert.equal(retry.a.pianoState, "error");
    fail = false;
    retry.a.disable();
    await retry.a.enable();
    await flush();
    assert.equal(retry.a.pianoState, "ready");
  });

  it("desactivar detiene las voces de muestras y no deja sonar nada más", async () => {
    const { a } = make();
    await a.enable();
    await flush();
    a.playUser(piano(0));
    a.setBacking([{ ...piano(1), midi: 48 }]);
    a.tick("running", 0.95, 5); // programa la nota de acompañamiento (muestra)
    const stops = stats.stops;
    a.disable();
    assert.ok(stats.stops > stops, "stopAll detiene las voces de muestra");
    const samples = stats.samples;
    a.playUser(piano(0));
    assert.equal(stats.samples, samples, "con el audio apagado no suena nada");
  });

  it("pausar silencia las notas de muestra y al reanudar no se pierden ni repiten", async () => {
    const { a } = make();
    await a.enable();
    await flush();
    a.setBacking([{ ...piano(1), midi: 48 }, { ...piano(2), midi: 50 }]);
    await flush(); // La nueva pista prepara sus propias alturas bajo demanda.
    a.tick("running", 0.95, 5);
    const first = stats.samples;
    const stops = stats.stops;
    a.tick("paused", 0.97, null);
    assert.ok(stats.stops > stops, "la pausa detiene lo programado");
    a.tick("running", 0.97, 5);
    assert.equal(stats.samples, first + 1, "la nota que no llegó a sonar se reprograma una sola vez");
  });
});
