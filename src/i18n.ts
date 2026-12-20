import { english } from "./english";

export type Language = "es" | "en";
type Message = keyof typeof english;
const preference = "midicoach:language:v1";
let language: Language = "es";

export function readLanguage(): Language {
  try {
    return localStorage.getItem(preference) === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

export function setLanguage(next: Language, persist = false): boolean {
  language = next;
  if (persist) {
    try {
      localStorage.setItem(preference, next);
    } catch {
      return false;
    }
  }
  return true;
}

export function locale() {
  return language === "en" ? "en-US" : "es-ES";
}

// Solo se traduce la plantilla, nunca sus argumentos (p. ej. nombres de archivos).
export function msg(key: Message, ...args: (string | number)[]): string {
  const template = language === "en" ? english[key] : key;
  if (!args.length) return template;
  return template.replace(/\{(\d+)\}/g, (_, index) => String(args[Number(index)]));
}

// Solo para avisos efímeros sin parámetros que ya estaban en pantalla.
export function translatedNotice(text: string): string {
  const key = (Object.keys(english) as Message[]).find(k => text === k || text === english[k]);
  return key ? msg(key) : "";
}

// Reutilizar el formateador al crear miles de opciones de notas.
export function secondsFormat(digits: number) {
  return new Intl.NumberFormat(locale(), {
    minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false,
  });
}

export function noteCount(count: number): string {
  return msg(count === 1 ? "{0} nota" : "{0} notas", count.toLocaleString(locale()));
}

export function songTitle(id: string, name: string): string {
  if (id === "demo-1") return msg("Himno a la alegría (prueba)");
  if (id === "mic-exercise-v1") return msg("Prueba de micrófono");
  return name;
}

// Se capturan una vez, antes de que la interfaz reciba nombres de MIDI o dispositivos.
// Mantener los nodos conserva opciones, enlaces, foco y controles ya inicializados.
export function bindPageLanguage() {
  const bindings: (() => void)[] = [];
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  function bind(node: Node) {
    const original = node.nodeValue ?? "";
    const key = original.trim().replace(/\s+/g, " ");
    if (!Object.hasOwn(english, key)) return;
    bindings.push(() => {
      node.nodeValue = language === "es" ? original : original.replace(original.trim(), () => english[key as Message]);
    });
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) bind(node);
  for (const el of document.querySelectorAll("[title], [aria-label], [placeholder], meta[name=description]")) {
    for (const name of ["title", "aria-label", "placeholder", "content"]) {
      const attr = el.getAttributeNode(name);
      if (attr) bind(attr);
    }
  }
  return () => {
    document.documentElement.lang = language;
    for (const apply of bindings) apply();
  };
}
