import { centsFrom, midiToFreq } from "./pitch";

// Los picos se interpolan en dB para distinguir teclas que caen entre dos bins de la FFT.
function peakAt(spectrum: Float32Array, binHz: number, midi: number, tolerance: number): number {
  const center = midiToFreq(midi) / binHz;
  const ratio = 2 ** (tolerance / 1200);
  const end = Math.min(spectrum.length - 2, Math.ceil(center * ratio));
  let best = -Infinity;
  for (let i = Math.max(1, Math.floor(center / ratio)); i <= end; i++) {
    const left = spectrum[i - 1];
    const mid = spectrum[i];
    const right = spectrum[i + 1];
    if (!Number.isFinite(mid) || mid <= left || mid < right) continue;
    const offset = 0.5 * (left - right) / (left + right - 2 * mid);
    const hz = (i + (Number.isFinite(offset) ? offset : 0)) * binHz;
    if (Math.abs(centsFrom(hz, midi)) <= tolerance) best = Math.max(best, mid);
  }
  return best;
}

/** Nivel de la octava relativo a la fundamental, independiente del volumen del micrófono. */
export function octaveBalance(spectrum: Float32Array, binHz: number, midi: number, tolerance: number): number {
  const low = peakAt(spectrum, binHz, midi, tolerance);
  const high = peakAt(spectrum, binHz, midi + 12, tolerance);
  return Math.max(-30, high - low);
}

/** Comprueba las alturas concretas del grupo MIDI usando el espectro de Web Audio. */
export function matchesChord(
  spectrum: Float32Array, binHz: number, expected: readonly number[], tolerance: number, minRms: number,
  octaveReference?: number,
): boolean {
  if (expected.length < 2) return false;
  const levels = expected.map(midi => peakAt(spectrum, binHz, midi, tolerance));
  const strongest = Math.max(...levels);
  const weakest = Math.min(...levels);
  // El analizador atenúa la amplitud al aplicar su ventana Blackman.
  if (weakest < 20 * Math.log10(minRms * 0.1) || weakest < strongest - 22) return false;

  for (const midi of expected) {
    const fundamental = midiToFreq(midi);
    const overlaps = expected.some(lower => {
      if (lower >= midi) return false;
      const ratio = fundamental / midiToFreq(lower);
      return Math.abs(1200 * Math.log2(ratio / Math.round(ratio))) <= tolerance;
    });
    if (overlaps) {
      // Una segunda tecla puede reforzar la octava aunque el micrófono atenúe sus agudos.
      if (octaveReference !== undefined && midi === expected[0] + 12) {
        const balance = octaveBalance(spectrum, binHz, expected[0], tolerance);
        if (balance >= octaveReference + 6 && balance >= -14) continue;
      }
      // Una octava (o una duodécima) también aparece en el espectro de la tecla grave.
      // Exigimos energía adicional en los parciales de la tecla aguda.
      const second = peakAt(spectrum, binHz, midi + 12, tolerance);
      const third = peakAt(spectrum, binHz, midi + 12 * Math.log2(3), tolerance);
      if (second < strongest - 16 || (second < strongest - 10 && third < strongest - 24)) return false;
    }
  }

  // Una tecla extra con energía comparable debe impedir que se acepte el acorde.
  const limit = Math.min(spectrum.length - 1, Math.ceil(2100 / binHz));
  for (let i = Math.max(1, Math.floor(60 / binHz)); i < limit; i++) {
    const db = spectrum[i];
    if (db < Math.max(weakest - 3, strongest - 13) || db <= spectrum[i - 1] || db < spectrum[i + 1]) continue;
    const hz = i * binHz;
    const explained = expected.some(midi => {
      const fundamental = midiToFreq(midi);
      const harmonic = Math.max(1, Math.round(hz / fundamental));
      return Math.abs(hz - harmonic * fundamental) <= binHz * 0.65 + hz * (2 ** (tolerance / 1200) - 1);
    });
    if (!explained) return false;
  }
  return true;
}
