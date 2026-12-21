// node scripts/piano-demo.mjs → node_modules/piano-demo.mid
import { writeFileSync } from "node:fs";
import tone from "@tonejs/midi";

const song = new tone.Midi();
const track = song.addTrack();
track.name = "MIDICoach · dinámica";
let time = 0;
function strike(notes, velocity, step, duration) {
  for (const midi of notes) track.addNote({ midi, velocity: velocity / 127, duration, time });
  time += step;
}
for (const midi of [36, 60, 84]) {
  for (const v of [20, 50, 85, 120]) strike([midi], v, 0.8, 0.65);
}
for (let v = 15; v <= 127; v += 4) strike([60], v, 0.22, 0.17);
for (const bass of [36, 41, 43, 36]) {
  strike([0, 12, 19, 24, 28, 31, 36].map(i => bass + i), 124, 0.9, 0.78);
}
for (const midi of [48, 55, 60, 64, 67, 64, 60, 55, 48]) strike([midi], 32, 0.35, 1.1);
writeFileSync("node_modules/piano-demo.mid", song.toArray());
