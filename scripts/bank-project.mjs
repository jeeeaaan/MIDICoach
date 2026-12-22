// Proyecto temporal para probar el registro sin incluir bancos ficticios en producción.
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";

export async function buildBankProject(root, dir) {
  for (const path of ["public", "src", "pwa", "index.html", "vite.config.ts", "tsconfig.json",
    "package.json", "scripts/validatePianos.ts"]) {
    cpSync(join(root, path), join(dir, path), { recursive: true });
  }
  const audio = join(dir, "src/audio");
  const original = JSON.parse(readFileSync(join(audio, "expressive.json"), "utf8"));
  const register = (id, name, recordings) => {
    const folder = join(dir, "public/samples", id);
    mkdirSync(folder);
    const samples = recordings.map(({ path, bytes, midi, min, max }, i) => {
      const target = id + "/take-" + i + ".mp3";
      copyFileSync(join(dir, "public/samples", path), join(dir, "public/samples", target));
      return { path: target, bytes, midi, min, max };
    });
    const manifest = { ...original, id, version: id === "stage" ? 2 : 1, name, nameEn: name,
      samples, bytes: samples.reduce((n, s) => n + s.bytes, 0) };
    writeFileSync(join(audio, id + ".json"), JSON.stringify(manifest));
    appendFileSync(join(audio, "catalog.ts"),
      `\nimport ${id} from "./${id}.json" with { type: "json" };\ncatalog.push(${id});\n`);
  };
  register("studio", "Studio", original.samples);
  const stage = [];
  for (const [midi, limits] of [[48, [55, 127]], [60, [127]], [72, [30, 99, 127]]]) {
    const row = original.samples.filter(s => s.midi === midi);
    limits.forEach((max, i) => stage.push({ ...row[i + 1], min: (limits[i - 1] ?? 0) + 1, max }));
  }
  register("stage", "Stage", stage.reverse());
  await build({ root: dir, logLevel: "error" });
}
