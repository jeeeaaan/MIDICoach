import { it } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import expressive from "../src/audio/expressive.json";
import { banks, PianoSampler } from "../src/audio/pianoSampler";

const inventory = expressive.samples;
const SAMPLE_SPECS = banks.light.map(({ midi, path }) => ({ midi, name: path.split("/").at(-1)!.slice(0, -4) }));

it("incluye cuatro tomas distintas por cada altura de A0 a C8", () => {
  assert.equal(inventory.length, 120);
  assert.equal(new Set(inventory.map(s => s.path)).size, 120);
  for (const { midi, name } of SAMPLE_SPECS) {
    const row = inventory.filter(s => s.midi === midi);
    assert.deepEqual(row.map(s => s.layer), [1, 6, 11, 15]);
    for (const s of row) {
      assert.equal(s.path, `salamander/expressive-v1/${name}v${s.layer}.mp3`);
      assert.equal(statSync(join(import.meta.dirname, "../public/samples", s.path)).size, s.bytes);
      assert.ok(s.bytes > 5000 && Number.isFinite(s.attackDb));
    }
  }
});

function setup(missing = new Set<string>()) {
  const requested: string[] = [];
  const ctx = { decodeAudioData: async (data: ArrayBuffer) => new TextDecoder().decode(data) } as unknown as BaseAudioContext;
  const sampler = new PianoSampler(ctx, {
    baseUrl: "/expressive/", bank: "expressive",
    fetchFn: async url => {
      const name = url.split("/").at(-1)!;
      requested.push(name);
      return new Response(name, { status: missing.has(name) ? 404 : 200 });
    },
  });
  return { sampler, requested };
}

it("cambia de timbre en los límites y conserva la altura y la dinámica", async () => {
  const { sampler } = setup();
  await sampler.load();
  for (const [v, layer] of [[1,1],[20,1],[35,1],[36,6],[50,6],[67,6],[68,11],[85,11],[102,11],[103,15],[120,15],[127,15]]) {
    const note = sampler.pick(61, v / 127)!;
    assert.equal(note.sample, `C4v${layer}.mp3`);
    assert.equal(note.rate, 2 ** (1 / 12));
  }
  assert.equal(sampler.pick(62, 1)!.sample, "Ds4v15.mp3");
  for (const { midi, name } of SAMPLE_SPECS) {
    let previous = null;
    for (let v = 1; v <= 127; v++) {
      const note = sampler.pick(midi, v / 127)!;
      const spec = inventory.find(s => s.path.endsWith("/" + note.sample))!;
      const db = spec.attackDb + 20 * Math.log10(note.gain);
      assert.ok(previous === null || Math.abs(db - previous) < 1, `${name} velocidad ${v}`);
      previous = db;
    }
  }
});

it("conserva la altura si falta una capa y reintenta solo la que falta", async () => {
  const missing = new Set(["C4v6.mp3"]);
  const { sampler, requested } = setup(missing);
  await sampler.load();
  assert.equal(sampler.loaded, 119);
  assert.equal(sampler.pick(60, 50 / 127)!.sample, "C4v1.mp3");
  missing.clear();
  await sampler.load();
  assert.equal(requested.length, 121);
  assert.equal(sampler.pick(60, 50 / 127)!.sample, "C4v6.mp3");
});

it("permite usar la síntesis si solo quedan muestras lejanas", async () => {
  const { sampler } = setup(new Set(inventory.slice(4).map(s => s.path.split("/").at(-1)!)));
  await sampler.load();
  assert.equal(sampler.pick(60, 1), null);
  assert.equal(sampler.pick(21, 1)!.sample, "A0v15.mp3");
});
