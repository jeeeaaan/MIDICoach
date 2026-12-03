import assert from "node:assert/strict";
import { test } from "node:test";
import { BADGE_HEIGHT, BADGE_WIDTH, layoutFingerings, type FingeringAnchor } from "../src/fingeringLayout";

function note(center: number, priority = 2): FingeringAnchor {
  return { id: String(center), fingering: { hand: "right", finger: 2 }, center, priority,
    width: 6, top: 114, bottom: 120 };
}

test("las notas cortas de un acorde conservan etiquetas separadas dentro del escenario", () => {
  const notes = [3, 10, 17, 24, 31, 355].map(x => note(x));
  const badges = layoutFingerings(notes, 360, 120);
  assert.equal(badges.length, notes.length);
  for (const [index, badge] of badges.entries()) {
    assert.ok(badge.outside);
    assert.ok(badge.x >= 0 && badge.x + BADGE_WIDTH <= 360);
    assert.ok(badge.y >= 0 && badge.y + BADGE_HEIGHT <= 120);
    for (const other of badges.slice(0, index)) {
      assert.ok(Math.abs(other.x - badge.x) >= BADGE_WIDTH || Math.abs(other.y - badge.y) >= BADGE_HEIGHT);
    }
  }
});

test("con espacio para una sola etiqueta, se muestra la de mayor prioridad", () => {
  const notes = [2, 0, -1, 1].map(priority => ({ ...note(10, priority), width: 24, top: 0, bottom: 22 }));
  const badges = layoutFingerings(notes, BADGE_WIDTH, BADGE_HEIGHT);
  assert.deepEqual(badges.map(b => [b.note.priority, b.outside]), [[-1, false]]);
});
