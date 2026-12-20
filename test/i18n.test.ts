import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, it } from "node:test";
import { english } from "../src/english";
import { locale, msg, noteCount, readLanguage, setLanguage, songTitle } from "../src/i18n";
import { noteName } from "../src/noteNames";
import { practiceKey, sessionDetails } from "../src/history";
import type { Session } from "../src/libraryStore";

afterEach(() => { setLanguage("es"); });

it("cubre el texto estático, los avisos accesibles y la ayuda en el catálogo", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const unchanged = new Set(["MIDICoach", "Español", "English", "Audio", ".mid", ".midi",
    "localhost", "Salamander Grand Piano V3", "archive.org"]);
  const labels = [...html.matchAll(/(?:title|aria-label|placeholder|alt)="([^"]+)"/g)].map(m => m[1]);
  const texts = html.split(/<[^>]+>/);
  for (const raw of [...texts, ...labels]) {
    const key = raw.replaceAll("&nbsp;", " ").trim().replace(/\s+/g, " ");
    if (/[a-záéíóúñ]/i.test(key) && !unchanged.has(key)) {
      assert.ok(Object.hasOwn(english, key), key);
    }
  }
});

it("conserva los argumentos de todos los mensajes y no interpreta texto del usuario", () => {
  const args = (line: string) => line.match(/\{\d+\}/g)?.sort() ?? [];
  for (const [key, value] of Object.entries(english)) {
    assert.deepEqual(args(key), args(value), key);
  }
  setLanguage("en");
  assert.equal(msg("Cargado: {0}.", "Ajustes {1} $&"), "Loaded: Ajustes {1} $&.");
  assert.equal(songTitle("midi-1", "Himno a la alegría (prueba)"), "Himno a la alegría (prueba)");
});

it("cambia notas y plurales en ambas direcciones", () => {
  assert.equal(noteName(61), "Do#4");
  assert.equal(noteCount(1), "1 nota");
  setLanguage("en");
  assert.equal(noteName(61), "C#4");
  assert.equal(noteCount(1), "1 note");
  assert.equal(noteCount(1200), "1,200 notes");
  setLanguage("es");
  assert.equal(noteCount(2), "2 notas");
});

it("traduce el historial sin cambiar las condiciones de comparación", () => {
  const session: Session = {
    id: "1", songId: "demo-1", name: "Ajustes", date: 0, scope: "repeat",
    completed: 2, wrong: 0, timeouts: 0, laps: 1,
    progress: { elapsedMs: 1550, lapErrors: 0, mode: "self", tracks: [0], input: "screen",
      section: { from: 1.25, to: 2 }, range: { lo: 36, hi: 96 }, rate: 0.75, tolerance: null, countIn: false },
  };
  const key = practiceKey(session);
  assert.match(sessionDetails(session), /1,25–2 s · Pista 1 · 75 % · Teclado en pantalla/);
  setLanguage("en");
  assert.match(sessionDetails(session), /1\.25–2 s · Track 1 · 75% · On-screen keyboard/);
  assert.equal(practiceKey(session), key);
});

it("con almacenamiento bloqueado empieza en español y permite cambiar durante la sesión", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
    assert.equal(readLanguage(), "es");
    assert.equal(setLanguage("en", true), false);
    assert.equal(locale(), "en-US");
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
