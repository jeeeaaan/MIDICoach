import { bindPageLanguage, locale, msg, noteCount, readLanguage, secondsFormat, setLanguage, songTitle, translatedNotice } from "./i18n";
import "./style.css";
import type { PlayableNote } from "./audio/backing";
import { MicInput } from "./audio/micInput";
import { MIC_LOW, MIC_HIGH } from "./audio/pitch";
import { micNotice, type MicDisplayState, type MicNotice } from "./micNotice";
import { SongAudio } from "./audio/songAudio";
import { isSampledPiano } from "./audio/synth";
import { SCREEN_VELOCITY } from "./audio/pianoSampler";
import { bindPianoSettings, initialPiano, pianoFiles } from "./pianoSettings";
import { fingeringGroups, generateTrackFingering, refreshTrackFingerings } from "./automaticFingering";
import { demoSong, microphoneExercise } from "./demo";
import { previewRepetitions } from "./fingeringRepetitions";
import { setupFullscreen } from "./fullscreen";
import {
  DEMO_FINGERING_KEY,
  fingeringStorageKey,
  indexFingeringNotes,
  midiFingeringKey,
  parseFinger,
  readSongFingering,
  serializeSongFingering,
  visibleFingering,
} from "./fingering";
import type { GenerationHand, SongFingering } from "./fingering";
import { adaptNotesToRange, isUsableRange, ListenEngine, PracticeEngine } from "./motor";
import type { AdaptationReport, EngineSnapshot, EngineState, KeyRange, NoteEvent } from "./motor";
import {
  DEFAULT_RANGE,
  describeRange,
  KEYBOARD_PRESETS,
  loadRange,
  presetForKeys,
  presetForRange,
  saveRange,
} from "./keyboardRange";
import { MidiParseError, parseMidi } from "./midiFile";
import type { ParsedSong, ParsedTrack } from "./midiFile";
import { MidiInput } from "./midiInput";
import type { StatusKind } from "./midiInput";
import { noteName } from "./noteNames";
import { passageErrors, PracticeReport } from "./practiceReport";
import { MATCH_MS, ON_TIME_MS } from "./motor/rhythm";
import { readPoint, writePoint, type ResumePoint } from "./resume";
import { setupLibrary } from "./library";
import { saveSession, transaction, type LibrarySong, type Session } from "./libraryStore";
import { inputs, practiceKey } from "./history";
import { errorLabels, passageTrends } from "./passageReview";
import { ProgressTracker, rhythmErrors, rhythmSummary, type PracticeInput, type Progress } from "./practiceProgress";
import { PracticeSection } from "./practiceSection";
import { registerServiceWorker } from "./pwa";
import { Stage } from "./stage";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta #${id}`);
  return el as T;
};

const language = $<HTMLSelectElement>("language");
const renderPage = bindPageLanguage();
const initialLanguage = readLanguage();
language.value = initialLanguage;
setLanguage(initialLanguage);
renderPage();

const els = {
  file: $<HTMLInputElement>("file"),
  demo: $<HTMLButtonElement>("demo"),
  connect: $<HTMLButtonElement>("connect"),
  devices: $<HTMLSelectElement>("devices"),
  keys: $<HTMLSelectElement>("keys"),
  calibrate: $<HTMLButtonElement>("calibrate"),
  inputMode: $<HTMLSelectElement>("inputMode"),
  micBar: $("micBar"),
  micDevice: $<HTMLSelectElement>("micDevice"),
  micOptions: $<HTMLButtonElement>("micOptions"),
  micSettings: $("micSettings"),
  micReset: $<HTMLButtonElement>("micReset"),
  micRetry: $<HTMLButtonElement>("micRetry"),
  micLevel: $<HTMLMeterElement>("micLevel"),
  micFeedback: $("micFeedback"),
  micState: $("micState"),
  micSequentialControl: $("micSequentialControl"),
  micStatus: $("micStatus"),
  micNote: $("micNote"),
  micStop: $<HTMLButtonElement>("micStop"),
  micCalibrate: $<HTMLButtonElement>("micCalibrate"),
  micSequential: $<HTMLInputElement>("micSequential"),
  micExercise: $<HTMLButtonElement>("micExercise"),
  micTolerance: $<HTMLSelectElement>("micTolerance"),
  settingsBtn: $<HTMLButtonElement>("settingsBtn"),
  settings: $("settings"),
  help: $("help"),
  practiceViews: [$("songView"), $("stageView"), $("panelView")],
  adapt: $("adapt"),
  audio: $<HTMLInputElement>("audio"),
  audioLabel: $("audioLabel"),
  volume: $<HTMLInputElement>("volume"),
  metronome: $<HTMLInputElement>("metronome"),
  metronomeVolume: $<HTMLInputElement>("metronomeVolume"),
  lastKey: $("lastKey"),
  message: $("message"),
  songInfo: $("songInfo"),
  tracks: $("tracks"),
  canvas: $<HTMLCanvasElement>("stage"),
  mode: $<HTMLSelectElement>("mode"),
  play: $<HTMLButtonElement>("play"),
  playLabel: $("playLabel"),
  restart: $<HTMLButtonElement>("restart"),
  practiceSpeed: $<HTMLSelectElement>("practiceSpeed"),
  listenAudio: $<HTMLButtonElement>("listenAudio"),
  listenTime: $("listenTime"),
  expectedStat: $("expectedStat"),
  practiceCountIn: $<HTMLInputElement>("practiceCountIn"),
  rhythm: $<HTMLInputElement>("practiceRhythm"),
  rhythmTotals: $("rhythmTotals"),
  countInDisplay: $("countInDisplay"),
  practiceReport: $("practiceReport"),
  reportDetails: $<HTMLDetailsElement>("practiceReportDetails"),
  reviewPassage: $<HTMLButtonElement>("reviewPassage"),
  recurrence: $("recurringPassage"),
  improvement: $("passageImprovement"),
  playAgain: $<HTMLButtonElement>("playAgain"),
  practiceReportTotals: $("practiceReportTotals"),
  practiceReportPassages: $("practiceReportPassages"),
  generationOptions: $<HTMLDetailsElement>("generationOptions"),
  editFingering: $<HTMLButtonElement>("editFingering"),
  showFingering: $<HTMLInputElement>("showFingering"),
  fingeringEditor: $("fingeringEditor"),
  fingeringNote: $<HTMLSelectElement>("fingeringNote"),
  nextMissingFinger: $<HTMLButtonElement>("nextMissingFinger"),
  missingFingerCount: $("missingFingerCount"),
  fingeringHand: $<HTMLSelectElement>("fingeringHand"),
  fingeringFinger: $<HTMLSelectElement>("fingeringFinger"),
  releaseFingering: $<HTMLButtonElement>("releaseFingering"),
  fingeringTrack: $<HTMLSelectElement>("fingeringTrack"),
  automaticHand: $<HTMLSelectElement>("automaticHand"),
  generateFingering: $<HTMLButtonElement>("generateFingering"),
  fingeringFragment: $<HTMLInputElement>("fingeringFragment"),
  fingeringBounds: $("fingeringBounds"),
  fingeringStart: $<HTMLSelectElement>("fingeringStart"),
  fingeringEnd: $<HTMLSelectElement>("fingeringEnd"),
  fingeringStatus: $("fingeringStatus"),
  repetitionOptions: $<HTMLDetailsElement>("repetitionOptions"),
  patternEnd: $<HTMLSelectElement>("patternEnd"),
  repetitionPreview: $("repetitionPreview"),
  applyRepetitions: $<HTMLButtonElement>("applyRepetitions"),
  progress: $("progress"),
  seek: $<HTMLInputElement>("seek"),
  bar: $("bar"),
  pct: $("pct"),
  state: $("state"),
  done: $("done"),
  errors: $("errors"),
  expected: $("expected"),
};

const STATE_LABEL: Record<EngineState, string> = {
  get idle() { return msg("Listo"); },
  get running() { return msg("Reproduciendo"); },
  get waiting() { return msg("Esperando tu nota"); },
  get paused() { return msg("En pausa"); },
  get finished() { return msg("Completada"); },
};

const stage = new Stage(els.canvas);
const practiceOptions = $("practiceOptions");
const practiceOptionsTitle = $("practiceOptionsTitle");
const optionPicker = $("optionPicker");
const optionButtons = optionPicker.querySelectorAll<HTMLButtonElement>("button");
const practiceSection = new PracticeSection(
  $<HTMLSelectElement>("practiceScope"),
  $("practiceBounds"),
  $<HTMLSelectElement>("practiceStart"),
  $<HTMLSelectElement>("practiceEnd"),
  rebuildEngine,
);
const pianoBaseUrl = `${import.meta.env.BASE_URL}samples/`;
const files = pianoFiles(pianoBaseUrl);
const pianoBank = initialPiano();
const audio = new SongAudio({
  pianoBaseUrl, pianoBank,
  fallbackBank: () => pianoSettings.fallback(),
  read: file => files.read(file),
  cached: file => files.info[file.bank].saved.has(file.path),
  onMemory: bytes => pianoSettings.memoryChanged(bytes),
  onPianoState: (state, message) => say(message, state === "ready" ? "ok" : "info"),
});
const pianoSettings = bindPianoSettings(files, audio, pianoBank);
void pianoSettings.refresh();
/** Hay un teclado MIDI físico conectado (necesario para el audio durante la práctica). */
let physicalConnected = false;
const programByTrack = new Map<number, number>();
const pressed = new Set<number>();
const wrongUntil = new Map<number, number>();

type AppMode = "practice" | "listen";

let song: ParsedSong | null = null;
const selectedTracks = new Set<number>();
let mode: AppMode = "practice";
let engine: PracticeEngine | ListenEngine | null = null;
let unsubscribe: (() => void) | null = null;
let songRequest = 0;
let currentMidi: LibrarySong | null = null;
let currentSongId = "";
let sessionId = "";
const resumePrompt = $("resumePrompt");
let storageWarning = false;
let checkpoint: (() => void) | null = null;
let progress: ProgressTracker | null = null;
let activePress: { source: PracticeInput; velocity: number; channel?: number } | null = null;
let fingeringKey = "";
let songFingering: SongFingering = readSongFingering(null, null, false);
let fingerings = visibleFingering(songFingering);
let playableNotes: readonly NoteEvent[] = [];
let editorNotes: NoteEvent[] = [];
let missingFingerIndices: number[] = [];
let editingNote: { time: number; id: string } | null = null;
const practiceReport = new PracticeReport();
let practiceRate = 1;
let lastCountInBeat = 0;
const timingLabels = {
  get onTime() { return msg("A tiempo"); },
  get early() { return msg("Anticipación"); },
  get late() { return msg("Retraso"); },
  get missed() { return msg("Omisión"); },
};
let lastTiming: keyof typeof timingLabels = "onTime";
let timingUntil = 0;

