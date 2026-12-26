import { BlobReader, ZipReader, type FileEntry } from "@zip.js/zip.js/index-native.js";
import { limits, requireScore, ScoreError } from "./model";
import { child, children, decodeXml, parseXml } from "./xml";

function checkPath(path: string) {
  requireScore(path.length <= 1024 && !/[\\:\x00-\x1f]/.test(path) &&
    path.split("/").every(segment => segment && segment !== ".." && segment !== "."), "unsafe");
}

/** Solo se extraen el manifiesto y la obra indicada, sin escribir en el sistema de archivos. */
export async function readMxl(file: File, signal?: AbortSignal) {
  const zip = new ZipReader(new BlobReader(file), {
    useWebWorkers: false, strictness: "strict", checkCrc32: true, checkOverlappingEntry: true, signal,
  });
  const files = new Map<string, FileEntry>();
  let remaining = limits.extracted;
  async function extract(path: string, max: number) {
    checkPath(path);
    const entry = files.get(path);
    requireScore(entry, "archive");
    requireScore(entry.uncompressedSize <= Math.min(max, remaining), "size");
    const bytes = new Uint8Array(entry.uncompressedSize);
    let offset = 0;
    await entry.getData(new WritableStream<Uint8Array>({
      write(chunk) {
        // Contabilizar la salida real incluso si el directorio declara un tamaño menor.
        remaining -= chunk.byteLength;
        requireScore(remaining >= 0 && offset + chunk.byteLength <= bytes.length, "size");
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      },
    }));
    requireScore(offset === bytes.length, "archive");
    return decodeXml(bytes);
  }

  try {
    let count = 0;
    let declared = 0;
    for await (const entry of zip.getEntriesGenerator()) {
      requireScore(++count <= limits.files, "size");
      checkPath(entry.directory ? entry.filename.replace(/\/$/, "") : entry.filename);
      requireScore(!entry.symlink && !entry.encrypted && !files.has(entry.filename), "unsafe");
      declared += entry.uncompressedSize;
      requireScore(Number.isSafeInteger(declared) && declared <= limits.extracted, "size");
      if (!entry.directory) files.set(entry.filename, entry);
    }
    const manifest = parseXml(await extract("META-INF/container.xml", limits.container));
    const roots = child(manifest, "rootfiles");
    requireScore(manifest.name === "container" && roots, "archive");
    const paths = children(roots, "rootfile");
    for (const root of paths) checkPath(root.attrs["full-path"] ?? "");
    const selected = paths.find(node => !node.attrs["media-type"] ||
      node.attrs["media-type"] === "application/vnd.recordare.musicxml+xml");
    requireScore(selected, "archive");
    return await extract(selected.attrs["full-path"], remaining);
  } catch (error) {
    if (error instanceof ScoreError) throw error;
    throw new ScoreError("archive");
  } finally {
    await zip.close();
  }
}
