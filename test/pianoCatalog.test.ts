import { it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { validatePianos } from "../scripts/validatePianos";
import { indexPitches, isBank, manifests, pianos, type PianoManifest } from "../src/audio/pianoCatalog";

const dir = join(import.meta.dirname, "../public/samples");

it("valida las rutas, grabaciones y créditos del catálogo real", () => {
  validatePianos(pianos, dir);
  assert.ok(isBank("light") && isBank("expressive"));
  assert.ok(!isBank("constructor") && !isBank(null));
  assert.throws(() => validatePianos([], dir), /vacío/);
  assert.throws(() => validatePianos([pianos[0], pianos[0]], dir), /duplicado/);
});

it("rechaza manifiestos inconsistentes antes de compilar", () => {
  const invalid = (change: (p: PianoManifest) => void, why: RegExp) => {
    const p = structuredClone(manifests.expressive);
    change(p);
    assert.throws(() => validatePianos([p], dir), why);
  };
  invalid(p => p.id = "../piano", /identificador/);
  invalid(p => p.version = 0, /versión/);
  invalid(p => p.name = " ", /créditos/);
  invalid(p => p.author = "", /créditos/);
  invalid(p => p.license = "", /créditos/);
  invalid(p => p.attribution = "", /créditos/);
  invalid(p => p.source = "file:///test", /fuente/);
  invalid(p => p.gain = Infinity, /ganancia/);
  invalid(p => p.bytes++, /total/);
  invalid(p => p.samples[0].bytes++, /tamaño/);
  invalid(p => p.samples[0].midi = 128, /nota/);
  invalid(p => p.samples[0].path = "../a.mp3", /ruta/);
  invalid(p => p.samples[0].path = "inexistente.mp3", /ENOENT/);
  invalid(p => p.samples[1].path = p.samples[0].path, /duplicada/);
  invalid(p => p.samples[1].min++, /hueco/);
  invalid(p => p.samples[1].min--, /solapamiento/);
  invalid(p => p.samples[3].max--, /incompletas/);
  invalid(p => p.samples[1].anchor = 1, /calibración/);
  invalid(p => delete p.samples[1].attackDb, /calibración/);
});

it("indexa notas irregulares y distintas capas por tecla sin interpretar nombres", () => {
  const file = { bank: "studio", bytes: 1, min: 1, max: 127 };
  const rows = indexPitches([
    { ...file, path: "brass.mp3", midi: 75 },
    { ...file, path: "loud.mp3", midi: 58, min: 42 },
    { ...file, path: "low.mp3", midi: 40 },
    { ...file, path: "soft.mp3", midi: 58, max: 41 },
  ]);
  assert.equal(rows[49][0].path, "low.mp3");
  assert.deepEqual(rows[50].map(s => s.path), ["soft.mp3", "loud.mp3"]);
  assert.equal(rows[66], rows[58]);
  assert.equal(rows[67][0].path, "brass.mp3");
  assert.equal(rows[127], rows[75]);
});
