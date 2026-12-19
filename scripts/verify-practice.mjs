// npm run verify:practice -- [archivo.mid]  (Node 22+, Edge o Chrome)
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { preview } from "vite";
import tone from "@tonejs/midi";
import { runPracticeChecks } from "./practice-checks.mjs";

const browserPath = [
  process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
].find(path => path && existsSync(path));
if (!browserPath) throw new Error("Indica el ejecutable de Chrome o Edge en BROWSER_PATH.");

const midiPath = process.argv[2];
const fixture = new tone.Midi();
for (const [name, chords] of [
  ["Acordes graves", [[24, 28, 31], [31, 35, 38]]],
  ["Extremos", [[24], [36], [96], [108]]],
]) {
  const track = fixture.addTrack();
  track.name = name;
  chords.forEach((notes, i) => notes.forEach(midi => track.addNote({ midi, time: i * 0.6, duration: 0.4 })));
}
const midi = midiPath && await readFile(midiPath);
const route = "/__practice-" + randomUUID();
const profile = await mkdtemp(join(tmpdir(), "midicoach-practice-"));
let server, browser, timeout;
let result;
const report = new Promise(resolve => { result = resolve; });
try {
  server = await preview({
    root: join(import.meta.dirname, ".."), configFile: false,
    preview: { host: "127.0.0.1", port: 0, open: false },
    plugins: [{
      name: "practice-checks",
      configurePreviewServer(app) {
        app.middlewares.use((req, res, next) => {
          if (req.url === route + "/range") return res.end(fixture.toArray());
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
          // El MIDI opcional se sirve únicamente en este origen local y durante la prueba.
          const name = JSON.stringify(midiPath ? basename(midiPath) : null).replaceAll("<", "\\u003c");
          res.end(`<!doctype html><iframe src="/" style="width:100%;height:85vh"></iframe>
            <script>window.onload = async () => {
              const log = [];
              try { await (${runPracticeChecks})(document.querySelector("iframe"), ${name}, log); }
              catch (error) { log.push("FALLO " + error.message); }
              await fetch(location.pathname + "/result", {method:"POST", body:JSON.stringify(log)});
            };</script>`);
        });
      },
    }],
  });
  const port = server.httpServer.address().port;
  browser = spawn(browserPath, ["--headless=new", "--no-first-run", "--disable-gpu", "--in-process-gpu",
    "--autoplay-policy=no-user-gesture-required",
    ...(process.env.MIDICOACH_ISOLATED_RUNNER === "1" ? ["--no-sandbox"] : []),
    // Aislar la prueba de pestañas de inicio que pueden ocultarla y suspender el dibujo.
    `--user-data-dir=${profile}`, `--app=http://127.0.0.1:${port}${route}`], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  let diagnostics = "";
  browser.stderr.on("data", chunk => { diagnostics = (diagnostics + chunk).slice(-2048); });
  const body = await Promise.race([
    report,
    new Promise((_, reject) => {
      browser.once("error", reject);
      browser.once("exit", code => reject(new Error("El navegador se cerró antes de terminar: " + code + "\n" + diagnostics)));
      timeout = setTimeout(() => reject(new Error("El navegador no entregó resultados en 90 segundos.\n" + diagnostics)), 90000);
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
  browser?.kill();
  await server?.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    .catch(() => console.warn("El navegador retuvo su perfil temporal:", profile));
}