// ---------- Mensajes ----------

let messageTimer = 0;
function say(text: string, kind: StatusKind = "info"): void {
  if (kind === "error") fullscreen.leave();
  els.message.textContent = text;
  els.message.className = `message ${kind}`;
  els.message.hidden = false;
  window.clearTimeout(messageTimer);
  if (kind !== "error") {
    messageTimer = window.setTimeout(() => (els.message.hidden = true), 6000);
  }
}

// ---------- Canción y pistas (RF-01, RF-02) ----------

function formatDuration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function restoreFingering(songKey: string) {
  fingeringKey = fingeringStorageKey(songKey);
  const demo = songKey === DEMO_FINGERING_KEY;
  try {
    songFingering = readSongFingering(
      localStorage.getItem(fingeringKey),
      localStorage.getItem(fingeringStorageKey(songKey, 1)),
      demo,
    );
  } catch {
    // En modo privado o con almacenamiento bloqueado todavía se puede editar en memoria.
    songFingering = readSongFingering(null, null, demo);
  }
  fingerings = visibleFingering(songFingering);
}

function loadSong(next: ParsedSong, songKey: string, file?: { data: ArrayBuffer; fileName: string }): void {
  currentSongId = songKey;
  currentMidi = file ? { ...file, id: songKey, name: next.name, notes: next.totalNotes, savedAt: 0 } : null;
  audio.stopPreview();
  if (!song) {
    $("songHeading").append($("songActions"));
    $("welcome").hidden = true;
    document.body.classList.remove("empty-session");
  }
  indexFingeringNotes(next.tracks);
  restoreFingering(songKey);
  song = next;
  selectOptionsPanel("tracks");
  practiceSection.reset();
  els.practiceCountIn.checked = false;
  programByTrack.clear();
  for (const t of next.tracks) programByTrack.set(t.index, t.program);
  selectedTracks.clear();
  const first = next.tracks[0];
  if (first) selectedTracks.add(first.index);
  renderSongInfo();
  renderTracks();
  rebuildEngine();
  offerResume();
}

function offerResume(): void {
  const point = readPoint(currentSongId);
  resumePrompt.hidden = !point || mode !== "practice";
  if (!point) return;
  const part = point.section ? (point.section.repeat ? msg("Repetición") : msg("Tramo")) : msg("Canción");
  const style = point.progress?.mode === "rhythm" ? msg("Ritmo") : msg("A tu ritmo");
  $("resumeDetails").textContent = msg("Última práctica · {0} · {1} · {2} · {3} %", style, formatDuration(point.time), part, point.rate * 100);
}

function persistPoint(point: ResumePoint | null): void {
  if (!writePoint(currentSongId, point) && !storageWarning) {
    storageWarning = true;
    say(msg("No se pudo actualizar el punto de práctica. Revisa el almacenamiento del navegador."), "info");
  }
}

$("continuePractice").addEventListener("click", () => {
  const point = readPoint(currentSongId);
  if (!song || !point || !point.tracks.every(id => song?.tracks.some(t => t.index === id))) {
    resumePrompt.hidden = true;
    say(msg("El punto guardado ya no está disponible."), "info");
    return;
  }
  selectedTracks.clear();
  for (const track of point.tracks) selectedTracks.add(track);
  practiceRate = point.rate;
  els.practiceSpeed.value = String(point.rate);
  practiceSection.reset();
  els.practiceCountIn.checked = point.countIn;
  els.rhythm.checked = point.progress?.mode === "rhythm";
  if (els.rhythm.checked && inputMode === "mic") setInputMode("midi");
  renderTracks();
  buildSession(point);
  updateAudioControls();
  setOptionsOpen(false);
  els.play.focus();
});

$("startFresh").addEventListener("click", () => {
  restartSession();
  els.play.focus();
});

// ---------- Audio de la canción ----------

function playable(n: NoteEvent, program: number, percussion: boolean): PlayableNote {
  return {
    midi: n.midi,
    time: n.time,
    duration: percussion ? n.duration : n.soundingDuration ?? n.duration,
    pedal: n.pedal,
    velocity: n.velocity ?? 0.8,
    program,
    percussion,
  };
}

/** Acompañamiento: las pistas que no practicas y la batería. */
function buildBacking(omitted: readonly NoteEvent[]): PlayableNote[] {
  if (!song) return [];
  const out: PlayableNote[] = [];
  // Las notas de tu pista que no caben en el teclado no se esperan, pero siguen sonando con la canción.
  for (const n of omitted) out.push(playable(n, programByTrack.get(n.track ?? -1) ?? 0, false));
  for (const t of song.tracks) {
    if (selectedTracks.has(t.index)) continue;
    for (const n of t.notes) out.push(playable(n, t.program, false));
  }
  for (const t of song.percussion) for (const n of t.notes) out.push(playable(n, 0, true));
  return out;
}

function buildListenBacking(): PlayableNote[] {
  if (!song) return [];
  const out: PlayableNote[] = [];
  for (const t of song.tracks) for (const n of t.notes) out.push(playable(n, t.program, false));
  for (const t of song.percussion) for (const n of t.notes) out.push(playable(n, 0, true));
  return out;
}

function inRhythm(): boolean {
  return mode === "practice" && els.rhythm.checked;
}

function updateAudioControls(): void {
  $("metronomeHint").textContent = !SongAudio.supported() ? msg("Este navegador no admite Web Audio.") :
    inputMode === "mic" ? msg("Usa audífonos para que el micrófono no detecte el clic.") :
    msg("Sigue el pulso del MIDI aunque el audio de la canción esté apagado.");
  const available =
    SongAudio.supported() && (mode === "listen" || ((physicalConnected || inRhythm()) && inputMode === "midi"));
  if (!available && (audio.enabled || els.audio.checked)) audio.disable();
  els.audio.disabled = !available;
  if (!available) els.audio.checked = false;
  els.volume.disabled = !els.audio.checked;
  els.listenAudio.disabled = !available;
  els.listenAudio.setAttribute("aria-pressed", String(els.audio.checked));
  els.listenAudio.title = els.audio.checked ? msg("Silenciar la canción") : msg("Activar el sonido de la canción");
  els.audioLabel.title = !SongAudio.supported()
    ? msg("Este navegador no admite audio web")
    : mode === "listen"
      ? msg("Escucha todas las pistas por las bocinas o audífonos, sin necesidad de un piano MIDI")
      : inputMode === "mic"
        ? msg("No disponible con el micrófono (evita el eco)")
        : physicalConnected || inRhythm()
          ? msg("Escucha la canción por las bocinas o audífonos de la computadora")
          : msg("Conecta un teclado MIDI para activar el audio");
  $("audioHint").textContent = available ? "" : els.audioLabel.title;
  $("audioHint").hidden = available;
}

els.listenAudio.addEventListener("click", () => els.audio.click());
els.audio.addEventListener("change", async () => {
  updateAudioControls();
  if (els.audio.checked) {
    try {
      await audio.enable();
    } catch {
      els.audio.checked = false;
      say(msg("No se pudo activar el audio. Revisa que el navegador permita reproducir sonido."), "error");
    }
  } else {
    audio.disable();
  }
  updateAudioControls();
});
els.volume.addEventListener("input", () => {
  audio.setVolume(Number(els.volume.value) / 100);
  $("volumeValue").textContent = msg("{0} %", els.volume.value);
});

els.metronome.disabled = !SongAudio.supported();
els.metronome.addEventListener("change", async () => {
  els.metronomeVolume.disabled = !els.metronome.checked;
  try {
    await audio.setMetronome(els.metronome.checked);
  } catch {
    els.metronome.checked = false;
    els.metronomeVolume.disabled = true;
    await audio.setMetronome(false);
    say(msg("No se pudo activar el metrónomo. Revisa los permisos de audio."), "error");
  }
});
els.metronomeVolume.addEventListener("input", () => {
  audio.setClickVolume(Number(els.metronomeVolume.value) / 100);
  $("metronomeValue").textContent = msg("{0} %", els.metronomeVolume.value);
});

// ---------- Rango del teclado y adaptación de octavas ----------

let keyRange: KeyRange = loadRange(null) ?? DEFAULT_RANGE;
let deviceName: string | null = null;

function renderKeysSelect(): void {
  els.keys.replaceChildren();
  for (const p of KEYBOARD_PRESETS) {
    const label = p.keys === 88 ? msg("88 teclas (sin adaptar)") : msg("{0} teclas", p.keys);
    els.keys.append(new Option(label, String(p.keys)));
  }
  const preset = presetForRange(keyRange);
  if (preset) els.keys.value = String(preset.keys);
  else {
    els.keys.append(new Option(msg("Calibrado: {0}", describeRange(keyRange)), "custom"));
    els.keys.value = "custom";
  }
}

function setRange(range: KeyRange, persist: boolean): void {
  const offered = !resumePrompt.hidden;
  const active = engine instanceof PracticeEngine && ["paused", "running", "waiting"].includes(engine.getSnapshot().state);
  if (active) checkpoint?.();
  const point = active ? readPoint(currentSongId) : null;
  keyRange = range;
  if (persist) saveRange(deviceName, range);
  renderKeysSelect();
  buildSession(point ?? undefined);
  if (offered) offerResume();
}

let currentAdaptation: AdaptationReport | null = null;
function showAdaptation(report: AdaptationReport): void {
  currentAdaptation = report;
  if (report.adaptedNotes === 0 && report.omittedNotes === 0) {
    els.adapt.hidden = true;
    return;
  }
  const parts: string[] = [];
  if (report.adaptedNotes > 0) {
    const oct = report.maxOctaves === 1 ? msg("una octava") : msg("hasta {0} octavas", report.maxOctaves);
    const count = report.adaptedNotes;
    parts.push(`${count === 1 ? msg("se movió 1 nota") : msg("se movieron {0} notas", count)} ${oct}`);
  }
  if (report.omittedNotes > 0) {
    if (report.omittedNotes === 1) {
      parts.push(msg("Se omite 1 nota de {0} por estar fuera de rango ", report.totalNotes) +
        (mode === "listen" ? msg("(se ve en rojo y suena con su altura original)") :
          msg("(se ve en rojo y no detiene la práctica)")));
    } else {
      parts.push(msg("{0} de {1} notas no caben y se omiten ", report.omittedNotes, report.totalNotes) +
        (mode === "listen" ? msg("(se ven en rojo y siguen sonando con su altura original)") :
          msg("(se ven en rojo y no detienen la práctica)")));
    }
  }
  const text = msg("Canción adaptada a tu teclado de {0}: {1}.", describeRange(keyRange), parts.join("; "));
  els.adapt.textContent = text;
  els.adapt.hidden = false;
}

