import light from "./light.json" with { type: "json" };
import expressive from "./expressive.json" with { type: "json" };
import type { PianoManifest } from "./pianoCatalog.ts";

// El primer piano es el predeterminado. Ver scripts/pianos.md.
export const catalog: PianoManifest[] = [light, expressive];
