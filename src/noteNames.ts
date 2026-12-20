import { msg } from "./i18n";

const NAMES = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"] as const;
const BLACK = new Set([1, 3, 6, 8, 10]);

/** Nombre localizado con octava científica: 60 → "Do4". */
export function noteName(midi: number): string {
  return `${msg(NAMES[midi % 12])}${Math.floor(midi / 12) - 1}`;
}

export function isBlackKey(midi: number): boolean {
  return BLACK.has(midi % 12);
}
