"""Extract only the original piano strikes from the verified V3 archive."""
import hashlib
import re
import tarfile
from pathlib import Path

archive = Path("node_modules/SalamanderGrandPianoV3_48khz24bit.tar.bz2")
cache = archive.parent / "salamander-wav"
with archive.open("rb") as source:
    if hashlib.file_digest(source, "sha1").hexdigest() != "90dfa11fa1f812a1cd956f38e66bc82820c918aa":
        raise ValueError("Unexpected archive. Check the download against Internet Archive.")
cache.mkdir(exist_ok=True)
seen = set()
with tarfile.open(archive, "r|bz2") as bank:
    for item in bank:
        name = Path(item.name).name
        if not item.isfile():
            continue
        if re.fullmatch(r"(A0|[AC][1-7]|[DF]#[1-7]|C8)v([1-9]|1[0-6])\.wav", name):
            seen.add(name)
            (cache / name).write_bytes(bank.extractfile(item).read())
        elif name.endswith((".sfz", ".txt")) and re.fullmatch(r"[\w .-]+", name):
            (cache / name).write_bytes(bank.extractfile(item).read())
if len(seen) != 480:
    raise ValueError(f"Expected 30 × 16 strikes, found {len(seen)}")
print("Verified and extracted", len(seen), "strikes")
