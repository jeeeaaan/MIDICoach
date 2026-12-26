import { SaxesParser } from "saxes";
import { limits, requireScore, ScoreError } from "./model";

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

export function children(node: XmlNode, name: string) {
  return node.children.filter(child => child.name === name);
}

export function child(node: XmlNode | undefined, name: string) {
  return node?.children.find(item => item.name === name);
}

export function value(node: XmlNode | undefined, name: string) {
  return child(node, name)?.text.trim();
}

export function decodeXml(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ScoreError("xml");
  }
}

/** No se crea un DOM ni se cargan DTD, hojas de estilo, imágenes o enlaces. */
export function parseXml(xml: string): XmlNode {
  requireScore(xml.trim(), "empty");
  const stack: XmlNode[] = [];
  let root: XmlNode | undefined;
  let count = 0;
  let notes = 0;
  let attributes = 0;
  const parser = new SaxesParser();
  // Los exportadores suelen incluir el DOCTYPE público de MusicXML. Nunca se resuelve.
  parser.on("doctype", declaration => {
    requireScore(!declaration.includes("[") && /^\s*score-partwise\s+PUBLIC\s+["']-\/\/Recordare\/\//i.test(declaration), "unsafe");
  });
  parser.on("processinginstruction", () => { throw new ScoreError("unsafe"); });
  parser.on("error", () => { throw new ScoreError("xml"); });
  parser.on("attribute", () => {
    requireScore(++attributes <= 128, "complex");
  });
  parser.on("opentag", tag => {
    attributes = 0;
    requireScore(++count <= limits.nodes && stack.length < limits.depth, "complex");
    if (tag.name === "note") requireScore(++notes <= limits.events, "complex");
    requireScore(!tag.name.includes(":") && !tag.attributes["xmlns:xi"], "unsafe");
    const node: XmlNode = { name: tag.name, attrs: tag.attributes, children: [], text: "" };
    if (stack.length) stack.at(-1)!.children.push(node);
    else root = node;
    stack.push(node);
  });
  const text = (s: string) => {
    const parent = stack.at(-1);
    if (parent) parent.text += s;
  };
  parser.on("text", text);
  parser.on("cdata", text);
  parser.on("closetag", () => { stack.pop(); });
  parser.write(xml).close();
  requireScore(root, "xml");
  return root;
}