els.keys.addEventListener("change", () => {
  const preset = presetForKeys(Number(els.keys.value));
  if (preset) setRange(preset.range, true);
});

// Calibración: la Web MIDI API no informa cuántas teclas tiene el piano.
let calibration: { step: "low" | "high"; low: number } | null = null;

function endCalibration(): void {
  calibration = null;
  els.calibrate.textContent = msg("Calibrar");
}

els.calibrate.addEventListener("click", () => {
  if (calibration) {
    endCalibration();
    say(msg("Calibración cancelada."), "info");
    return;
  }
  if (engine) {
    const s = engine.getSnapshot().state;
    if (s === "running" || s === "waiting") engine.pause();
  }
  calibration = { step: "low", low: 0 };
  setSettingsOpen(false);
  els.calibrate.textContent = msg("Cancelar calibración");
  say(msg("Calibración: pulsa en tu piano la tecla MÁS GRAVE (la de más a la izquierda)."), "info");
});

function calibrationKey(midi: number): void {
  if (!calibration) return;
  if (calibration.step === "low") {
    calibration = { step: "high", low: midi };
    say(msg("Tecla grave: {0}. Ahora pulsa la tecla MÁS AGUDA (la de más a la derecha).", noteName(midi)), "info");
    return;
  }
  const range = { lo: calibration.low, hi: midi };
  if (!isUsableRange(range)) {
    say(
      midi <= calibration.low
        ? msg("La tecla aguda debe estar a la derecha de la grave. Pulsa de nuevo la más aguda.")
        : msg("El rango es demasiado corto (mínimo 12 teclas). Pulsa de nuevo la tecla más aguda."),
      "error",
    );
    return;
  }
  endCalibration();
  setRange(range, true);
  say(msg("Teclado calibrado: {0}.", describeRange(range)), "ok");
}

function trackTitle(track: ParsedTrack) {
  if (track.unnamed) return msg("Pista {0}", track.index + 1);
  if (currentSongId === DEMO_FINGERING_KEY) {
    return track.name === "Mano izquierda (acordes)" ? msg("Mano izquierda (acordes)") : msg("Mano derecha (melodía)");
  }
  return currentSongId === "mic-exercise-v1" ? msg("Acordes y melodía") : track.name;
}

function renderSongInfo(): void {
  if (!song) return;
  const bpm = song.bpm ? ` · ${song.bpm} BPM` : "";
  const strong = document.createElement("strong");
  strong.textContent = songTitle(currentSongId, song.name);
  els.songInfo.replaceChildren(
    strong,
    ` · ${formatDuration(song.durationSec)}${bpm} · ${noteCount(song.totalNotes)} · ` +
      `${song.tracks.length} ${song.tracks.length === 1 ? msg("pista") : msg("pistas")}`,
  );
}

function renderTracks(): void {
  els.tracks.replaceChildren();
  if (!song) return;
  for (const t of song.tracks) {
    const label = document.createElement("label");
    label.className = "chip";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = selectedTracks.has(t.index);
    box.addEventListener("change", () => {
      if (box.checked) selectedTracks.add(t.index);
      else if (selectedTracks.size > 1) selectedTracks.delete(t.index);
      else {
        box.checked = true;
        say(msg("Debe quedar al menos una pista seleccionada."), "info");
        return;
      }
      rebuildEngine();
    });
    const name = document.createElement("span");
    name.textContent = trackTitle(t);
    const small = document.createElement("small");
    small.textContent = noteCount(t.noteCount);
    label.append(box, name, small);
    els.tracks.append(label);
  }
}

function rebuildEngine(): void {
  buildSession();
}

function buildSession(point?: ResumePoint): void {
  checkpoint = null;
  progress = null;
  resumePrompt.hidden = true;
  closeFingeringEditor();
  resetPracticeFeedback();
  unsubscribe?.();
  unsubscribe = null;
  engine = null;
  if (!song) return;

  const original: NoteEvent[] = song.tracks
    .filter((t) => mode === "listen" || selectedTracks.has(t.index))
    .flatMap((t) => t.notes);

  // Cada parte se transpone entera por octavas si cabe; si no, se omiten sus notas imposibles.
  const { notes, omitted, report } = adaptNotesToRange(original, keyRange);
  playableNotes = notes;
  if (mode === "practice" && refreshTrackFingerings(songFingering, notes, selectedTracks, keyRange)) {
    persistFingering();
  }
  showAdaptation(report);

  const section = mode === "practice" ? practiceSection.select(notes, point?.section) : null;
  $("clearSection").hidden = !section;
  $("lapStat").hidden = !section?.repeat;
  const sessionNotes = section?.notes ?? notes;
  const inSection = (note: { time: number }) => !section || (note.time >= section.from && note.time <= section.to);
  const sessionOmitted = section ? omitted.filter(inSection) : omitted;
  const countInBeatSec = section && els.practiceCountIn.checked ? song.beats.beatSecondsAt(section.from) : undefined;
  let next: PracticeEngine | ListenEngine;
  if (mode === "listen") {
    next = new ListenEngine(notes, song.durationSec);
    audio.setUserPrograms([]);
    audio.setBacking(buildListenBacking());
  } else {
    const practice = new PracticeEngine(sessionNotes, {
      rhythm: inRhythm(),
      repeat: section?.repeat,
      leadInSec: section ? 0 : undefined,
      countInBeatSec,
    });
    practice.setRate(practiceRate);
    const tracker = new ProgressTracker({
      rhythm: inRhythm(),
      tracks: [...selectedTracks], range: keyRange, countIn: Boolean(section && els.practiceCountIn.checked),
      section: section ? { from: section.from, to: section.to } : null,
    });
    progress = tracker;
    practice.setSequentialChord(inputMode === "mic" && els.micSequential.checked);
    if (point) {
      if (practice.restorePaused(point.time, point.errors)) {
        practiceReport.restore(point.report);
        tracker.restore(point.progress);
        sessionId = point.sessionId;
        $("laps").textContent = String(practiceReport.laps);
        audio.seek(practice.getSnapshot().time);
      } else {
        say(msg("No hay notas disponibles en este rango. Prueba otro teclado."), "info");
      }
    }
    checkpoint = () => {
      const snap = practice.getSnapshot();
      if (snap.state === "idle" || snap.state === "finished") return;
      const group = snap.currentGroup ?? (section?.repeat ? practice.groups[0] : null);
      if (!group) return;
      sessionId ||= crypto.randomUUID?.() ?? Date.now() + "-" + Math.random();
      persistPoint({
        time: group.time, errors: snap.currentGroup ? snap.errors : 0,
        tracks: [...selectedTracks], rate: practiceRate, sessionId,
        countIn: els.practiceCountIn.checked, report: practiceReport.snapshot(),
        progress: tracker.snapshot(),
        section: section ? { from: section.from, to: section.to, repeat: section.repeat } : undefined,
      });
    };
    next = practice;
    audio.setUserPrograms([...selectedTracks].map((i) => programByTrack.get(i) ?? 0));
    const backing = buildBacking(sessionOmitted);
    const pianoNotes = sessionNotes.filter(n => isSampledPiano(programByTrack.get(n.track ?? -1) ?? 0));
    audio.setBacking(section ? backing.filter(inSection) : backing, pianoNotes, practice.getSnapshot().time);
    unsubscribe = practice.subscribe((ev) => {
      if (ev.type === "stateChange" && ev.state === "paused") syncAudio(practice.getSnapshot());
      if (ev.type === "stateChange" || ev.type === "loopRestarted") tracker.sync(practice.getSnapshot(), practiceRate);
      if (activePress && (ev.type === "noteMatched" || ev.type === "wrongNote")) {
        tracker.recordInput(activePress.source, inputMode === "mic" ? Number(els.micTolerance.value) : null);
      }
      practiceReport.record(ev);
      if (ev.type === "groupCompleted" && ev.timing) {
        tracker.recordTiming(ev.timing);
        lastTiming = ev.timing;
        timingUntil = performance.now() + 700;
      }
      if (ev.type === "groupCompleted" && ev.group.index === practice.groups.length - 1) {
        practiceReport.finishLap();
        tracker.completeLap(practiceReport.wrong + practiceReport.timeouts);
        $("laps").textContent = String(practiceReport.laps);
      }
      if (ev.type === "finished") persistPoint(null);
      else if (ev.type === "groupCompleted" || ev.type === "wrongNote" || ev.type === "chordWindowExpired" ||
        (ev.type === "stateChange" && (ev.previous === "idle" || ev.state === "paused"))) checkpoint?.();
      if (ev.type === "stateChange" && section?.repeat) {
        if (ev.state === "paused") showPracticeReport(practice, "repeat", tracker.snapshot());
        else els.practiceReport.hidden = true;
      }
      if (ev.type === "noteMatched" && activePress && inputMode !== "mic") {
        // Las voces de todas las pistas que coinciden se sueltan con la misma tecla.
        for (const n of ev.group.notes) {
          if (n.midi === ev.midi) {
            const note = playable(n, programByTrack.get(n.track ?? -1) ?? 0, false);
            audio.playUser({ ...note, velocity: activePress.velocity }, activePress.channel);
          }
        }
      } else if (ev.type === "wrongNote") wrongUntil.set(ev.midi, performance.now() + 350);
      else if (ev.type === "loopRestarted") {
        timingUntil = 0;
        audio.seek(practice.getSnapshot().time);
        wrongUntil.clear();
      } else if (ev.type === "finished") {
        showPracticeReport(practice, section ? "section" : "song", tracker.snapshot());
      }
    });
  }
  engine = next;
  audio.setClickTrack({
    beats: song.beats, from: section?.from ?? 0, countInBeatSec,
    to: mode === "listen" ? song.durationSec - 1e-5 : next.groups.at(-1)?.time ?? 0,
  });
  updateMicRange();
  stage.setNotes(sessionNotes, next.groups, sessionOmitted, notes);
  els.play.disabled = false;
  els.restart.disabled = false;
  updateModeControls();
}

