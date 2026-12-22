import { it } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import { banks, PianoSampler, upcoming } from "../src/audio/pianoSampler";
import { PianoFiles, cacheNames } from "../src/audio/pianoFiles";

const base = "https://example.test/app/samples/";
const light = banks.light.find(s => s.midi === 60)!;
const strong = banks.expressive.find(s => s.midi === 60 && s.layer === 15)!;
const soft = banks.expressive.find(s => s.midi === 60 && s.layer === 1)!;
function fixture() {
  const saved = new Map<string, Response>();
  const requests: string[] = [];
  const config = { quota: false, interrupt: false };
  const storage = {
    async keys() { return [...new Set([...saved.keys()].map(k => k.split(":")[0]))]; },
    async open(name: string) {
      const key = (url: string) => name + ":" + url;
      return {
        async match(url: string) { return saved.get(key(url))?.clone(); },
        async keys() {
          return [...saved.keys()].filter(k => k.startsWith(name + ":")).map(k => ({ url: k.slice(name.length + 1) }));
        },
        async delete(url: string) { return saved.delete(key(url)); },
        async put(url: string, response: Response) {
          if (config.quota) throw new DOMException("full", "QuotaExceededError");
          saved.set(key(url), response);
        },
      };
    },
  } as unknown as CacheStorage;
  const files = new PianoFiles(base, storage, async url => {
    requests.push(String(url));
    if (config.interrupt && requests.length > 3) throw new Error("offline");
    const spec = [...banks.light, ...banks.expressive].find(s => base + s.path === url)!;
    return new Response(new ArrayBuffer(spec.bytes));
  });
  return { files, requests, config, saved, storage };
}

it("los tamaños mostrados corresponden a los archivos de ambos bancos", () => {
  for (const file of [...banks.light, ...banks.expressive]) {
    assert.equal(statSync(join(import.meta.dirname, "../public/samples", file.path)).size, file.bytes);
  }
});

it("comparte solicitudes, mide solo la red y recupera el inventario después de cerrar", async () => {
  const { files, storage, requests } = fixture();
  await Promise.all([files.read(soft), files.read(soft)]);
  assert.equal(requests.length, 1);
  assert.equal(files.info.expressive.downloaded, soft.bytes);
  const reopened = new PianoFiles(base, storage, async () => { throw new Error("offline"); });
  await reopened.inspect("expressive");
  assert.equal(reopened.info.expressive.saved.size, 1);
  assert.equal((await reopened.read(soft)).byteLength, soft.bytes);
  assert.equal(reopened.info.expressive.downloaded, 0);
});

it("una descarga interrumpida reintenta solo los archivos ausentes y se borra por banco", async () => {
  const { files, requests, config, saved } = fixture();
  config.interrupt = true;
  await files.prepare("light");
  assert.equal(files.info.light.state, "incomplete");
  assert.equal(files.info.light.saved.size, 3);
  config.interrupt = false;
  const count = requests.length;
  await files.prepare("light");
  assert.equal(requests.length - count, 27);
  assert.equal(files.info.light.saved.size, 30);
  await files.read(soft);
  await files.remove("light");
  assert.deepEqual([...saved.keys()], [cacheNames.expressive + ":" + base + soft.path]);
});

it("una cuota agotada conserva el audio recibido y las muestras anteriores", async () => {
  const { files, saved, config } = fixture();
  await files.read(soft);
  config.quota = true;
  assert.equal((await files.read(strong)).byteLength, strong.bytes);
  assert.equal(files.info.expressive.state, "storage");
  assert.equal(saved.size, 1);
  assert.equal((await files.read(soft)).byteLength, soft.bytes);
});

it("una actualización fallida conserva la versión anterior y respeta otras instalaciones", async () => {
  const { files, config, saved } = fixture();
  const old = "mipiano-samples-v0:";
  const local = old + base + "anterior.mp3";
  const other = old + base.replace("/app/", "/otra/") + "anterior.mp3";
  saved.set(local, new Response("local"));
  saved.set(other, new Response("otra"));
  await files.inspect("light");
  assert.equal(files.info.light.outdated, true);
  config.interrupt = true;
  await files.prepare("light");
  assert.ok(saved.has(local));
  assert.equal(files.info.light.state, "incomplete");
  config.interrupt = false;
  await files.prepare("light");
  assert.equal(files.info.light.saved.size, 30);
  assert.equal(files.info.light.outdated, false);
  assert.ok(!saved.has(local) && saved.has(other));
});

