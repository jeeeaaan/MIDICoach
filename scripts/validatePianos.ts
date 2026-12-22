import { readFileSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import type { PianoManifest, Recording } from "../src/audio/pianoCatalog";

const integer = (n: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && min <= n && n <= max;

export function validatePianos(pianos: readonly PianoManifest[], directory: string) {
  if (!pianos.length) throw new Error("Catálogo de pianos vacío");
  const root = realpathSync(directory);
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const p of pianos) {
    function check(ok: unknown, reason: string) {
      if (!ok) throw new Error("Piano " + p.id + " · " + reason);
    }
    check(typeof p.id === "string" && /^[a-z][a-z0-9-]*$/.test(p.id) && !ids.has(p.id), "identificador inválido o duplicado");
    ids.add(p.id);
    check(integer(p.version, 1), "versión inválida");
    check(Number.isFinite(p.gain) && p.gain > 0 && p.gain <= 1, "ganancia inválida");
    for (const field of [p.name, p.author, p.license, p.attribution, p.source, p.nameEn ?? p.name]) {
      check(typeof field === "string" && field.trim(), "faltan nombre o créditos");
    }
    check(URL.canParse(p.source) && new URL(p.source).protocol === "https:", "fuente inválida");
    check(Array.isArray(p.samples) && p.samples.length, "sin grabaciones");
    const rows = new Map<number, Recording[]>();
    let size = 0;
    for (const s of p.samples) {
      check(typeof s.path === "string" && /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.mp3$/i.test(s.path), "ruta inválida " + s.path);
      check(!paths.has(s.path.toLowerCase()), "ruta duplicada " + s.path);
      paths.add(s.path.toLowerCase());
      const file = realpathSync(join(root, s.path));
      check(file.startsWith(root + sep) && file === join(root, s.path) && statSync(file).isFile(),
        "la ruta real no coincide con " + s.path);
      const bytes = readFileSync(file);
      check(integer(s.bytes, 4) && bytes.length === s.bytes, "tamaño incorrecto " + s.path);
      check(bytes.toString("ascii", 0, 3) === "ID3" || (bytes.readUInt16BE() & 0xffe0) === 0xffe0, "cabecera MP3 inválida " + s.path);
      size += s.bytes;
      check(integer(s.midi, 0, 127) && integer(s.min, 1, 127) && integer(s.max, s.min, 127), "nota o intensidad inválida " + s.path);
      const row = rows.get(s.midi) ?? [];
      row.push(s);
      rows.set(s.midi, row);
    }
    check(size === p.bytes, "tamaño total incorrecto");
    for (const [midi, row] of rows) {
      let next = 1;
      const calibrated = row.some(s => s.anchor !== undefined || s.attackDb !== undefined);
      for (const s of row.sort((a, b) => a.min - b.min)) {
        check(next === s.min, "hueco o solapamiento en MIDI " + midi);
        if (calibrated) check(integer(s.anchor!, s.min, s.max) && Number.isFinite(s.attackDb), "calibración incompleta " + s.path);
        next = s.max + 1;
      }
      check(next === 128, "intensidades incompletas en MIDI " + midi);
    }
  }
}