function updateModeControls(): void {
  const rhythm = inRhythm();
  els.rhythm.disabled = inputMode === "mic";
  $("rhythmMic").hidden = inputMode !== "mic";
  $("rhythmWindow").hidden = !rhythm;
  $("rhythmWindow").textContent = msg("A tiempo hasta ±{0} ms. Antes o después, hasta ±{1} ms, cuenta como anticipación o retraso. Cada acorde incompleto se cuenta como una omisión.", ON_TIME_MS, MATCH_MS);
  $("noteLabel").textContent = rhythm ? msg("Evaluadas") : msg("Notas");
  $("noteStat").title = rhythm ? msg("Notas evaluadas, incluidas las omisiones") : msg("Notas completadas / total de notas");
  $("errorStat").title = rhythm ? msg("Anticipaciones, retrasos, omisiones y teclas equivocadas") : msg("Teclas equivocadas desde el inicio");
  els.mode.value = mode;
  $("optionsLabel").textContent = mode === "listen" ? msg("Pistas") : msg("Opciones");
  practiceOptionsTitle.title = mode === "listen" ? msg("Pistas de la canción") : msg("Opciones de práctica");
  optionPicker.hidden = mode !== "practice";
  if (mode === "listen") selectOptionsPanel("tracks");
  els.tracks.setAttribute("aria-label", mode === "listen" ? msg("Pistas de la canción") : msg("Pistas a practicar"));
  els.practiceSpeed.hidden = mode !== "practice" || !song;
  els.listenAudio.hidden = mode !== "listen";
  els.listenTime.hidden = mode !== "listen";
  els.pct.hidden = mode === "listen";
  $("errorStat").hidden = mode === "listen";
  els.progress.hidden = mode === "listen";
  els.seek.hidden = mode !== "listen";
  els.seek.disabled = mode !== "listen" || !song;
  els.seek.max = String(song?.durationSec ?? 0);
  els.editFingering.disabled = playableNotes.length === 0;
  const micOption = els.inputMode.querySelector<HTMLOptionElement>('option[value="mic"]');
  if (micOption) {
    if (!MicInput.supported()) micOption.title = msg("Este navegador no permite usar el micrófono");
    micOption.disabled = rhythm || mode === "listen" || !MicInput.supported();
    micOption.textContent = rhythm ? msg("Micrófono (desactiva Ritmo)") : msg("Micrófono (experimental)");
  }
  els.progress.parentElement?.setAttribute(
    "title",
    mode === "listen" ? msg("Posición y duración de la canción") : rhythm ? msg("Porcentaje de notas evaluadas") : msg("Porcentaje de notas completadas"),
  );
  for (const box of els.tracks.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
    box.disabled = mode === "listen";
    box.closest("label")?.setAttribute(
      "title",
      mode === "listen" ? msg("Las pistas se seleccionan solo para Practicar; Escuchar muestra y reproduce todas") : msg("Pista que quieres practicar"),
    );
  }
}

function setMode(next: AppMode): void {
  if (next === mode) return;
  checkpoint?.();
  if (next === "listen" && inputMode === "mic") setInputMode("midi");
  mode = next;
  pressed.clear();
  wrongUntil.clear();
  updateModeControls();
  rebuildEngine();
  if (song && mode === "practice") offerResume();
  updateAudioControls();
}

els.mode.addEventListener("change", () => setMode(els.mode.value === "listen" ? "listen" : "practice"));

async function openFile(file: File): Promise<boolean> {
  const request = ++songRequest;
  if (!/\.midi?$/i.test(file.name)) {
    say(msg("Selecciona un archivo con extensión .mid o .midi."), "error");
    return false;
  }
  try {
    const data = await file.arrayBuffer();
    if (request !== songRequest) return false;
    const parsed = parseMidi(data, file.name);
    loadSong(parsed, midiFingeringKey(data), { data, fileName: file.name });
    say(msg("Cargado: {0}.", parsed.name), "ok");
    return true;
  } catch (err) {
    if (request !== songRequest) return false;
    say(
      err instanceof MidiParseError ? err.message : msg("No se pudo abrir el archivo seleccionado."),
      "error",
    );
    return false;
  }
}

setupLibrary(() => {
  setSettingsOpen(false);
  audio.stopPreview();
  engine?.pause();
}, () => currentMidi, openFile, (fingers, points) => {
  if (!song) return;
  if (points.includes(currentSongId)) loadSong(song, currentSongId, currentMidi ?? undefined);
  else if (fingers.includes(currentSongId)) {
    restoreFingering(currentSongId);
    if (editingNote) {
      clearRepetitionPreview();
      refreshMissingFingers();
      selectFingeringNote();
    }
  }
});

els.file.addEventListener("change", () => {
  const file = els.file.files?.[0];
  els.file.value = "";
  if (file) void openFile(file);
});
$("openMidi").addEventListener("click", () => els.file.click());
$("clearSection").addEventListener("click", () => {
  practiceSection.reset();
  rebuildEngine();
  els.play.focus();
});
els.demo.addEventListener("click", () => {
  songRequest++;
  loadSong(demoSong(), DEMO_FINGERING_KEY);
});

// ---------- Opciones de práctica ----------

function selectOptionsPanel(id: string): void {
  if (id !== "fingeringPanel" && !els.fingeringEditor.hidden) closeFingeringEditor();
  for (const button of optionButtons) {
    const panel = $(button.getAttribute("aria-controls")!);
    panel.hidden = panel.id !== id;
    button.setAttribute("aria-pressed", String(!panel.hidden));
  }
}

for (const button of optionButtons) {
  button.addEventListener("click", () => {
    selectOptionsPanel(button.getAttribute("aria-controls")!);
    practiceOptions.scrollIntoView({ block: "nearest" });
  });
}

function setOptionsOpen(open: boolean): void {
  practiceOptions.hidden = !open;
  practiceOptionsTitle.setAttribute("aria-expanded", String(open));
  if (!open && !els.fingeringEditor.hidden) closeFingeringEditor();
  if (open) practiceOptions.scrollIntoView({ block: "nearest" });
}

practiceOptionsTitle.addEventListener("click", () => {
  setOptionsOpen(Boolean(practiceOptions.hidden));
});

const enterFullscreen = $<HTMLButtonElement>("enterFullscreen");
const fullscreen = setupFullscreen(enterFullscreen, $("exitFullscreen"), () => {
  setSettingsOpen(false);
  setOptionsOpen(false);
  openMicSettings(false);
});

// ---------- Digitación ----------

function closeFingeringEditor(): void {
  els.generationOptions.open = false;
  els.repetitionOptions.open = false;
  els.repetitionOptions.hidden = true;
  clearRepetitionPreview();
  editingNote = null;
  editorNotes = [];
  els.fingeringNote.replaceChildren();
  els.fingeringTrack.replaceChildren();
  els.fingeringStart.replaceChildren();
  els.fingeringEnd.replaceChildren();
  els.fingeringFragment.checked = false;
  els.fingeringBounds.hidden = true;
  els.fingeringEditor.hidden = true;
  els.editFingering.textContent = msg("Editar digitación");
  els.editFingering.setAttribute("aria-expanded", "false");
  els.fingeringStatus.hidden = true;
}

function selectFingeringNote(): void {
  const note = editorNotes[els.fingeringNote.selectedIndex];
  if (!note?.sourceId) return;
  // La vista previa usa su propio tiempo para conservar la posición de práctica.
  editingNote = { time: note.time - 0.35, id: note.sourceId };
  const fingering = fingerings.get(note.sourceId);
  const trackName = song?.tracks.find((track) => track.index === note.track)?.name;
  els.fingeringHand.value = fingering?.hand ?? (trackName?.startsWith("Mano izquierda") ? "left" : "right");
  els.fingeringFinger.value = fingering ? String(fingering.finger) : "";
  els.releaseFingering.hidden = !songFingering.manual.has(note.sourceId);
}

function refreshMissingFingers(): void {
  missingFingerIndices = [];
  for (const [index, note] of editorNotes.entries()) {
    const id = note.sourceId;
    if (id && !songFingering.manual.has(id) && !fingerings.has(id)) {
      missingFingerIndices.push(index);
    }
  }
  const count = missingFingerIndices.length;
  els.nextMissingFinger.disabled = count === 0;
  els.missingFingerCount.textContent = count === 1 ? msg("1 nota pendiente") : msg("{0} notas pendientes", count);
}

els.nextMissingFinger.addEventListener("click", () => {
  const current = els.fingeringNote.selectedIndex;
  const next = missingFingerIndices.find(index => index > current) ?? missingFingerIndices[0];
  if (next === undefined) return;
  els.fingeringNote.selectedIndex = next;
  selectFingeringNote();
  els.fingeringFinger.focus();
});

function selectAutomaticHand(): void {
  const track = song?.tracks.find((item) => item.index === Number(els.fingeringTrack.value));
  if (!track) return;
  const saved = songFingering.wholeTracks?.get(track.index);
  const notes = selectedFingeringTrackNotes();
  const hands = new Set<GenerationHand>();
  for (const note of notes) {
    const suggestion = songFingering.automatic.get(note.sourceId ?? "");
    if (suggestion) hands.add(suggestion.hand);
  }
  const guess = track.name.startsWith("Mano izquierda") ? "left" : "right";
  els.automaticHand.value = saved?.hand ?? (hands.size > 1 ? "both" : hands.values().next().value ?? guess);
  fingeringMessage(!saved && hands.size && notes.length < track.noteCount
    ? msg("Hay notas fuera del teclado. Vuelve a generar la pista o el fragmento para adaptar las sugerencias.") : "");
}

function selectedFingeringTrackNotes(): NoteEvent[] {
  return playableNotes.filter((note) => String(note.track) === els.fingeringTrack.value);
}

function updateFingeringBounds(): void {
  els.fingeringBounds.hidden = !els.fingeringFragment.checked;
  clearRepetitionPreview();
  els.repetitionOptions.hidden = !els.fingeringFragment.checked;
  if (!els.fingeringFragment.checked) return;
  const start = document.createDocumentFragment();
  const end = document.createDocumentFragment();
  const format = secondsFormat(3);
  for (const group of fingeringGroups(selectedFingeringTrackNotes())) {
    const time = format.format(group.time);
    const names = group.midis.map(noteName).join(" + ");
    const label = `${time} s · ${names}`;
    start.append(new Option(label, String(group.time)));
    end.append(new Option(label, String(group.time)));
  }
  els.fingeringStart.replaceChildren(start);
  els.fingeringEnd.replaceChildren(end);
  els.fingeringEnd.selectedIndex = els.fingeringEnd.length - 1;
  updatePatternBounds();
}

function clearRepetitionPreview(): void {
  els.applyRepetitions.hidden = true;
  els.repetitionPreview.hidden = true;
}

function updatePatternBounds(): void {
  clearRepetitionPreview();
  const oldEnd = els.patternEnd.value;
  const from = els.fingeringStart.selectedIndex;
  const to = els.fingeringEnd.selectedIndex;
  const options = Array.from(els.fingeringStart.options).slice(Math.max(0, from), to + 1);
  els.patternEnd.replaceChildren(...options.map(option => new Option(option.text, option.value)));
  els.patternEnd.value = oldEnd;
  if (els.patternEnd.selectedIndex < 0) els.patternEnd.selectedIndex = Math.min(2, options.length - 1);
}

