import { centsFrom, freqToMidi, MIC_HIGH, MIC_LOW, midiToFreq } from "./pitch";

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

/** Al seguir sonando varias teclas, YIN puede devolver su frecuencia común
 * (p. ej. Do2 al mantener Do4 + Mi4). Comprobamos que exista ese bajo en la señal. */
export function isChordUndertone(
  spectrum: Float32Array, binHz: number, chord: readonly number[], midi: number,
  tolerance: number, minRms: number,
): boolean {
  const levels = chord.map(key => peakAt(spectrum, binHz, key, tolerance));
  const floor = chordFloor(Math.max(...levels), levels.length, minRms);
  return levels.filter(level => level >= floor).length >= 2 &&
    peakAt(spectrum, binHz, midi, tolerance) < floor;
}

function chordFloor(strongest: number, size: number, minRms: number): number {
  return Math.max(20 * Math.log10(minRms * 0.1), strongest - (size >= 3 ? 26 : 22));
}

/** Comprueba las alturas concretas del grupo MIDI usando el espectro de Web Audio. */
export function analyzeChord(
  spectrum: Float32Array, binHz: number, expected: readonly number[], tolerance: number, minRms: number,
  octaveReference?: number, previous?: Float32Array,
) {
  const levels = expected.map(midi => {
    const direct = peakAt(spectrum, binHz, midi, tolerance);
    // En los graves la fundamental puede ser muy débil. Exigimos también el tercer
    // parcial para distinguirla de una tecla tocada una octava más arriba.
    if (midi >= 48 || !Number.isFinite(direct)) return direct;
    const second = peakAt(spectrum, binHz, midi + 12, tolerance);
    const third = peakAt(spectrum, binHz, midi + 12 * Math.log2(3), tolerance);
    return Math.max(direct, Math.min(second, third, direct + 10));
  });
  const strongest = Math.max(...levels);
  const floor = chordFloor(strongest, levels.length, minRms);
  const heard: number[] = [];
  let rising = false;
  for (const [index, midi] of expected.entries()) {
    if (levels[index] < floor || midi < MIC_LOW || midi > MIC_HIGH) continue;
    const fundamental = midiToFreq(midi);
    const overlaps = expected.some((lower, lowerIndex) => {
      if (lower >= midi) return false;
      const ratio = fundamental / midiToFreq(lower);
      // Los parciales altos de un bajo lejano pueden coincidir con Mi o Sol.
      // Si la tecla superior domina al bajo, no exigir dos parciales más.
      if (ratio >= 4 && levels[index] >= levels[lowerIndex] + 12 && levels[lowerIndex] >= floor) return false;
      return Math.abs(1200 * Math.log2(ratio / Math.round(ratio))) <= tolerance;
    });
    if (overlaps) {
      // Una segunda tecla puede reforzar la octava aunque el micrófono atenúe sus agudos.
      const reinforced = octaveReference !== undefined && midi === expected[0] + 12 &&
        octaveBalance(spectrum, binHz, expected[0], tolerance) >= Math.max(octaveReference + 6, -14);
      // Una octava (o una duodécima) también aparece en el espectro de la tecla grave.
      // Exigimos energía adicional en los parciales de la tecla aguda.
      const second = peakAt(spectrum, binHz, midi + 12, tolerance);
      const third = peakAt(spectrum, binHz, midi + 12 * Math.log2(3), tolerance);
      if (!reinforced && (second < strongest - 16 || (second < strongest - 10 && third < strongest - 24))) continue;
    }
    heard.push(midi);
    if (previous && peakAt(spectrum, binHz, midi, tolerance) > peakAt(previous, binHz, midi, tolerance) + 8) rising = true;
  }

  // Una tecla extra con energía comparable debe impedir que se acepte el acorde.
  const limit = Math.min(spectrum.length - 1, Math.ceil(midiToFreq(MIC_HIGH) / binHz));
  const cutoff = Math.max(floor, Math.min(...levels) - 3, strongest - 13);
  let extra: number | null = null;
  let loudest = -Infinity;
  for (let i = Math.max(1, Math.floor(midiToFreq(MIC_LOW) / binHz)); i < limit; i++) {
    const db = spectrum[i];
    if (db < cutoff || db <= loudest || db <= spectrum[i - 1] || db < spectrum[i + 1]) continue;
    // Con pedal, un pico del acorde anterior que sigue decayendo no es otro ataque.
    if (previous && db <= previous[i] - 4) continue;
    const hz = i * binHz;
    const explained = expected.some(midi => {
      const fundamental = midiToFreq(midi);
      const harmonic = Math.max(1, Math.round(hz / fundamental));
      return Math.abs(hz - harmonic * fundamental) <= binHz * 0.65 + hz * (2 ** (tolerance / 1200) - 1);
    });
    if (!explained) {
      loudest = db;
      extra = freqToMidi(hz);
    }
  }
  return { heard, extra, rising, complete: expected.length >= 2 && heard.length === expected.length && extra === null };
}
