import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { micNotice, type MicNotice } from "../src/micNotice";

describe("Aviso del micrófono", () => {
  const active: MicNotice = {
    state: "listening", feedback: "Falta Mi4", noisy: true, uncertain: true, stuck: true, outside: 2,
  };

  it("da prioridad a la conexión y oculta las pistas durante la calibración", () => {
    assert.match(micNotice({ ...active, state: "disconnected" }), /^Conecta el micrófono/);
    assert.match(micNotice({ ...active, state: "starting" }), /permiso/);
    assert.equal(micNotice({ ...active, state: "calibrating" }), "");
    assert.equal(micNotice({ ...active, state: "off" }), "");
  });

  it("muestra una sola pista y recupera la siguiente cuando desaparece la anterior", () => {
    const info = { ...active };
    assert.equal(micNotice(info), "Falta Mi4");
    info.feedback = "";
    assert.match(micNotice(info), /^Ruido continuo/);
    info.noisy = false;
    assert.match(micNotice(info), /^Señal incierta/);
    info.uncertain = false;
    assert.match(micNotice(info), /Nota por nota/);
    info.stuck = false;
    assert.match(micNotice(info), /2 pasajes/);
    info.outside = 0;
    assert.equal(micNotice(info), "");
  });
});