els.fingeringStart.addEventListener("change", updatePatternBounds);
els.fingeringEnd.addEventListener("change", updatePatternBounds);
els.patternEnd.addEventListener("change", clearRepetitionPreview);

function repetitionPlan() {
  const groups = fingeringGroups(selectedFingeringTrackNotes(), {
    start: Number(els.fingeringStart.value), end: Number(els.fingeringEnd.value),
  });
  return previewRepetitions(groups, Number(els.patternEnd.value), songFingering);
}

function renderRepetitions() {
  const { changed, matched, edits } = repetitionPlan();
  els.repetitionPreview.textContent = els.patternEnd.selectedIndex < 0
    ? msg("Elige un tramo con un final igual o posterior al inicio.")
    : msg("Repeticiones encontradas: {0}. Con cambios: {1}. Notas que se actualizarán: {2}.", matched, changed, edits.size);
  els.repetitionPreview.hidden = false;
  els.applyRepetitions.hidden = edits.size === 0;
}

$("previewRepetitions").addEventListener("click", renderRepetitions);

els.applyRepetitions.addEventListener("click", () => {
  if (els.applyRepetitions.hidden) return;
  const { edits, changed } = repetitionPlan();
  for (const [id, value] of edits) songFingering.manual.set(id, value);
  persistFingering(msg("Repeticiones actualizadas: {0}. Notas cambiadas: {1}.", changed, edits.size));
  selectFingeringNote();
});

function renderEditorOptions(song: ParsedSong) {
  const tracks = song.tracks.filter((track) => selectedTracks.has(track.index));
  const trackNames = new Map(tracks.map((track) => [track.index, trackTitle(track)]));
  const options = document.createDocumentFragment();
  const format = secondsFormat(2);
  for (const [index, note] of editorNotes.entries()) {
    const seconds = format.format(note.time);
    options.append(new Option(`${index + 1}. ${noteName(note.midi)} · ${seconds} s · ${trackNames.get(note.track ?? -1) ?? ""}`, note.sourceId));
  }
  els.fingeringNote.replaceChildren(options);
  refreshMissingFingers();
  els.fingeringTrack.replaceChildren(...tracks.map((track) => new Option(trackTitle(track), String(track.index))));
}

els.editFingering.addEventListener("click", () => {
  if (editingNote) {
    closeFingeringEditor();
    return;
  }
  if (!song || !engine || mode !== "practice") return;
  const snap = engine.getSnapshot();
  if (snap.state === "running" || snap.state === "waiting") engine.pause();
  if (calibration) endCalibration();
  editorNotes = [...playableNotes].sort((a, b) => a.time - b.time || a.midi - b.midi);
  renderEditorOptions(song);
  const nextIndex = editorNotes.findIndex((note) => note.time >= snap.time);
  els.fingeringNote.selectedIndex = nextIndex < 0 ? editorNotes.length - 1 : nextIndex;
  selectFingeringNote();
  els.fingeringTrack.value = String(editorNotes[els.fingeringNote.selectedIndex]?.track ?? els.fingeringTrack.options[0]?.value);
  selectAutomaticHand();
  els.fingeringEditor.hidden = false;
  els.editFingering.textContent = msg("Cerrar editor");
  els.editFingering.setAttribute("aria-expanded", "true");
  practiceOptions.scrollIntoView({ block: "nearest" });
  els.fingeringNote.focus();
});

els.generationOptions.addEventListener("toggle", () => {
  if (els.generationOptions.open) els.generationOptions.scrollIntoView({ block: "start" });
});

els.fingeringNote.addEventListener("change", selectFingeringNote);
els.fingeringTrack.addEventListener("change", () => {
  selectAutomaticHand();
  updateFingeringBounds();
});
els.fingeringFragment.addEventListener("change", updateFingeringBounds);

function fingeringMessage(message: string): void {
  els.fingeringStatus.textContent = message;
  els.fingeringStatus.hidden = message === "";
}

function persistFingering(message = ""): void {
  clearRepetitionPreview();
  fingerings = visibleFingering(songFingering);
  refreshMissingFingers();
  try {
    localStorage.setItem(fingeringKey, serializeSongFingering(songFingering));
  } catch {
    fingeringMessage(msg("El navegador no pudo guardar la digitación. Los cambios están disponibles durante esta sesión."));
    return;
  }
  fingeringMessage(message);
}

function saveFingering(): void {
  if (!editingNote) return;
  const finger = parseFinger(els.fingeringFinger.value);
  const hand = els.fingeringHand.value === "left" ? "left" : "right";
  songFingering.manual.set(editingNote.id, finger === null ? null : { hand, finger });
  persistFingering();
  els.releaseFingering.hidden = false;
}

els.fingeringHand.addEventListener("change", () => {
  if (els.fingeringFinger.value !== "") saveFingering();
});
els.fingeringFinger.addEventListener("change", saveFingering);

els.releaseFingering.addEventListener("click", () => {
  if (!editingNote) return;
  songFingering.manual.delete(editingNote.id);
  persistFingering();
  selectFingeringNote();
  els.fingeringFinger.focus();
});

els.generateFingering.addEventListener("click", () => {
  if (!editingNote || els.fingeringTrack.value === "") return;
  const notes = selectedFingeringTrackNotes();
  if (notes.length === 0) {
    fingeringMessage(msg("Esta pista no tiene notas tocables en el rango actual."));
    return;
  }
  const hand = els.automaticHand.value as GenerationHand;
  const fragment = els.fingeringFragment.checked
    ? { start: Number(els.fingeringStart.value), end: Number(els.fingeringEnd.value) }
    : undefined;
  if (fragment && fragment.start > fragment.end) {
    fingeringMessage(msg("Elige un final igual o posterior al inicio del fragmento."));
    return;
  }

  const { applied, skipped } = generateTrackFingering(
    songFingering, notes, Number(els.fingeringTrack.value), keyRange, hand, fragment,
  );
  const coverage = skipped > 0 ? msg(" Notas sin propuesta: {0}.", skipped) : "";
  persistFingering(msg("Sugerencias aplicadas: {0}.{1}", applied, coverage));
  selectFingeringNote();
});

// ---------- Piano (RF-03) ----------

// noteOn emite los aciertos de forma síncrona. La intensidad solo acompaña
// esa pulsación y no se escribe en las notas del archivo ni en el evaluador.
function practicePress(practice: PracticeEngine, midi: number, source: PracticeInput, timestamp: number, velocity = SCREEN_VELOCITY, channel?: number) {
  activePress = { source, velocity, channel };
  try {
    practice.noteOn(midi, timestamp);
  } finally {
    activePress = null;
  }
}

/** Teclas del piano MIDI o del teclado en pantalla. En modo micrófono no avanzan la práctica. */
let lastKey: number | null = null;
const heldKeys = new Map<number, Set<number>>();
function noteOn(midi: number, source: "midi" | "screen", timestamp: number, channel: number, velocity = SCREEN_VELOCITY): void {
  if (document.hidden || helpOpen) return;
  const channels = heldKeys.get(midi) ?? new Set<number>();
  if (channels.has(channel)) audio.releaseKey(channel, midi);
  channels.add(channel);
  heldKeys.set(midi, channels);
  pressed.add(midi);
  lastKey = midi;
  els.lastKey.textContent = msg("Tecla: {0} ({1})", noteName(midi), midi);
  if (calibration) {
    calibrationKey(midi);
    return;
  }
  if (inputMode === "mic") return;
  if (!song && SongAudio.supported() && (source === "screen" || audio.enabled)) {
    audio.preview(midi, source === "midi" ? velocity : undefined, channel);
  } else if (mode === "practice" && engine instanceof PracticeEngine) {
    practicePress(engine, midi, source, inRhythm() ? timestamp : performance.now(), velocity, channel);
  }
}

// ---------- Micrófono (experimental) ----------

type InputMode = "midi" | "mic";
let inputMode: InputMode = "midi";
let micLost: string | null = null;
let deviceQuery = 0;
let waitingChord: readonly number[] | null = null;
let waitingSince = 0;
const micInfo: MicNotice = {
  state: "off", feedback: "", uncertain: false, noisy: false, stuck: false, outside: 0,
};

function renderMicNotice(): void {
  const message = micNotice(micInfo);
  if (els.micFeedback.textContent === message) return;
  els.micFeedback.textContent = message;
  els.micFeedback.hidden = !message;
}

function updateMicRange(): void {
  micInfo.outside = engine instanceof PracticeEngine && inputMode === "mic"
    ? engine.groups.filter(group => group.midis.some(m => m < MIC_LOW || m > MIC_HIGH)).length : 0;
  micFeedback("");
}

function openMicSettings(open: boolean): void {
  els.micSettings.hidden = !open;
  els.micOptions.setAttribute("aria-expanded", String(open));
}

async function refreshMicDevices(): Promise<void> {
  if (inputMode !== "mic" || !navigator.mediaDevices?.enumerateDevices) return;
  const query = ++deviceQuery;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (query !== deviceQuery || inputMode !== "mic") return;
    const inputs = devices.filter(d => d.kind === "audioinput" && d.deviceId);
    els.micDevice.replaceChildren(new Option(msg("Predeterminado del sistema"), ""));
    for (const [index, device] of inputs.entries()) {
      if (device.deviceId === "default" || device.deviceId === "communications") continue;
      els.micDevice.add(new Option(device.label || msg("Micrófono {0}", index + 1), device.deviceId));
    }
    const selected = micLost ?? mic.deviceId;
    if (Array.from(els.micDevice.options).some(option => option.value === selected)) els.micDevice.value = selected;
    if (micInfo.state === "disconnected" && micLost !== null && inputs.some(d => !micLost || d.deviceId === micLost)) {
      switchMic(micLost);
    }
  } catch {
    els.micDevice.replaceChildren(new Option(msg("Predeterminado del sistema"), ""));
  }
}

function switchMic(id: string): void {
  engine?.pause();
  deviceQuery++;
  mic.stop();
  void mic.start(id);
}

let lastHeard: readonly number[] = [];
function showHeardNotes(notes: readonly number[]): void {
  lastHeard = notes;
  const label = msg("Se oye: ") + (notes.map(noteName).join(" ") || "—");
  if (els.micNote.textContent !== label) els.micNote.textContent = label;
}

function micFeedback(message: string, uncertain = false): void {
  micInfo.feedback = message;
  micInfo.uncertain = uncertain;
  renderMicNotice();
}

const MIC_LABEL: Record<MicDisplayState, string> = {
  get off() { return msg("Apagado"); },
  get starting() { return msg("Conectando"); },
  get listening() { return msg("Escuchando"); },
  get calibrating() { return msg("Calibrando"); },
  get disconnected() { return msg("Sin conexión"); },
  get error() { return msg("Error"); },
};

