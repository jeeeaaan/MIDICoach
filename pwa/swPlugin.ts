import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Plugin } from "vite";
import { buildServiceWorker, isPrecached } from "./buildSw.ts";
import type { PrecacheFile } from "./buildSw.ts";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/**
 * Escribe `sw.js` en la carpeta de salida cuando termina el build, con la lista de archivos
 * precacheados y una versión derivada de su contenido. No añade dependencias.
 */
export function serviceWorkerPlugin(templatePath: string): Plugin {
  return {
    name: "mi-piano-service-worker",
    apply: "build",
    writeBundle(options, bundle) {
      const outDir = options.dir;
      if (!outDir) return;
      const files: PrecacheFile[] = walk(outDir)
        .map((full) => relative(outDir, full).split("\\").join("/"))
        .filter(isPrecached)
        .map((path) => ({ path, content: readFileSync(join(outDir, path)) }));
      if (!files.some((f) => f.path === "index.html")) throw new Error("No se encontró index.html en la salida");
      // Seguir las importaciones de Vite, incluidos los nombres con hash y los módulos
      // compartidos. Ninguna dependencia estática de la entrada MIDI es opcional.
      const shell = new Set<string>(), scores = new Set<string>();
      function visit(path: string, found: Set<string>, dynamic: boolean) {
        const chunk = bundle[path];
        if (!chunk || found.has(path)) return;
        found.add(path);
        if (chunk.type !== "chunk") return;
        for (const dep of chunk.imports) visit(dep, found, dynamic);
        if (dynamic) for (const dep of chunk.dynamicImports) visit(dep, found, true);
      }
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        if (chunk.isEntry) visit(chunk.fileName, shell, false);
        if (chunk.isDynamicEntry && chunk.facadeModuleId?.replaceAll("\\", "/").includes("/musicxml/")) {
          visit(chunk.fileName, scores, true);
        }
      }
      const optional = [...scores].filter(path => !shell.has(path) && isPrecached(path));
      writeFileSync(join(outDir, "sw.js"), buildServiceWorker(readFileSync(templatePath, "utf8"), files, optional));
    },
  };
}