const ctx = {
  sampleRate: 48000,
  async decodeAudioData(data: ArrayBuffer) {
    return { length: 288000, numberOfChannels: 2, name: new TextDecoder().decode(data) };
  },
} as unknown as BaseAudioContext;

it("sin la capa preferida prioriza otra guardada para la misma altura y luego Ligero", async () => {
  for (const cached of [true, false]) {
    const sampler = new PianoSampler(ctx, {
      baseUrl: base, cached: file => cached && file === soft,
      read: async file => {
        if (file === strong) throw new Error("offline");
        return new TextEncoder().encode(file.path).buffer;
      },
    });
    await sampler.prepare("expressive", [{ time: 0, midi: 61, velocity: 1 }], 0);
    const sample = sampler.pick(61, 1)?.sample as unknown as { name: string };
    assert.equal(sample.name, cached ? soft.path : light.path);
  }
});

it("si falla el banco elegido se conserva el último disponible incluso al reabrir sin red", async () => {
  for (const reopen of [true, false]) {
    const sampler = new PianoSampler(ctx, {
      baseUrl: base,
      fallbackBank: reopen ? () => "expressive" : undefined,
      read: async file => {
        if (file.bank === "light") throw new Error("offline");
        return new TextEncoder().encode(file.path).buffer;
      },
    });
    const notes = [{ time: 0, midi: 61, velocity: 1 }];
    if (!reopen) await sampler.prepare("expressive", notes, 0);
    await sampler.prepare("light", notes, 0);
    assert.equal(sampler.state, "error");
    assert.ok((sampler.pick(61, 1)?.sample as unknown as { name: string }).name.includes("expressive-v1"));
    assert.equal(sampler.pick(61, 1)?.rate, 2 ** (1 / 12));
    await sampler.prepare("expressive", notes, 0);
    assert.equal(sampler.state, "ready");
  }
});

it("prioriza el destino de un salto, limita la concurrencia y acota la memoria", async () => {
  const notes = banks.expressive.map((s, time) => ({
    time, midi: s.midi, velocity: [20, 50, 85, 120][time % 4] / 127,
  }));
  assert.equal(upcoming("expressive", notes, 80, 48000)[0], banks.expressive[80]);
  let active = 0, max = 0;
  const sampler = new PianoSampler(ctx, {
    baseUrl: base,
    read: async file => {
      max = Math.max(max, ++active);
      await Promise.resolve();
      active--;
      return new TextEncoder().encode(file.path).buffer;
    },
  });
  for (const t of [0, 45, 80, 103, 0]) {
    await sampler.prepare("expressive", notes, t);
    assert.ok(sampler.memory <= 48 * 1024 ** 2);
    const sample = sampler.pick(notes[t].midi, notes[t].velocity)?.sample as unknown as { name: string };
    assert.equal(sample.name, banks.expressive[t].path);
  }
  assert.equal(max, 3);
});

it("prepara todas las capas del acorde en vivo y solo la escrita para el acompañamiento", () => {
  const chord = [36, 40, 43].map(midi => ({ time: 0, midi, live: true }));
  const notes = [...chord, { midi: 60, time: 0, velocity: 20 / 127 }];
  const plan = upcoming("expressive", notes, 0, 48000);
  assert.deepEqual(plan.slice(0, 4).map(file => file.midi), [36, 39, 42, 60]);
  for (const key of [36, 39, 42]) {
    assert.deepEqual(plan.filter(file => file.midi === key).map(file => file.path).sort(),
      banks.expressive.filter(file => file.midi === key).map(file => file.path).sort());
  }
  assert.deepEqual(plan.filter(file => file.midi === 60), [soft]);
  assert.equal(upcoming("light", notes, 0, 48000).length, 4);
});

it("un acorde grande conserva una toma por altura antes de completar las intensidades", () => {
  const notes = Array.from({ length: 9 }, (_, i) => ({ midi: 36 + i * 3, live: true, time: 0 }));
  const files = upcoming("expressive", notes, 0, 96000);
  assert.equal(new Set(files.map(s => s.midi)).size, 9);
  assert.ok(files.length * 96000 * 6 * 8 <= 48 * 1024 ** 2);
});