function setMicStatus(state: MicDisplayState, message: string): void {
  micInfo.state = state;
  micInfo.noisy = false;
  micInfo.stuck = false;
  els.micBar.dataset.state = state;
  els.micState.textContent = MIC_LABEL[state];
  els.micStatus.textContent = message;
  showHeardNotes([]);
  els.micRetry.hidden = state !== "disconnected";
  els.micSequentialControl.hidden = state === "disconnected";
  els.micOptions.disabled = state === "calibrating";
  els.micExercise.disabled = state === "calibrating";
  els.micReset.disabled = state !== "listening";
  els.micDevice.disabled = state === "starting" || state === "calibrating";
  els.micCalibrate.disabled = state !== "listening" && state !== "calibrating";
  els.micCalibrate.textContent = state === "calibrating" ? msg("Cancelar calibración") : msg("Calibrar sensibilidad");
  micFeedback("");
}

function playMicNotes(midis: readonly number[]): void {
  if (inputMode !== "mic" || calibration || !(engine instanceof PracticeEngine)) return;
  const group = engine.acceptingGroup();
  if (!group) return;
  const now = performance.now();
  for (const midi of midis) {
    if (engine.acceptingGroup() !== group) break;
    pressed.add(midi);
    window.setTimeout(() => pressed.delete(midi), 250);
    practicePress(engine, midi, els.micSequential.checked ? "micSequential" : "mic", now);
  }
}

const mic = new MicInput({
  onDisconnect: id => {
    if (inputMode !== "mic") return;
    engine?.pause();
    micLost = id;
    setMicStatus("disconnected", msg("También puedes elegir otra entrada."));
    void refreshMicDevices();
  },
  onLevel: (level, noisy) => {
    els.micLevel.value = Math.min(1, Math.sqrt(level * 4));
    if (micInfo.noisy !== noisy) {
      micInfo.noisy = noisy;
      renderMicNotice();
    }
  },
  onUncertain: () => micFeedback("", true),
  onFeedback: (heard, missing, extra) => {
    // La resonancia del acorde anterior no es un fallo del siguiente antes de poder tocarlo.
    if ((!missing.length && extra === null) || !(engine instanceof PracticeEngine) || !engine.acceptingGroup()) {
      micFeedback("");
      return;
    }
    showHeardNotes(heard);
    if (extra !== null) micFeedback(msg("Posible tecla extra · ") + noteName(extra));
    else if (!heard.length) micFeedback("", true);
    else micFeedback((missing.length === 1 ? msg("Falta ") : msg("Faltan ")) + missing.map(noteName).join(" + "));
  },
  expectedChord: () => {
    if (els.micSequential.checked || !(engine instanceof PracticeEngine)) return null;
    // Analizar también antes de la ventana permite consumir un ataque adelantado
    // sin que su resonancia complete el grupo cuando llegue el momento de tocarlo.
    const snapshot = engine.getSnapshot();
    if (snapshot.state !== "waiting" && snapshot.state !== "running") return null;
    const notes = snapshot.currentGroup?.midis;
    return notes && notes.length > 1 ? notes : null;
  },
  onNote: midi => {
    const group = engine instanceof PracticeEngine ? engine.acceptingGroup() : null;
    if (group) micFeedback(group.midis.includes(midi) ? "" : msg("Tecla equivocada · {0}", noteName(midi)));
    playMicNotes([midi]);
  },
  onChord: playMicNotes,
  onDetected: (midi, chord) => {
    if (midi !== null) micFeedback("");
    showHeardNotes(chord ?? (midi === null ? [] : [midi]));
  },
  onState: (state, message) => {
    if (state === "error" && micLost !== null) {
      setMicStatus("disconnected", message);
      return;
    }
    setMicStatus(state, message);
    if (state === "listening") {
      micLost = null;
      void refreshMicDevices();
    }
    if (state === "error" && inputMode === "mic") {
      setInputMode("midi");
      say(message, "error");
      const link = document.createElement("a");
      link.href = "#ayuda-microfono";
      link.textContent = msg("Ayuda del micrófono");
      els.message.append(" ", link);
    }
  },
});

function setInputMode(next: InputMode): void {
  if (next === "mic" && inRhythm()) {
    els.inputMode.value = inputMode;
    say(msg("Desactiva Ritmo en Opciones para usar el micrófono."), "info");
    return;
  }
  if (next === "mic" && mode === "listen") {
    els.inputMode.value = inputMode;
    say(msg("El micrófono solo se usa en el modo Practicar."), "info");
    return;
  }
  if (next === inputMode) return;
  inputMode = next;
  updateModeControls();
  audio.stopPreview();
  micLost = null;
  deviceQuery++;
  updateMicRange();
  if (engine instanceof PracticeEngine) engine.setSequentialChord(next === "mic" && els.micSequential.checked);
  els.inputMode.value = next;
  $("midiField").hidden = next === "mic";
  $("toleranceField").hidden = next !== "mic";
  els.micBar.hidden = next !== "mic";
  openMicSettings(false);
  pressed.clear();
  updateAudioControls();
  if (next === "mic") {
    if (calibration) endCalibration();
    if (engine) {
      const s = engine.getSnapshot().state;
      if (s === "running" || s === "waiting") engine.pause();
    }
    void mic.start();
  } else {
    mic.stop();
    showHeardNotes([]);
  }
}

els.inputMode.addEventListener("change", () => {
  setInputMode(els.inputMode.value === "mic" ? "mic" : "midi");
  if (inputMode === "mic") {
    setSettingsOpen(false);
    els.micOptions.focus();
  }
});
els.micOptions.addEventListener("click", () => openMicSettings(Boolean(els.micSettings.hidden)));
els.micDevice.addEventListener("change", () => switchMic(els.micDevice.value));
els.micRetry.addEventListener("click", () => switchMic(micLost ?? ""));
els.micReset.addEventListener("click", () => mic.resetSensitivity());
navigator.mediaDevices?.addEventListener("devicechange", refreshMicDevices);
els.micStop.addEventListener("click", () => setInputMode("midi"));
els.micSequential.addEventListener("change", () => {
  micFeedback("");
  if (engine instanceof PracticeEngine) engine.setSequentialChord(inputMode === "mic" && els.micSequential.checked);
});
els.micExercise.addEventListener("click", () => {
  openMicSettings(false);
  songRequest++;
  loadSong(microphoneExercise(), "mic-exercise-v1");
  say(msg("Pulsa Iniciar. En el último acorde mantén Do, Mi y Sol y añade La cuando llegue al teclado."), "info");
});
els.micCalibrate.addEventListener("click", () => {
  if (mic.calibrating) {
    mic.cancelCalibration();
    return;
  }
  const state = engine?.getSnapshot().state;
  if (state === "running" || state === "waiting") engine?.pause();
  mic.calibrate();
});
els.micTolerance.addEventListener("change", () => mic.setToleranceCents(Number(els.micTolerance.value)));
// Libera el micrófono al cerrar o recargar la página.
window.addEventListener("pagehide", () => mic.stop());

function noteOff(midi: number, channel: number): void {
  audio.releaseKey(channel, midi);
  const channels = heldKeys.get(midi);
  channels?.delete(channel);
  if (!channels?.size) {
    heldKeys.delete(midi);
    pressed.delete(midi);
  }
}

let lastSelectedDevice: string | null = null;
const midiInput = new MidiInput({
  onNoteOn: (midi, velocity, timestamp, channel) => noteOn(midi, "midi", timestamp, channel, velocity / 127),
  onNoteOff: noteOff,
  onSustain: (channel, down) => audio.setSustain(channel, down),
  onStatus: (text, kind) => {
    say(text, kind);
    els.connect.textContent = kind === "ok" ? msg("Piano conectado") : msg("Conectar piano");
  },
  onDevices: (devices, selectedId) => {
    // Al cambiar o perder el piano no llegarán sus Note Off: se sueltan las teclas marcadas.
    if (selectedId !== lastSelectedDevice) {
      lastSelectedDevice = selectedId;
      audio.disconnectInput();
      heldKeys.clear();
      pressed.clear();
    }
    els.devices.replaceChildren();
    if (devices.length === 0) {
      els.devices.append(new Option(msg("Sin dispositivos"), ""));
      els.devices.disabled = true;
      els.connect.textContent = msg("Conectar piano");
      physicalConnected = false;
      updateAudioControls();
      return;
    }
    if (selectedId === null) els.devices.append(new Option(msg("Elige un dispositivo"), "", true, true));
    for (const d of devices) els.devices.append(new Option(d.name, d.id, false, d.id === selectedId));
    els.devices.disabled = false;
    physicalConnected = selectedId !== null;
    updateAudioControls();

    // Al cambiar de piano se recupera el rango que se guardó para ese dispositivo.
    const name = devices.find((d) => d.id === selectedId)?.name ?? null;
    if (name !== deviceName) {
      deviceName = name;
      const saved = name ? loadRange(name) : null;
      if (saved && (saved.lo !== keyRange.lo || saved.hi !== keyRange.hi)) setRange(saved, false);
    }
  },
});

els.connect.addEventListener("click", () => void midiInput.connect());
els.devices.addEventListener("change", () => midiInput.select(els.devices.value || null));

// Teclado en pantalla: sirve para probar sin piano y en pantallas táctiles.
const activePointers = new Map<number, number>();
els.canvas.addEventListener("pointerdown", (e) => {
  if (editingNote && !calibration) {
    const id = stage.noteAt(e.clientX, e.clientY);
    if (id !== null) {
      els.fingeringNote.value = id;
      selectFingeringNote();
    }
    return;
  }
  const midi = stage.keyAt(e.clientX, e.clientY);
  if (midi === null) {
    fullscreen.showControls();
    return;
  }
  els.canvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, midi);
  // Los punteros tienen canales propios fuera de los 16 canales MIDI.
  noteOn(midi, "screen", e.timeStamp, 16 + e.pointerId);
});
const releasePointer = (e: PointerEvent) => {
  const midi = activePointers.get(e.pointerId);
  if (midi === undefined) return;
  activePointers.delete(e.pointerId);
  noteOff(midi, 16 + e.pointerId);
};
els.canvas.addEventListener("pointerup", releasePointer);
els.canvas.addEventListener("pointercancel", releasePointer);
els.canvas.addEventListener("lostpointercapture", releasePointer);

// ---------- Controles (RF-07) ----------

