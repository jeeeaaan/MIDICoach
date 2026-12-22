"""Build the experimental bank and measure decoded stereo attacks."""
import json
import subprocess
from pathlib import Path

import imageio_ffmpeg
import numpy as np

ffmpeg = [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-xerror"]
source = Path("node_modules/salamander-wav")
output = Path("public/samples/salamander/expressive-v1")
output.mkdir(parents=True, exist_ok=True)
layers = (1, 6, 11, 15)


def measure(path):
    raw = subprocess.check_output([*ffmpeg, "-i", path, "-f", "f32le", "-"])
    stereo = np.frombuffer(raw, dtype="<f4").reshape(-1, 2)
    if len(stereo) < 24000 or np.array_equal(stereo[:, 0], stereo[:, 1]):
        raise ValueError(f"Short or mono sample: {path}")
    rms = float(np.sqrt(np.mean(stereo[:24000] ** 2)))
    if not 0 < rms < 1 or not np.isfinite(stereo).all():
        raise ValueError(f"Invalid signal: {path}")
    return round(20 * np.log10(rms), 2), len(stereo)


inventory = []
frames = 0
for midi in range(21, 109, 3):
    name = {0: "C", 3: "D#", 6: "F#", 9: "A"}[midi % 12] + str(midi // 12 - 1)
    for layer in layers:
        wav = source / f"{name}v{layer}.wav"
        path = output / (wav.stem.replace("#", "s") + ".mp3")
        subprocess.run([*ffmpeg, "-y", "-i", wav, "-map_metadata", "-1",
                        "-t", "6", "-af", "afade=t=out:st=5.5:d=0.5",
                        "-ac", "2", "-ar", "48000", "-codec:a", "libmp3lame",
                        "-b:a", "160k", path], check=True)
        db, count = measure(path)
        frames += count
        low, high, anchor = {1: (1, 35, 20), 6: (36, 67, 50), 11: (68, 102, 85), 15: (103, 127, 120)}[layer]
        inventory.append(dict(midi=midi, layer=layer, path=path.relative_to(output.parent.parent).as_posix(),
                              bytes=path.stat().st_size, attackDb=db, min=low, max=high, anchor=anchor))
    print(name, [s["attackDb"] for s in inventory[-4:]])

if len({(s["midi"], s["layer"]) for s in inventory}) != 120 or len(set(output.glob("*.mp3"))) != 120:
    raise ValueError("Unexpected number of samples")
manifest = Path("src/audio/expressive.json")
metadata = json.loads(manifest.read_text(encoding="utf8"))
del metadata["samples"]
metadata["bytes"] = sum(s["bytes"] for s in inventory)
rows = ",\n".join("    " + json.dumps(s, separators=(",", ":")) for s in inventory)
manifest.write_text(json.dumps(metadata, indent=2, ensure_ascii=False)[:-2] + ',\n  "samples": [\n'
                    + rows + "\n  ]\n}\n", encoding="utf8", newline="\n")
print(sum(s["bytes"] for s in inventory), "bytes MP3,", frames * 8, "bytes PCM float stereo at 48 kHz")
