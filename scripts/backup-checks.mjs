// Se ejecuta dentro del perfil temporal de verify-pwa, con el servidor apagado.
export async function backupChecks() {
  const results = [];
  const el = id => document.getElementById(id);
  const click = id => el(id).click();
  const status = () => el("libraryStatus").textContent;
  const check = (ok, title) => {
    if (!ok) throw new Error(title + " · " + status());
    results.push(title);
  };
  async function until(condition) {
    for (let n = 0; n < 150; n++) {
      if (condition()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error("Tiempo agotado: " + condition + " · " + status());
  }
  const anchor = HTMLAnchorElement.prototype;
  const storage = Storage.prototype;
  const original = { click: anchor.click, confirm: window.confirm, set: storage.setItem, key: storage.key };
  let download;
  anchor.click = function () { download = fetch(this.href).then(r => r.json()); };
  window.confirm = () => true;
  const read = async () => {
    download = null;
    click("exportBackup");
    await until(() => download);
    return download;
  };
  const choose = async data => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(data)], "respaldo.json"));
    el("backupFile").files = transfer.files;
    el("backupFile").dispatchEvent(new Event("change"));
    await until(() => !el("backupPreview").hidden || !status().includes("Cargando"));
  };
  const remove = async id => {
    el("songData").value = id;
    click("deleteSongData");
    await until(() => status().includes("Se borraron"));
  };
  const demo = "demo-1";
  const legacy = "midicoach:fingering:v1:" + demo;
  const finger = "midicoach:fingering:v2:" + demo;
  const point = "midicoach:resume:v1:" + demo;
  try {
    localStorage.setItem(legacy, '{"0:0":{"hand":"right","finger":5}}');
    click("libraryBtn");
    click("dataBtn");
    await until(() => !el("dataPanel").hidden);
    const copy = await read();
    check(copy.songs.length === 1 && copy.points.some(p => p.id === demo) &&
      JSON.parse(copy.fingers[0].value).manual["0:0"].finger === 5, "El respaldo incluye MIDI, continuación y digitación antigua");
    const song = copy.songs[0];
    const savedProgress = copy.points.find(p => p.id === demo).value.progress;
    check(savedProgress.elapsedMs > 0 && savedProgress.range.lo === 36 && !copy.sessions.length,
      "El punto conserva el tiempo de práctica y Escuchar no crea sesiones");
    for (const item of copy.points) {
      delete item.value.progress;
      delete item.value.report.groupErrors;
    }
    copy.sessions.push({ id: "test-1", songId: song.id, name: "local", scope: "song", date: 10,
      completed: 1, wrong: 0, timeouts: 0, laps: 1 });
    await remove(demo);
    check(!localStorage.getItem(legacy) && !localStorage.getItem(point) &&
      el("songData").value === song.id, "Borrar los datos de una canción conserva la otra");
    await remove(song.id);
    await choose({ ...copy, version: 77 });
    check(el("backupPreview").hidden && status().includes("versión"), "Una versión desconocida no modifica la biblioteca");
    await choose(copy);
    check(!el("backupPreview").hidden && !localStorage.getItem(point), "La vista previa no escribe datos");
    storage.setItem = function (key, value) {
      if (key === point) throw new DOMException("Sin espacio", "QuotaExceededError");
      original.set.call(this, key, value);
    };
    click("applyBackup");
    await until(() => status().includes("Falta espacio"));
    storage.setItem = original.set;
    click("cancelBackup");
    await until(() => !el("dataPanel").hidden);
    check(el("exportBackup").disabled && !localStorage.getItem(finger), "La falta de espacio revierte MIDI, historial y digitación");
    await choose(copy);
    click("applyBackup");
    await until(() => status().includes("Respaldo combinado"));
    const restored = await read();
    check(restored.songs[0].data === song.data && restored.sessions[0].id === "test-1" &&
      restored.fingers[0].value === copy.fingers[0].value && !el("resumePrompt").hidden,
      "Se restaura el respaldo completo y se ofrece continuar en la canción abierta");
    await choose(copy);
    check(el("applyBackup").disabled && el("replaceLabel").hidden, "Importar el mismo respaldo no duplica sesiones");
    click("cancelBackup");
    await until(() => !el("dataPanel").hidden);
    copy.sessions[0].wrong = 2;
    await choose(copy);
    check(!el("replaceBackup").checked && el("applyBackup").disabled &&
      el("conflictList").textContent.includes("local.mid"), "Los conflictos conservan la copia local por defecto");
    click("replaceBackup");
    click("applyBackup");
    await until(() => status().includes("Respaldo combinado"));
    check((await read()).sessions[0].wrong === 2, "Reemplazar solo cambia el resumen en conflicto");
    click("historyBtn");
    await until(() => !el("historyPanel").hidden);
    check(el("libraryList").textContent.includes("condiciones de práctica desconocidos") &&
      el("historySummary").textContent.includes("Tiempo efectivo desconocido"),
      "Los resúmenes antiguos conservan sus totales sin inventar tiempo ni condiciones");
    el("historyDays").value = "7";
    el("historyDays").dispatchEvent(new Event("change"));
    check(!el("libraryList").children.length && el("historySummary").textContent.includes("Sin sesiones"),
      "El periodo excluye las sesiones anteriores sin conexión");
    click("dataBtn");
    await until(() => !el("dataPanel").hidden);
    copy.sessions.push({ ...copy.sessions[0], id: "test-2", date: Date.now(), wrong: 1,
      progress: { ...savedProgress, input: "screen", elapsedMs: 12500, lapErrors: 1 },
      groupErrors: { complete: [{ time: 0, wrong: 1, timeouts: 0, rhythm: 0 }], partial: [] } });
    await choose(copy);
    click("applyBackup");
    await until(() => status().includes("Respaldo combinado"));
    const upgraded = await read();
    check(upgraded.sessions.length === 2 && !upgraded.sessions[0].progress &&
      upgraded.sessions[1].progress.elapsedMs === 12500 && upgraded.sessions[1].progress.input === "screen",
      "Se combinan respaldos antiguos y nuevos sin perder métricas");
    check(upgraded.sessions[1].groupErrors.complete[0].wrong === 1 && !upgraded.sessions[0].groupErrors,
      "El respaldo conserva los fallos por pasaje y distingue los registros antiguos sin detalle");
    await remove(song.id);
    const remaining = await read();
    check(!remaining.sessions.length && !remaining.songs.length && remaining.points.length &&
      el("keys").value === "61", "La limpieza por canción elimina sus sesiones y conserva el teclado de 61 teclas");
    storage.key = () => { throw new DOMException("Bloqueado", "SecurityError"); };
    click("dataBtn");
    await until(() => status().includes("permisos"));
    check(el("dataPanel").hidden, "El almacenamiento bloqueado se explica sin ofrecer un respaldo vacío");
  } finally {
    anchor.click = original.click;
    window.confirm = original.confirm;
    storage.setItem = original.set;
    storage.key = original.key;
    click("closeLibrary");
  }
  return results;
}