els.play.addEventListener("click", togglePlay);
els.practiceSpeed.addEventListener("change", () => {
  practiceRate = Number(els.practiceSpeed.value);
  if (engine instanceof PracticeEngine) {
    engine.setRate(practiceRate);
    syncAudio(engine.getSnapshot());
    progress?.sync(engine.getSnapshot(), practiceRate);
  }
  checkpoint?.();
});
els.practiceCountIn.addEventListener("change", rebuildEngine);
els.rhythm.addEventListener("change", () => {
  if (inputMode === "mic") els.rhythm.checked = false;
  checkpoint?.();
  wrongUntil.clear();
  rebuildEngine();
  updateAudioControls();
});
function restartSession(): void {
  if (mode === "practice") persistPoint(null);
  resumePrompt.hidden = true;
  closeFingeringEditor();
  resetPracticeFeedback();
  engine?.reset();
  audio.seek(engine?.getSnapshot().time ?? 0);
  pressed.clear();
  wrongUntil.clear();
}

els.restart.addEventListener("click", () => {
  restartSession();
  say(mode === "listen" ? msg("Reproducción reiniciada desde el inicio.") : msg("Práctica reiniciada desde la primera nota."), "info");
});

els.seek.addEventListener("input", () => {
  if (mode !== "listen" || !(engine instanceof ListenEngine)) return;
  engine.seek(Number(els.seek.value));
  audio.seek(engine.getSnapshot().time);
  syncAudio(engine.getSnapshot());
});

function togglePlay(): void {
  if (!engine || editingNote || mic.calibrating || (inputMode === "mic" && !mic.active)) return;
  audio.unlock();
  const state = engine.getSnapshot().state;
  if (state === "idle") {
    resumePrompt.hidden = true;
    engine.start();
  }
  else if (state === "running" || state === "waiting") engine.pause();
  else if (state === "paused") engine.resume();
  syncAudio(engine.getSnapshot());
}

window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && e.target === document.body && !helpOpen) {
    e.preventDefault();
    togglePlay();
  }
});

// ---------- Ajustes y ayuda ----------

function setSettingsOpen(open: boolean): void {
  els.settings.hidden = !open;
  els.settingsBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    $("closeSettings").focus();
    void pianoSettings.refresh();
  }
}
els.settingsBtn.addEventListener("click", () => setSettingsOpen(Boolean(els.settings.hidden)));
$("closeSettings").addEventListener("click", () => {
  setSettingsOpen(false);
  els.settingsBtn.focus();
});
document.addEventListener("pointerdown", (e) => {
  const target = e.target as Node;
  if (!els.settings.hidden && !els.settings.contains(target) && !els.settingsBtn.contains(target)) {
    setSettingsOpen(false);
  }
});
window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!els.settings.hidden) {
    setSettingsOpen(false);
    els.settingsBtn.focus();
  } else if (!helpOpen && !els.micSettings.hidden && !mic.calibrating) {
    openMicSettings(false);
    els.micOptions.focus();
  } else if (!helpOpen && !practiceOptions.hidden) {
    setOptionsOpen(false);
    practiceOptionsTitle.focus();
  }
});

/** La ayuda es otra vista de la misma página (#ayuda...): la práctica sigue en memoria, en pausa. */
let helpOpen = false;
function syncView(): void {
  const wantHelp = location.hash.startsWith("#ayuda");
  const returning = helpOpen && !wantHelp;
  if (wantHelp && !helpOpen) {
    fullscreen.leave();
    audio.stopPreview();
    audio.disconnectInput();
    setSettingsOpen(false);
    if (!mic.calibrating) openMicSettings(false);
    if (calibration) {
      endCalibration();
      say(msg("Calibración cancelada."), "info");
    }
    if (engine) {
      const s = engine.getSnapshot().state;
      if (s === "running" || s === "waiting") engine.pause();
    }
    pressed.clear();
  }
  helpOpen = wantHelp;
  els.help.hidden = !wantHelp;
  for (const v of els.practiceViews) v.hidden = wantHelp;
  if (wantHelp) {
    const section = location.hash === "#ayuda" ? null : document.getElementById(location.hash.slice(1));
    if (section instanceof HTMLDetailsElement && els.help.contains(section)) {
      section.open = true;
      section.querySelector("summary")?.focus({ preventScroll: true });
      section.scrollIntoView({ block: "start" });
    } else {
      els.help.scrollTop = 0;
      $("helpTitle").focus({ preventScroll: true });
    }
  } else if (returning) {
    const target = !els.micBar.hidden && !els.micRetry.hidden ? els.micRetry
      : song && !els.play.disabled ? els.play : $("helpLink");
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }
}
window.addEventListener("hashchange", syncView);
document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (link?.hash.startsWith("#ayuda") && link.hash === location.hash) syncView();
});
syncView();

// Al ocultar la pestaña se pausa para no perder el compás.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    audio.stopPreview();
    audio.disconnectInput();
    heldKeys.clear();
    pressed.clear();
  }
  if (document.hidden && engine) {
    const s = engine.getSnapshot().state;
    if (s === "running" || s === "waiting") engine.pause();
    audio.tick("paused", engine.getSnapshot().time, null, mode === "practice" ? practiceRate : 1);
  }
});

// ---------- Progreso y errores (RF-08) ----------

let visibleSummary: Session | null = null;
let visibleTrends: ReturnType<typeof passageTrends> | null = null;
let reviewBounds: { from: number; to: number } | null = null;

function resetPracticeFeedback(): void {
  visibleSummary = null;
  visibleTrends = null;
  reviewBounds = null;
  timingUntil = 0;
  sessionId = "";
  practiceReport.reset();
  $("laps").textContent = "0";
  els.practiceReport.hidden = true;
  els.reportDetails.open = false;
  lastCountInBeat = 0;
  els.countInDisplay.hidden = true;
}

function passageTime(seconds: number): string {
  const ticks = Math.round(seconds * 100);
  const fraction = String(ticks % 100).padStart(2, "0").replace(/0+$/, "");
  return formatDuration(Math.floor(ticks / 100)) + (fraction ? (locale() === "en-US" ? "." : ",") + fraction : "");
}

function passageLabel({ from, to }: { from: number; to: number }): string {
  return from === to ? passageTime(from) : `${passageTime(from)} – ${passageTime(to)}`;
}

async function saveAndCompare(session: Session, practice: PracticeEngine) {
  try {
    await saveSession(session);
  } catch {
    say(msg("No se guardó el historial. Revisa el almacenamiento del navegador."), "info");
    return;
  }
  const settings = session.progress;
  if (!settings?.input || !settings.rate || !session.groupErrors || !practiceKey(session) || visibleSummary !== session) return;
  let history: Session[];
  try {
    history = await transaction(["sessions"], "readonly", tx => tx.objectStore("sessions").getAll());
  } catch {
    say(msg("Se guardó la sesión, pero no se pudieron comparar los pasajes."), "info");
    return;
  }
  if (visibleSummary !== session || engine !== practice || els.practiceReport.hidden) return;
  visibleTrends = passageTrends(session, history, practice.groups);
  renderTrends(practice, settings);
}

function renderTrends(practice: PracticeEngine, settings: Progress) {
  if (!visibleTrends || !settings.input || !settings.rate) return;
  const { suggestions, improvements } = visibleTrends;
  const number = new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 });
  const focus = suggestions[0];
  if (focus) {
    const range = practiceReport.reviewRange(practice.groups, focus.time);
    if (range) {
      reviewBounds = range;
      $("practiceReportPrompt").textContent = msg("Repaso sugerido · ") + passageLabel(range);
      const change = focus.current === focus.before ? msg(" · Sin cambio por vuelta") :
        focus.current > focus.before ? msg(" · Por vuelta subieron de {0} a {1}", number.format(focus.before), number.format(focus.current)) : "";
      els.recurrence.textContent = msg("{0} en {1} · {2} sesiones comparables seguidas con {3} al {4} %{5}", errorLabels[focus.kind], passageTime(focus.time), focus.sessions, inputs[settings.input], settings.rate * 100, change);
      els.recurrence.hidden = false;
    }
  }
  const better = improvements[0];
  if (better) {
    els.improvement.textContent = msg("Mejoraste en {0} · {1} por vuelta de {2} a {3}", passageTime(better.time), errorLabels[better.kind], number.format(better.before), number.format(better.current));
    els.improvement.hidden = false;
  }
}

function showPracticeReport(practice: PracticeEngine, scope: "song" | "section" | "repeat", details?: Progress): void {
  const { laps, completed, wrong, timeouts } = practiceReport;
  const timing = details?.rhythm;
  if (!completed && !wrong && !timeouts && !timing?.missed) return;
  visibleTrends = null;
  els.recurrence.hidden = els.improvement.hidden = true;
  if (song) {
    sessionId ||= crypto.randomUUID?.() ?? Date.now() + "-" + Math.random();
    const groupErrors = practiceReport.groupErrors();
    visibleSummary = {
      id: sessionId, songId: currentSongId, name: song.name, date: Date.now(),
      scope, completed, wrong, timeouts, laps,
      ...(details && { progress: details }),
      ...(groupErrors && details && { groupErrors }),
    };
    void saveAndCompare(visibleSummary, practice);
  }
  renderReport(practice, scope, details);
  if (scope !== "repeat") els.practiceReport.scrollIntoView({ block: "nearest" });
}

function renderReport(practice: PracticeEngine, scope: Session["scope"], details?: Progress) {
  const { laps, completed, wrong, timeouts } = practiceReport;
  const timing = details?.rhythm;
  const range = practiceReport.reviewRange(practice.groups);
  reviewBounds = range;
  const title = scope === "repeat" ? `${laps} ${laps === 1 ? msg("vuelta completa") : msg("vueltas completas")}`
    : scope === "song" ? msg("Terminaste la canción") : msg("Terminaste el tramo");
  $("practiceReportTitle").textContent = timing ? msg("Ritmo · {0}", title) :
    `${title} · ${completed} ${completed === 1 ? msg("nota completada") : msg("notas completadas")}`;
  els.rhythmTotals.hidden = !timing;
  els.rhythmTotals.textContent = timing ? rhythmSummary(timing) : "";
  $("practiceReportPrompt").textContent = range ? msg("Fallos de esta sesión · {0}", passageLabel(range)) : msg("Sin errores registrados");
  els.reviewPassage.hidden = !range;
  els.playAgain.hidden = scope === "repeat";
  els.playAgain.classList.toggle("primary", !range);
  els.playAgain.classList.toggle("ghost", Boolean(range));
  els.reportDetails.hidden = !wrong && !timeouts && !rhythmErrors(timing);
  els.practiceReportTotals.textContent = timing ? msg("Notas tocadas: {0} · Teclas equivocadas: {1}", completed, wrong) :
    msg("Teclas equivocadas: {0} · Acordes fuera de tiempo: {1}", wrong, timeouts);
  const passages = practiceReport.hardestPassages().map(passage => {
    const item = document.createElement("li");
    const failures = passageErrors(passage);
    item.textContent = `${passageLabel(passage)} · ${failures} ${failures === 1 ? msg("fallo") : msg("fallos")}`;
    return item;
  });
  els.practiceReportPassages.replaceChildren(...passages);
  els.practiceReport.hidden = false;
  if (details) renderTrends(practice, details);
}

