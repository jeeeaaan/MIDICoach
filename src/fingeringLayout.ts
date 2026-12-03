import type { Fingering } from "./fingering";

/** Dimensiones en píxeles CSS, independientes de la duración y del ancho de la tecla. */
export const BADGE_WIDTH = 20;
export const BADGE_HEIGHT = 22;

export interface FingeringAnchor {
  id: string;
  fingering: Fingering;
  center: number;
  width: number;
  top: number;
  bottom: number;
  priority: number;
}

interface Badge {
  note: FingeringAnchor;
  x: number;
  y: number;
  anchorY: number;
  outside: boolean;
}

export function layoutFingerings(notes: FingeringAnchor[], width: number, height: number): Badge[] {
  if (width < BADGE_WIDTH || height < BADGE_HEIGHT) return [];
  const badges: Badge[] = [];
  const gap = 3;
  const stepX = BADGE_WIDTH + gap;
  const stepY = BADGE_HEIGHT + gap;
  // Cada celda contiene el origen de una etiqueta. Solo sus vecinas pueden solaparse.
  const columns = Math.ceil(width / stepX) + 2;
  const occupied = new Map<number, Badge>();
  for (const note of notes.sort((a, b) => a.priority - b.priority)) {
    const visibleHeight = note.bottom - note.top;
    const fits = note.width >= BADGE_WIDTH && visibleHeight >= BADGE_HEIGHT;
    const inset = fits ? BADGE_HEIGHT / 2 : Math.min(5, visibleHeight / 2);
    const anchorY = note.bottom - inset;
    const centerX = note.center - BADGE_WIDTH / 2;
    const baseY = Math.max(0, Math.min(height - BADGE_HEIGHT, anchorY - BADGE_HEIGHT / 2));
    const offset = note.width / 2 + gap + BADGE_WIDTH / 2;
    const offsets = fits ? [0, offset, -offset] : [offset, -offset, 0];
    placement: for (const rowOffset of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
      for (const dx of offsets) {
        // Una etiqueta externa debe dejar visible el punto al que señala.
        const x = Math.max(0, Math.min(width - BADGE_WIDTH, centerX + dx));
        const y = Math.max(0, Math.min(height - BADGE_HEIGHT, baseY + rowOffset * stepY));
        const outside = !fits || dx !== 0 || rowOffset !== 0;
        if (outside && note.center >= x && note.center <= x + BADGE_WIDTH &&
            anchorY >= y && anchorY <= y + BADGE_HEIGHT) continue;
        const cell = Math.floor(y / stepY) * columns + Math.floor(x / stepX);
        let free = true;
        for (let row = -1; row <= 1 && free; row++) {
          for (let col = -1; col <= 1; col++) {
            const other = occupied.get(cell + row * columns + col);
            if (other && Math.abs(other.x - x) < stepX && Math.abs(other.y - y) < stepY) {
              free = false;
              break;
            }
          }
        }
        if (!free) continue;
        const badge = { note, x, y, anchorY, outside };
        badges.push(badge);
        occupied.set(cell, badge);
        break placement;
      }
    }
  }
  return badges;
}
