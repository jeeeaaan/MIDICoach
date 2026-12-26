import { msg, noteCount } from "./i18n";
import type { Hand } from "./fingering";
import type { ScorePractice } from "./musicxml/practice";

/** Los atajos por mano y las casillas de voz modifican la misma selección de pistas. */
export function renderScoreHands(container: HTMLElement, score: ScorePractice, selected: Set<number>,
  change: () => void, toggleBacking: () => void) {
  const controls = document.createElement("div");
  controls.id = "scoreHands";
  controls.className = "group";
  const hands = document.createElement("select");
  hands.id = "practiceHands";
  hands.setAttribute("aria-label", msg("Manos a practicar"));
  const tracksFor = (hand: string) => score.voices.flatMap((v, i) => hand === "both" || hand === v.hand ? [i] : []);
  for (const [value, label] of [["both", msg("Ambas manos")], ["right", msg("Derecha")],
    ["left", msg("Izquierda")], ["custom", msg("Voces elegidas")]]) {
    const option = new Option(label, value);
    option.disabled = value === "custom" || !tracksFor(value).length;
    hands.append(option);
  }
  hands.value = ["both", "right", "left"].find(hand => {
    const indices = tracksFor(hand);
    return indices.length === selected.size && indices.every(i => selected.has(i));
  }) ?? "custom";
  hands.addEventListener("change", () => {
    const indices = tracksFor(hands.value);
    if (!indices.length) return;
    selected.clear();
    for (const index of indices) selected.add(index);
    change();
  });
  const label = document.createElement("label");
  label.className = "mode-control";
  const backing = document.createElement("input");
  backing.id = "scoreBacking";
  backing.type = "checkbox";
  backing.checked = score.accompaniment;
  backing.disabled = selected.size === score.voices.length;
  backing.addEventListener("change", () => {
    score.accompaniment = backing.checked;
    toggleBacking();
  });
  label.append(backing, " ", msg("Acompañar con las otras voces"));
  controls.append(hands, label);
  const help = document.createElement("span");
  help.className = "hint";
  help.textContent = score.score.part.staves === 2 ? msg("Revisa la mano propuesta para cada voz.") :
    msg("Elige las voces o asigna una mano a cada una.");
  controls.append(help);
  container.append(controls);
  for (const { index, noteCount: count } of score.song.tracks) {
    const voice = score.voices[index];
    const row = document.createElement("div");
    row.className = "voice";
    const label = document.createElement("label");
    label.className = "chip";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = selected.has(index);
    input.disabled = input.checked && selected.size === 1;
    input.addEventListener("change", () => {
      if (input.checked) selected.add(index);
      else selected.delete(index);
      change();
    });
    const size = document.createElement("small");
    size.textContent = noteCount(count);
    label.append(input, (index + 1) + " · " + score.title(index), size);
    const hand = document.createElement("select");
    hand.setAttribute("aria-label", msg("Mano") + " · " + score.title(index));
    hand.append(new Option(msg("Sin asignar"), ""), new Option(msg("Derecha"), "right"), new Option(msg("Izquierda"), "left"));
    hand.value = voice.hand ?? "";
    hand.addEventListener("change", () => {
      voice.hand = (hand.value || undefined) as Hand | undefined;
      score.refreshWritten();
      change();
    });
    row.append(label, hand);
    container.append(row);
  }
}
