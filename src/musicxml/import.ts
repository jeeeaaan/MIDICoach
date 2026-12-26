import { limits, requireScore, ScoreError, type ImportedScore } from "./model";
import { readPart } from "./part";
import { sequence } from "./playback";
import { child, decodeXml, parseXml, value } from "./xml";

export async function importScore(original: File, signal?: AbortSignal): Promise<ImportedScore> {
  requireScore(/\.(xml|musicxml|mxl)$/i.test(original.name), "extension");
  requireScore(original.size, "empty");
  requireScore(original.size <= limits.input, "size");
  signal?.throwIfAborted();
  let xml: string;
  if (/\.mxl$/i.test(original.name)) {
    const { readMxl } = await import("./mxl");
    xml = await readMxl(original, signal);
  } else {
    const data = await original.arrayBuffer().catch(() => { throw new ScoreError("read"); });
    xml = decodeXml(new Uint8Array(data));
  }
  signal?.throwIfAborted();
  const root = parseXml(xml);
  const part = readPart(root);
  const name = value(child(root, "work"), "work-title") || value(root, "movement-title")
    || original.name.replace(/\.[^.]+$/, "");
  requireScore(name.length <= 1024, "complex");
  return { original, xml, part, ...sequence(part, name) };
}