els.reviewPassage.addEventListener("click", () => {
  if (!(engine instanceof PracticeEngine)) return;
  const range = reviewBounds;
  if (!range) return;
  fullscreen.leave();
  practiceSection.prepareRepeat(engine.groups, range);
  pressed.clear();
  wrongUntil.clear();
  rebuildEngine();
  selectOptionsPanel("practiceSection");
  setOptionsOpen(true);
  els.play.focus();
});

els.playAgain.addEventListener("click", () => {
  restartSession();
  togglePlay();
  updatePanel(engine?.getSnapshot() ?? null);
  els.play.focus();
});

function updateCountIn(snap: EngineSnapshot | null): void {
  const beat = snap?.countInBeats ?? 0;
  els.countInDisplay.hidden = beat === 0 || snap?.state !== "running";
  if (beat === lastCountInBeat || (beat > 0 && snap?.state !== "running")) return;
  lastCountInBeat = beat;
  if (beat === 0) return;
  els.countInDisplay.textContent = String(beat);
  if (els.metronome.checked) return;
  audio.playUser({ midi: 37, time: snap?.time ?? 0, duration: 0.07, velocity: beat === 4 ? 0.65 : 0.4, program: 0, percussion: true });
}

const last = { state: "", done: "", errors: "", pct: -1, expected: "", play: "", listenTime: "" };

function setText(el: HTMLElement, key: keyof typeof last, value: string): void {
  if (last[key] === value) return;
  (last[key] as string) = value;
  el.textContent = value;
}

function updatePanel(snap: EngineSnapshot | null): void {
  const state = snap?.state ?? "idle";
  const counting = state === "running" && Boolean(snap?.countInBeats);
  const feedback = state === "running" && inRhythm() && performance.now() < timingUntil;
  const status = counting ? msg("Cuenta de entrada") : feedback ? timingLabels[lastTiming] : STATE_LABEL[state];
  setText(els.state, "state", inRhythm() ? msg("Ritmo · ") + status : status);
  setText(els.done, "done", snap ? `${snap.completedNotes} / ${snap.totalNotes}` : "0 / 0");
  setText(els.errors, "errors", String(snap?.errors ?? 0));
  els.errors.classList.toggle("has-errors", (snap?.errors ?? 0) > 0);

  const pct = Math.round((snap?.progress ?? 0) * 100);
  if (pct !== last.pct) {
    last.pct = pct;
    els.bar.style.width = `${pct}%`;
    els.pct.textContent = msg("{0} %", pct);
    els.progress.setAttribute("aria-valuenow", String(pct));
  }

  let expected = "—";
  if (mode === "practice" && snap && !counting && (state === "running" || state === "waiting")) {
    expected = snap.pendingMidis.map(noteName).join(" · ") || "—";
  }
  if (expected !== last.expected) els.expectedStat.hidden = expected === "—";
  setText(els.expected, "expected", expected);

  if (mode === "listen") {
    const time = snap?.time ?? 0;
    els.seek.value = String(time);
    const elapsed = formatDuration(Math.floor(time));
    const duration = formatDuration(song?.durationSec ?? 0);
    const display = `${state === "finished" ? duration : elapsed} / ${duration}`;
    if (display !== last.listenTime) {
      els.seek.setAttribute("aria-valuetext", display.replace(" / ", msg(" de ")));
      setText(els.listenTime, "listenTime", display);
    }
  }

  const playLabel =
    state === "idle" ? msg("Iniciar") : state === "paused" ? msg("Reanudar") : state === "finished" ? msg("Terminó") : msg("Pausar");
  if (playLabel !== last.play) {
    const playing = state === "running" || state === "waiting";
    fullscreen.setPlaying(playing);
    els.play.classList.toggle("playing", playing);
    setText(els.playLabel, "play", playLabel);
  }
  const chord = inputMode === "mic" && !els.micSequential.checked && state === "waiting"
    ? snap?.currentGroup?.midis ?? null : null;
  if (chord !== waitingChord) {
    waitingChord = chord;
    waitingSince = performance.now();
  }
  const stuck = Boolean(chord && chord.length >= 2 && performance.now() - waitingSince >= 5000);
  if (micInfo.stuck !== stuck) {
    micInfo.stuck = stuck;
    renderMicNotice();
  }
  enterFullscreen.disabled = Boolean(calibration) || mic.calibrating || (inputMode === "mic" && !mic.active);
  if (!els.practiceReport.hidden) els.playAgain.disabled = enterFullscreen.disabled || Boolean(editingNote);
  els.play.disabled = !engine || state === "finished" || Boolean(editingNote) || mic.calibrating ||
    (inputMode === "mic" && !mic.active);
}

renderKeysSelect();
updateModeControls();
updateAudioControls();

function refreshEditor(current: ParsedSong) {
  const note = els.fingeringNote.value;
  const track = els.fingeringTrack.value;
  const start = els.fingeringStart.value;
  const end = els.fingeringEnd.value;
  const pattern = els.patternEnd.value;
  const preview = !els.repetitionPreview.hidden;
  renderEditorOptions(current);
  els.fingeringNote.value = note;
  els.fingeringTrack.value = track;
  els.editFingering.textContent = msg("Cerrar editor");
  fingeringMessage(translatedNotice(els.fingeringStatus.textContent ?? ""));
  if (els.fingeringFragment.checked) {
    updateFingeringBounds();
    els.fingeringStart.value = start;
    els.fingeringEnd.value = end;
    updatePatternBounds();
    els.patternEnd.value = pattern;
    if (preview) renderRepetitions();
  }
}

// Cambiar el idioma solo actualiza la vista. No reconstruye la sesión ni vuelve a guardarla.
language.addEventListener("change", () => {
  const saved = setLanguage(language.value === "en" ? "en" : "es", true);
  renderPage();
  pianoSettings.render();
  renderKeysSelect();
  renderSongInfo();
  renderTracks();
  updateModeControls();
  updateAudioControls();
  $("volumeValue").textContent = msg("{0} %", els.volume.value);
  $("metronomeValue").textContent = msg("{0} %", els.metronomeVolume.value);
  els.calibrate.textContent = calibration ? msg("Cancelar calibración") : msg("Calibrar");
  els.connect.textContent = physicalConnected ? msg("Piano conectado") : msg("Conectar piano");
  const empty = els.devices.querySelector('option[value=""]');
  if (empty) empty.textContent = els.devices.disabled ? msg("Sin dispositivos") : msg("Elige un dispositivo");
  if (lastKey !== null) els.lastKey.textContent = msg("Tecla: {0} ({1})", noteName(lastKey), lastKey);
  if (currentAdaptation) showAdaptation(currentAdaptation);
  if (!resumePrompt.hidden) offerResume();
  practiceSection.refreshLabels();
  if (editingNote && song) refreshEditor(song);
  if (inputMode === "mic") {
    els.micState.textContent = MIC_LABEL[micInfo.state];
    els.micStatus.textContent = translatedNotice(els.micStatus.textContent ?? "");
    els.micCalibrate.textContent = mic.calibrating ? msg("Cancelar calibración") : msg("Calibrar sensibilidad");
    showHeardNotes(lastHeard);
    micFeedback("");
    void refreshMicDevices();
  }
  if (visibleSummary && !els.practiceReport.hidden && engine instanceof PracticeEngine) {
    renderReport(engine, visibleSummary.scope, visibleSummary.progress);
  }
  last.pct = -1;
  last.listenTime = "";
  updatePanel(engine?.getSnapshot() ?? null);
  if (!els.message.hidden) {
    const notice = translatedNotice(els.message.textContent ?? "");
    if (notice) els.message.textContent = notice;
    else els.message.hidden = true;
  }
  if (calibration?.step === "high") {
    say(msg("Tecla grave: {0}. Ahora pulsa la tecla MÁS AGUDA (la de más a la derecha).", noteName(calibration.low)));
  }
  if (!saved) say(msg("El idioma se aplicará solo durante esta sesión."));
});

// ---------- Bucle de dibujo ----------

function syncAudio(snap: EngineSnapshot): void {
  const ceiling = mode === "practice" && !inRhythm() ? snap.currentGroup?.time ?? null : null;
  audio.tick(snap.state, snap.time, ceiling, mode === "practice" ? practiceRate : 1, Boolean(snap.countInBeats));
}

function frame(now: number): void {
  engine?.update();
  const snap = engine?.getSnapshot() ?? null;
  if (snap) syncAudio(snap);
  updateCountIn(snap);
  for (const [midi, until] of wrongUntil) if (until <= now) wrongUntil.delete(midi);
  const visibleFingerings = mode === "practice" && (editingNote || els.showFingering.checked) ? fingerings : null;
  stage.render(snap, pressed, wrongUntil, now, visibleFingerings, editingNote);
  updatePanel(snap);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (!MidiInput.supported()) {
  say(
    msg("Este navegador no admite Web MIDI; podrás usar el teclado en pantalla. Para un piano real usa Chrome o Edge."),
    "info",
  );
}

// ---------- PWA: uso sin conexión ----------
const offline = $("offline");
function showNetworkStatus(): void {
  offline.hidden = navigator.onLine;
}
window.addEventListener("online", showNetworkStatus);
window.addEventListener("offline", showNetworkStatus);
showNetworkStatus();

const installApp = $("installApp");
let installPrompt: (Event & { prompt(): Promise<unknown> }) | null = null;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event as NonNullable<typeof installPrompt>;
  installApp.hidden = false;
});
installApp.addEventListener("click", async () => {
  const prompt = installPrompt;
  installPrompt = null;
  installApp.hidden = true;
  try {
    await prompt?.prompt();
  } catch {
    say(msg("Puedes instalar MIDICoach desde el menú del navegador."), "info");
  }
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installApp.hidden = true;
});
// Solo en la versión compilada: en desarrollo no existe sw.js y una caché estorbaría al editar.
if (import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void registerServiceWorker({
      swUrl: `${import.meta.env.BASE_URL}sw.js`,
      onOfflineReady: () =>
        say(msg("MIDICoach ya puede abrirse sin conexión. El sonido de piano solo estará disponible si ya lo cargaste."), "ok"),
      onUpdateReady: () => say(msg("Hay una versión nueva de MIDICoach. Se usará al recargar la página."), "info"),
    });
  });
}
