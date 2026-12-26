// npm run verify:practice -- [archivo.mid]  (Node 22+, Edge o Chrome)
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { build, createServer, preview } from "vite";
import tone from "@tonejs/midi";
import { runPracticeChecks } from "./practice-checks.mjs";
import { runNavigationChecks } from "./navigation-checks.mjs";
import { runExpressionChecks } from "./expression-checks.mjs";
import { runEndurance } from "./endurance.mjs";

const browserPath = [
  process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
].find(path => path && existsSync(path));
if (!browserPath) throw new Error("Indica el ejecutable de Chrome o Edge en BROWSER_PATH.");

const expression = process.argv[2] === "--expression";
const navigation = process.argv[2] === "--navigation";
const mix = process.argv[2] === "--mix";
const endurance = process.argv[2] === "--endurance";
const seconds = Number(process.argv[5] ?? 120);
const bank = process.argv[3] ?? "light";
const cache = process.argv[4] ?? "empty";
if (endurance && (!["light", "expressive"].includes(bank) || !["empty", "full"].includes(cache)
  || !Number.isInteger(seconds) || seconds < 5 || seconds > 1800)) throw new Error("--endurance light|expressive empty|full 5..1800");
const midiPath = expression || mix || endurance || navigation ? undefined : process.argv[2];
const mixBundle = mix && await build({
  configFile: false, logLevel: "error",
  build: { write: false, lib: { entry: join(import.meta.dirname, "mix-checks.mjs"), formats: ["es"] } },
});
const fixture = new tone.Midi();
const pattern = [60, 64, 67, 72, 69, 65, 62, 57, 53, 48, 55, 59, 62, 67, 71, 74, 76, 72, 67, 64];
if (endurance) {
  const track = fixture.addTrack();
  for (let i = 0; i < seconds * 4; i++) {
    track.addNote({ midi: pattern[i % pattern.length], time: i / 4, duration: 0.24 });
  }
} else for (const [name, chords] of [
  ["Acordes graves", [[24, 28, 31], [31, 35, 38]]],
  ["Extremos", [[24], [36], [96], [108]]],
]) {
  const track = fixture.addTrack();
  track.name = name;
  chords.forEach((notes, i) => notes.forEach(midi => track.addNote({ midi, time: i * 0.6, duration: 0.4 })));
}
const midi = midiPath && await readFile(midiPath);
const exercise = new tone.Midi();
const piano = exercise.addTrack();
piano.addCC({ number: 64, time: 0.1, value: 1 });
piano.addCC({ number: 64, time: 1.8, value: 0 });
for (const [time, chord] of [[24, 28, 31], [24], [24], [24]].entries()) {
  for (const note of chord) piano.addNote({ midi: note, time, duration: 0.4, velocity: 50 / 127 });
}
// La segunda pista comparte el canal del pedal y empieza en A, después del CC64.
const loop = new tone.Midi(exercise.toArray());
loop.addTrack().addNote({ midi: 72, time: 1, duration: 0.25, velocity: 50 / 127 });
const inventory = expression && JSON.parse(await readFile(new URL("../src/audio/expressive.json", import.meta.url), "utf8")).samples;
const route = "/__practice-" + randomUUID();
const profile = await mkdtemp(join(tmpdir(), "midicoach-practice-"));
let server, browser, timeout, focus, foreground;
let result;
const report = new Promise(resolve => { result = resolve; });
try {
  // La entrada de Partitura se habilita únicamente con el servidor de desarrollo.
  const serve = navigation ? createServer : preview;
  server = await serve({
    root: join(import.meta.dirname, ".."), configFile: false,
    server: { host: "127.0.0.1", port: 0, open: false, hmr: false },
    preview: { host: "127.0.0.1", port: 0, open: false },
    plugins: [{
      name: "practice-checks",
      [navigation ? "configureServer" : "configurePreviewServer"](app) {
        app.middlewares.use((req, res, next) => {
          if (mix && req.url === route + "/mix.js") {
            res.setHeader("Content-Type", "text/javascript");
            return res.end(mixBundle[0].output[0].code);
          }
          if (mix && req.method === "POST" && req.url.startsWith(route + "/audio/")) {
            const name = req.url.slice((route + "/audio/").length);
            if (!/^(seco|resonancia|sala|ambos)\.wav$/.test(name)) return res.end();
            const chunks = [];
            req.on("data", chunk => chunks.push(chunk));
            req.on("end", async () => {
              try {
                await mkdir("comparacion.local", { recursive: true });
                await writeFile(join("comparacion.local", name), Buffer.concat(chunks));
              } catch { res.statusCode = 500; }
              res.end();
            });
            return;
          }
          if (req.url === route + "/range") return res.end(expression ? exercise.toArray() : fixture.toArray());
          if (expression && req.url === route + "/loop") return res.end(loop.toArray());
          if (req.url === route + "/song" && midi) return res.end(midi);
          if (req.url === route + "/result" && req.method === "POST") {
            let body = "";
            req.setEncoding("utf8");
            req.on("data", part => { body += part; });
            req.on("end", () => { res.end(); result(body); });
            return;
          }
          if (req.url !== route) return next();
          console.log("Navegador conectado. Ejecutando pruebas de práctica.");
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          if (endurance) return res.end(`<!doctype html><iframe src="/?piano=${bank}" style="width:100%;height:85vh"></iframe>
            <script>window.onload = async () => {
              const log = [];
              try { await (${runEndurance})(document.querySelector("iframe"), ${JSON.stringify({ bank, cache, seconds, pattern })}, log); }
              catch (error) { log.push("FALLO " + error.message + " " + error.stack); }
              await fetch(location.pathname + "/result", {method:"POST", body:JSON.stringify(log)});
            };</script>`);
          if (mix) return res.end(`<!doctype html><script type="module">
            const log = [];
            try {
              const { compare } = await import(location.pathname + "/mix.js");
              await compare(log);
            } catch (e) { log.push("FALLO " + e.message + " " + e.stack); }
            await fetch(location.pathname + "/result", {method:"POST", body:JSON.stringify(log)});
          </script>`);
          // El MIDI opcional se sirve únicamente en este origen local y durante la prueba.
          const name = JSON.stringify(midiPath ? basename(midiPath) : null).replaceAll("<", "\\u003c");
          const query = process.env.MIDICOACH_PIANO === "expressive" ? "?piano=expresivo" : "";
          res.end(`<!doctype html><iframe src="/${query}" style="width:100%;height:85vh"></iframe>
            <script>window.onload = async () => {
              const log = [];
              try { await (${navigation ? runNavigationChecks : expression ? runExpressionChecks : runPracticeChecks})(document.querySelector("iframe"), ${expression ? JSON.stringify(inventory) : name}, log); }
              catch (error) { log.push("FALLO " + error.message); }
              await fetch(location.pathname + "/result", {method:"POST", body:JSON.stringify(log)});
            };</script>`);
        });
      },
    }],
  });
  if (navigation) await server.listen();
  const port = server.httpServer.address().port;
  const page = `http://127.0.0.1:${port}${route}`;
  browser = spawn(browserPath, ["--headless=new", "--no-first-run", "--disable-gpu", "--in-process-gpu",
    "--remote-debugging-port=0",
    "--autoplay-policy=no-user-gesture-required",
    ...(process.env.MIDICOACH_ISOLATED_RUNNER === "1" ? ["--no-sandbox"] : []),
    // Algunas versiones de Edge salen sin navegar al usar --app en modo headless.
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
    `--user-data-dir=${profile}`, page], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  let diagnostics = "";
  browser.stderr.on("data", chunk => { diagnostics = (diagnostics + chunk).slice(-2048); });
  // Edge puede abrir otra pestaña en perfiles nuevos y suspender requestAnimationFrame.
  // Mantener delante solo nuestra página de prueba, igual que en verify-pwa.
  const deadline = Date.now() + 15000;
  while (!focus && browser.exitCode === null && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 150));
    const portFile = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    const debug = parseInt(portFile, 10);
    if (!debug) continue;
    const tabs = await fetch(`http://127.0.0.1:${debug}/json/list`).then(r => r.json()).catch(() => []);
    const tab = tabs.find(t => t.type === "page" && t.url === page);
    if (tab) focus = new WebSocket(tab.webSocketDebuggerUrl);
  }
  if (!focus) throw new Error("No se encontró la página de prueba. " + diagnostics);
  let id = 0;
  const command = (method, params = {}) => {
    if (focus.readyState === WebSocket.OPEN) focus.send(JSON.stringify({ id: ++id, method, params }));
  };
  focus.onopen = () => {
    command("Emulation.setFocusEmulationEnabled", { enabled: true });
    command("Page.bringToFront");
    foreground = setInterval(() => command("Page.bringToFront"), 500);
  };
  const body = await Promise.race([
    report,
    new Promise((_, reject) => {
      browser.once("error", reject);
      browser.once("exit", code => reject(new Error("El navegador se cerró antes de terminar: " + code + "\n" + diagnostics)));
      const limit = endurance ? seconds * 1.5 + 90 : 90;
      timeout = setTimeout(() => reject(new Error("El navegador no entregó resultados en " + limit + " segundos.\n" + diagnostics)), limit * 1000);
    }),
  ]);
  const checks = JSON.parse(body);
  const failed = !checks.length || checks.some(line => line.startsWith("FALLO"));
  for (const line of checks) {
    if (failed || process.env.MIDICOACH_TRACE_MIC === "1" || !line.startsWith("MUESTRA ")) console.log(line);
  }
  if (failed) process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  clearInterval(foreground);
  focus?.close();
  browser?.kill();
  await server?.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    .catch(() => console.warn("El navegador retuvo su perfil temporal:", profile));
}
