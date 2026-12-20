import "./style.css";
import type { PlayableNote } from "./audio/backing";
import { MicInput } from "./audio/micInput";
import { MIC_LOW, MIC_HIGH } from "./audio/pitch";
import { micNotice, type MicDisplayState, type MicNotice } from "./micNotice";
import { SongAudio } from "./audio/songAudio";
import { GmSynth } from "./audio/synth";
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
import type { ParsedSong } from "./midiFile";
import { MidiInput } from "./midiInput";
import type { StatusKind } from "./midiInput";
import { noteName } from "./noteNames";
import { PracticeReport } from "./practiceReport";
import { readPoint, writePoint, type ResumePoint } from "./resume";
import { setupLibrary } from "./library";
import { saveSession, type LibrarySong } from "./libraryStore";
import { PracticeSection } from "./practiceSection";
import { registerServiceWorker } from "./pwa";
import { Stage } from "./stage";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta #${id}`);
  return el as T;
};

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
  countInDisplay: $("countInDisplay"),
  practiceReport: $("practiceReport"),
  reportDetails: $<HTMLDetailsElement>("practiceReportDetails"),
  reviewPassage: $<HTMLButtonElement>("reviewPassage"),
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
  idle: "Listo",
  running: "Reproduciendo",
  waiting: "Esperando tu nota",
  paused: "En pausa",
  finished: "Completada",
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
const audio = new SongAudio({
  // Piano de muestras (Salamander Grand Piano, CC BY 3.0), servido desde public/ y por tanto local.
  pianoBaseUrl: `${import.meta.env.BASE_URL}samples/salamander/`,
  onPianoState: (state, message) => say(message, state === "ready" ? "ok" : "info"),
});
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
  stopFreePiano();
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
  const part = point.section ? (point.section.repeat ? "Repetición" : "Tramo") : "Canción";
  $("resumeDetails").textContent = `Última práctica · ${formatDuration(point.time)} · ${part} · ${point.rate * 100} %`;
}

function persistPoint(point: ResumePoint | null): void {
  if (!writePoint(currentSongId, point) && !storageWarning) {
    storageWarning = true;
    say("No se pudo actualizar el punto de práctica. Revisa el almacenamiento del navegador.", "info");
  }
}

$("continuePractice").addEventListener("click", () => {
  const point = readPoint(currentSongId);
  if (!song || !point || !point.tracks.every(id => song?.tracks.some(t => t.index === id))) {
    resumePrompt.hidden = true;
    say("El punto guardado ya no está disponible.", "info");
    return;
  }
  selectedTracks.clear();
  for (const track of point.tracks) selectedTracks.add(track);
  practiceRate = point.rate;
  els.practiceSpeed.value = String(point.rate);
  practiceSection.reset();
  els.practiceCountIn.checked = point.countIn;
  renderTracks();
  buildSession(point);
  setOptionsOpen(false);
  els.play.focus();
});

$("startFresh").addEventListener("click", () => {
  restartSession();
  els.play.focus();
});

// ---------- Audio de la canción ----------

function playable(n: NoteEvent, program: number, percussion: boolean, maxDuration = Infinity): PlayableNote {
  return {
    midi: n.midi,
    time: n.time,
    duration: Math.min(n.duration, maxDuration),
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

function updateAudioControls(): void {
  const available =
    SongAudio.supported() && (mode === "listen" || (physicalConnected && inputMode === "midi"));
  if (!available && audio.enabled) audio.disable();
  els.audio.disabled = !available;
  if (!available) els.audio.checked = false;
  els.volume.disabled = !els.audio.checked;
  els.listenAudio.disabled = !available;
  els.listenAudio.setAttribute("aria-pressed", String(els.audio.checked));
  els.listenAudio.title = els.audio.checked ? "Silenciar la canción" : "Activar el sonido de la canción";
  els.audioLabel.title = !SongAudio.supported()
    ? "Este navegador no admite audio web"
    : mode === "listen"
      ? "Escucha todas las pistas por las bocinas o audífonos, sin necesidad de un piano MIDI"
      : inputMode === "mic"
        ? "No disponible con el micrófono (evita el eco)"
        : physicalConnected
          ? "Escucha la canción por las bocinas o audífonos de la computadora"
          : "Conecta un teclado MIDI para activar el audio";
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
      say("No se pudo activar el audio. Revisa que el navegador permita reproducir sonido.", "error");
    }
  } else {
    audio.disable();
  }
  updateAudioControls();
});
els.volume.addEventListener("input", () => {
  audio.setVolume(Number(els.volume.value) / 100);
  $("volumeValue").textContent = els.volume.value + " %";
});

// ---------- Rango del teclado y adaptación de octavas ----------

let keyRange: KeyRange = loadRange(null) ?? DEFAULT_RANGE;
let deviceName: string | null = null;

function renderKeysSelect(): void {
  els.keys.replaceChildren();
  for (const p of KEYBOARD_PRESETS) {
    const label = p.keys === 88 ? "88 teclas (sin adaptar)" : `${p.keys} teclas`;
    els.keys.append(new Option(label, String(p.keys)));
  }
  const preset = presetForRange(keyRange);
  if (preset) els.keys.value = String(preset.keys);
  else {
    els.keys.append(new Option(`Calibrado: ${describeRange(keyRange)}`, "custom"));
    els.keys.value = "custom";
  }
}

function setRange(range: KeyRange, persist: boolean): void {
  const offered = !resumePrompt.hidden;
  const active = engine instanceof PracticeEngine && ["paused", "running", "waiting"].includes(engine.getSnapshot().state);
  const point = active ? readPoint(currentSongId) : null;
  keyRange = range;
  if (persist) saveRange(deviceName, range);
  renderKeysSelect();
  buildSession(point ?? undefined);
  if (offered) offerResume();
}

function showAdaptation(report: AdaptationReport): void {
  if (report.adaptedNotes === 0 && report.omittedNotes === 0) {
    els.adapt.hidden = true;
    return;
  }
  const parts: string[] = [];
  if (report.adaptedNotes > 0) {
    const oct = report.maxOctaves === 1 ? "una octava" : `hasta ${report.maxOctaves} octavas`;
    const count = report.adaptedNotes;
    parts.push(`${count === 1 ? "se movió 1 nota" : `se movieron ${count} notas`} ${oct}`);
  }
  if (report.omittedNotes > 0) {
    parts.push(
      `${report.omittedNotes} de ${report.totalNotes} notas no caben y se omiten ` +
        (mode === "listen"
          ? "(se ven en rojo y siguen sonando con su altura original)"
        : "(se ven en rojo y no detienen la práctica)"),
    );
  }
  const text = `Canción adaptada a tu teclado de ${describeRange(keyRange)}: ${parts.join("; ")}.`;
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
  els.calibrate.textContent = "Calibrar";
}

els.calibrate.addEventListener("click", () => {
  if (calibration) {
    endCalibration();
    say("Calibración cancelada.", "info");
    return;
  }
  if (engine) {
    const s = engine.getSnapshot().state;
    if (s === "running" || s === "waiting") engine.pause();
  }
  calibration = { step: "low", low: 0 };
  setSettingsOpen(false);
  els.calibrate.textContent = "Cancelar calibración";
  say("Calibración: pulsa en tu piano la tecla MÁS GRAVE (la de más a la izquierda).", "info");
});

function calibrationKey(midi: number): void {
  if (!calibration) return;
  if (calibration.step === "low") {
    calibration = { step: "high", low: midi };
    say(`Tecla grave: ${noteName(midi)}. Ahora pulsa la tecla MÁS AGUDA (la de más a la derecha).`, "info");
    return;
  }
  const range = { lo: calibration.low, hi: midi };
  if (!isUsableRange(range)) {
    say(
      midi <= calibration.low
        ? "La tecla aguda debe estar a la derecha de la grave. Pulsa de nuevo la más aguda."
        : "El rango es demasiado corto (mínimo 12 teclas). Pulsa de nuevo la tecla más aguda.",
      "error",
    );
    return;
  }
  endCalibration();
  setRange(range, true);
  say(`Teclado calibrado: ${describeRange(range)}.`, "ok");
}

function renderSongInfo(): void {
  if (!song) return;
  const bpm = song.bpm ? ` · ${song.bpm} BPM` : "";
  const strong = document.createElement("strong");
  strong.textContent = song.name;
  els.songInfo.replaceChildren(
    strong,
    ` · ${formatDuration(song.durationSec)}${bpm} · ${song.totalNotes} notas · ` +
      `${song.tracks.length} ${song.tracks.length === 1 ? "pista" : "pistas"}`,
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
        say("Debe quedar al menos una pista seleccionada.", "info");
        return;
      }
      rebuildEngine();
    });
    const name = document.createElement("span");
    name.textContent = t.name;
    const small = document.createElement("small");
    small.textContent = `${t.noteCount} notas`;
    label.append(box, name, small);
    els.tracks.append(label);
  }
}

function rebuildEngine(): void {
  buildSession();
}

function buildSession(point?: ResumePoint): void {
  checkpoint = null;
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
  let next: PracticeEngine | ListenEngine;
  if (mode === "listen") {
    next = new ListenEngine(notes, song.durationSec);
    audio.setUserPrograms([]);
    audio.setBacking(buildListenBacking());
  } else {
    const practice = new PracticeEngine(sessionNotes, {
      repeat: section?.repeat,
      leadInSec: section ? 0 : undefined,
      countInBeatSec: section && els.practiceCountIn.checked ? 60 / (song.bpm ?? 120) : undefined,
    });
    practice.setRate(practiceRate);
    practice.setSequentialChord(inputMode === "mic" && els.micSequential.checked);
    if (point) {
      if (practice.restorePaused(point.time, point.errors)) {
        practiceReport.restore(point.report);
        sessionId = point.sessionId;
        $("laps").textContent = String(practiceReport.laps);
        audio.seek(practice.getSnapshot().time);
      } else {
        say("No hay notas disponibles en este rango. Prueba otro teclado.", "info");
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
        section: section ? { from: section.from, to: section.to, repeat: section.repeat } : undefined,
      });
    };
    next = practice;
    audio.setUserPrograms([...selectedTracks].map((i) => programByTrack.get(i) ?? 0));
    const backing = buildBacking(sessionOmitted);
    audio.setBacking(section ? backing.filter(inSection) : backing);
    unsubscribe = practice.subscribe((ev) => {
      practiceReport.record(ev);
      if (ev.type === "groupCompleted" && ev.group.index === practice.groups.length - 1) {
        practiceReport.laps++;
        $("laps").textContent = String(practiceReport.laps);
      }
      if (ev.type === "finished") persistPoint(null);
      else if (ev.type === "groupCompleted" || ev.type === "wrongNote" || ev.type === "chordWindowExpired" ||
        (ev.type === "stateChange" && (ev.previous === "idle" || ev.state === "paused"))) checkpoint?.();
      if (ev.type === "stateChange" && section?.repeat) {
        if (ev.state === "paused") showPracticeReport(practice, "repeat");
        else els.practiceReport.hidden = true;
      }
      if (ev.type === "noteMatched") {
        // La tecla acertada suena con el instrumento de su pista (máx. 3 s).
        for (const n of ev.group.notes) {
          if (n.midi === ev.midi) {
            const note = playable(n, programByTrack.get(n.track ?? -1) ?? 0, false);
            audio.playUser({ ...note, duration: Math.min(note.duration / practiceRate, 3) });
          }
        }
      } else if (ev.type === "wrongNote") wrongUntil.set(ev.midi, performance.now() + 350);
      else if (ev.type === "loopRestarted") {
        audio.seek(practice.getSnapshot().time);
        wrongUntil.clear();
      } else if (ev.type === "finished") {
        showPracticeReport(practice, section ? "section" : "song");
      }
    });
  }
  engine = next;
  updateMicRange();
  stage.setNotes(sessionNotes, next.groups, sessionOmitted, notes);
  els.play.disabled = false;
  els.restart.disabled = false;
  updateModeControls();
}

function updateModeControls(): void {
  els.mode.value = mode;
  $("optionsLabel").textContent = mode === "listen" ? "Pistas" : "Opciones";
  practiceOptionsTitle.title = mode === "listen" ? "Pistas de la canción" : "Opciones de práctica";
  optionPicker.hidden = mode !== "practice";
  if (mode === "listen") selectOptionsPanel("tracks");
  els.tracks.setAttribute("aria-label", mode === "listen" ? "Pistas de la canción" : "Pistas a practicar");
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
  if (micOption) micOption.disabled = mode === "listen" || !MicInput.supported();
  els.progress.parentElement?.setAttribute(
    "title",
    mode === "listen" ? "Posición y duración de la canción" : "Porcentaje de notas completadas",
  );
  for (const box of els.tracks.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
    box.disabled = mode === "listen";
    box.closest("label")?.setAttribute(
      "title",
      mode === "listen" ? "Las pistas se seleccionan solo para Practicar; Escuchar muestra y reproduce todas" : "Pista que quieres practicar",
    );
  }
}

function setMode(next: AppMode): void {
  if (next === mode) return;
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
    say("Selecciona un archivo con extensión .mid o .midi.", "error");
    return false;
  }
  try {
    const data = await file.arrayBuffer();
    if (request !== songRequest) return false;
    const parsed = parseMidi(data, file.name);
    loadSong(parsed, midiFingeringKey(data), { data, fileName: file.name });
    say(`Cargado: ${parsed.name}.`, "ok");
    return true;
  } catch (err) {
    if (request !== songRequest) return false;
    say(
      err instanceof MidiParseError ? err.message : "No se pudo abrir el archivo seleccionado.",
      "error",
    );
    return false;
  }
}

setupLibrary(() => {
  setSettingsOpen(false);
  stopFreePiano();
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
  els.editFingering.textContent = "Editar digitación";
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
  els.missingFingerCount.textContent = count === 1 ? "1 nota pendiente" : `${count} notas pendientes`;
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
    ? "Hay notas fuera del teclado. Vuelve a generar la pista o el fragmento para adaptar las sugerencias." : "");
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
  for (const group of fingeringGroups(selectedFingeringTrackNotes())) {
    const time = group.time.toFixed(3);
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

$("previewRepetitions").addEventListener("click", () => {
  const { changed, matched, edits } = repetitionPlan();
  els.repetitionPreview.textContent = els.patternEnd.selectedIndex < 0
    ? "Elige un tramo con un final igual o posterior al inicio."
    : `Repeticiones encontradas: ${matched}. Con cambios: ${changed}. Notas que se actualizarán: ${edits.size}.`;
  els.repetitionPreview.hidden = false;
  els.applyRepetitions.hidden = edits.size === 0;
});

els.applyRepetitions.addEventListener("click", () => {
  if (els.applyRepetitions.hidden) return;
  const { edits, changed } = repetitionPlan();
  for (const [id, value] of edits) songFingering.manual.set(id, value);
  persistFingering(`Repeticiones actualizadas: ${changed}. Notas cambiadas: ${edits.size}.`);
  selectFingeringNote();
});

els.editFingering.addEventListener("click", () => {
  if (editingNote) {
    closeFingeringEditor();
    return;
  }
  if (!song || !engine || mode !== "practice") return;
  const snap = engine.getSnapshot();
  if (snap.state === "running" || snap.state === "waiting") engine.pause();
  if (calibration) endCalibration();
  const tracks = song.tracks.filter((track) => selectedTracks.has(track.index));
  const trackNames = new Map(tracks.map((track) => [track.index, track.name]));
  editorNotes = [...playableNotes].sort((a, b) => a.time - b.time || a.midi - b.midi);
  const options = document.createDocumentFragment();
  for (const [index, note] of editorNotes.entries()) {
    const seconds = note.time.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    options.append(new Option(`${index + 1}. ${noteName(note.midi)} · ${seconds} s · ${trackNames.get(note.track ?? -1) ?? ""}`, note.sourceId));
  }
  els.fingeringNote.replaceChildren(options);
  refreshMissingFingers();
  const nextIndex = editorNotes.findIndex((note) => note.time >= snap.time);
  els.fingeringNote.selectedIndex = nextIndex < 0 ? editorNotes.length - 1 : nextIndex;
  selectFingeringNote();
  els.fingeringTrack.replaceChildren(...tracks.map((track) => new Option(track.name, String(track.index))));
  els.fingeringTrack.value = String(editorNotes[els.fingeringNote.selectedIndex]?.track ?? tracks[0]?.index);
  selectAutomaticHand();
  els.fingeringEditor.hidden = false;
  els.editFingering.textContent = "Cerrar editor";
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
    fingeringMessage("El navegador no pudo guardar la digitación. Los cambios están disponibles durante esta sesión.");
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
    fingeringMessage("Esta pista no tiene notas tocables en el rango actual.");
    return;
  }
  const hand = els.automaticHand.value as GenerationHand;
  const fragment = els.fingeringFragment.checked
    ? { start: Number(els.fingeringStart.value), end: Number(els.fingeringEnd.value) }
    : undefined;
  if (fragment && fragment.start > fragment.end) {
    fingeringMessage("Elige un final igual o posterior al inicio del fragmento.");
    return;
  }

  const { applied, skipped } = generateTrackFingering(
    songFingering, notes, Number(els.fingeringTrack.value), keyRange, hand, fragment,
  );
  const coverage = skipped > 0 ? ` Notas sin propuesta: ${skipped}.` : "";
  persistFingering(`Sugerencias aplicadas: ${applied}.${coverage}`);
  selectFingeringNote();
});

// ---------- Piano (RF-03) ----------

/** Teclas del piano MIDI o del teclado en pantalla. En modo micrófono no avanzan la práctica. */
function noteOn(midi: number): void {
  pressed.add(midi);
  els.lastKey.textContent = `Tecla: ${noteName(midi)} (${midi})`;
  if (calibration) {
    calibrationKey(midi);
    return;
  }
  if (mode === "practice" && inputMode === "midi" && engine instanceof PracticeEngine) {
    engine.noteOn(midi, performance.now());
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
    els.micDevice.replaceChildren(new Option("Predeterminado del sistema", ""));
    for (const [index, device] of inputs.entries()) {
      if (device.deviceId === "default" || device.deviceId === "communications") continue;
      els.micDevice.add(new Option(device.label || `Micrófono ${index + 1}`, device.deviceId));
    }
    const selected = micLost ?? mic.deviceId;
    if (Array.from(els.micDevice.options).some(option => option.value === selected)) els.micDevice.value = selected;
    if (micInfo.state === "disconnected" && micLost !== null && inputs.some(d => !micLost || d.deviceId === micLost)) {
      switchMic(micLost);
    }
  } catch {
    els.micDevice.replaceChildren(new Option("Predeterminado del sistema", ""));
  }
}

function switchMic(id: string): void {
  engine?.pause();
  deviceQuery++;
  mic.stop();
  void mic.start(id);
}

function showHeardNotes(notes: readonly number[]): void {
  const label = "Se oye: " + (notes.map(noteName).join(" ") || "—");
  if (els.micNote.textContent !== label) els.micNote.textContent = label;
}

function micFeedback(message: string, uncertain = false): void {
  micInfo.feedback = message;
  micInfo.uncertain = uncertain;
  renderMicNotice();
}

const MIC_LABEL: Record<MicDisplayState, string> = {
  off: "Apagado",
  starting: "Conectando",
  listening: "Escuchando",
  calibrating: "Calibrando",
  disconnected: "Sin conexión",
  error: "Error",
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
  els.micCalibrate.textContent = state === "calibrating" ? "Cancelar calibración" : "Calibrar sensibilidad";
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
    engine.noteOn(midi, now);
  }
}

const mic = new MicInput({
  onDisconnect: id => {
    if (inputMode !== "mic") return;
    engine?.pause();
    micLost = id;
    setMicStatus("disconnected", "También puedes elegir otra entrada.");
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
    if (extra !== null) micFeedback("Posible tecla extra · " + noteName(extra));
    else if (!heard.length) micFeedback("", true);
    else micFeedback((missing.length === 1 ? "Falta " : "Faltan ") + missing.map(noteName).join(" + "));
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
    if (group) micFeedback(group.midis.includes(midi) ? "" : `Tecla equivocada · ${noteName(midi)}`);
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
      link.textContent = "Ayuda del micrófono";
      els.message.append(" ", link);
    }
  },
});

function setInputMode(next: InputMode): void {
  if (next === "mic" && mode === "listen") {
    els.inputMode.value = inputMode;
    say("El micrófono solo se usa en el modo Practicar.", "info");
    return;
  }
  if (next === inputMode) return;
  inputMode = next;
  stopFreePiano();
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

if (!MicInput.supported()) {
  const option = els.inputMode.querySelector<HTMLOptionElement>('option[value="mic"]');
  if (option) {
    option.disabled = true;
    option.title = "Este navegador no permite usar el micrófono";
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
  say("Pulsa Iniciar. En el último acorde mantén Do, Mi y Sol y añade La cuando llegue al teclado.", "info");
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

function noteOff(midi: number): void {
  pressed.delete(midi);
}

let lastSelectedDevice: string | null = null;
const midiInput = new MidiInput({
  onNoteOn: (midi) => noteOn(midi),
  onNoteOff: (midi) => noteOff(midi),
  onStatus: (text, kind) => {
    say(text, kind);
    els.connect.textContent = kind === "ok" ? "Piano conectado" : "Conectar piano";
  },
  onDevices: (devices, selectedId) => {
    // Al cambiar o perder el piano no llegarán sus Note Off: se sueltan las teclas marcadas.
    if (selectedId !== lastSelectedDevice) {
      lastSelectedDevice = selectedId;
      pressed.clear();
    }
    els.devices.replaceChildren();
    if (devices.length === 0) {
      els.devices.append(new Option("Sin dispositivos", ""));
      els.devices.disabled = true;
      els.connect.textContent = "Conectar piano";
      physicalConnected = false;
      updateAudioControls();
      return;
    }
    if (selectedId === null) els.devices.append(new Option("Elige un dispositivo", "", true, true));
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
let freePiano: { ctx: AudioContext; synth: GmSynth } | null = null;
function stopFreePiano(): void {
  if (!freePiano) return;
  void freePiano.ctx.close().catch(() => {});
  freePiano = null;
}

function soundFreeKey(midi: number): void {
  if (song || calibration || inputMode === "mic" || !SongAudio.supported()) return;
  if (!freePiano) {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    freePiano = { ctx, synth: new GmSynth(ctx) };
  }
  const { ctx, synth } = freePiano;
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  synth.playNote(ctx.currentTime, { midi, time: 0, duration: 0.45, velocity: 0.75, program: 0, percussion: false });
}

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
  soundFreeKey(midi);
  noteOn(midi);
});
const releasePointer = (e: PointerEvent) => {
  const midi = activePointers.get(e.pointerId);
  if (midi === undefined) return;
  activePointers.delete(e.pointerId);
  noteOff(midi);
};
els.canvas.addEventListener("pointerup", releasePointer);
els.canvas.addEventListener("pointercancel", releasePointer);

// ---------- Controles (RF-07) ----------

els.play.addEventListener("click", () => {
  audio.unlock();
  togglePlay();
});
els.practiceSpeed.addEventListener("change", () => {
  practiceRate = Number(els.practiceSpeed.value);
  if (engine instanceof PracticeEngine) engine.setRate(practiceRate);
  checkpoint?.();
});
els.practiceCountIn.addEventListener("change", rebuildEngine);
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
  say(mode === "listen" ? "Reproducción reiniciada desde el inicio." : "Práctica reiniciada desde la primera nota.", "info");
});

els.seek.addEventListener("input", () => {
  if (mode !== "listen" || !(engine instanceof ListenEngine)) return;
  engine.seek(Number(els.seek.value));
  audio.seek(engine.getSnapshot().time);
});

function togglePlay(): void {
  if (!engine || editingNote || mic.calibrating || (inputMode === "mic" && !mic.active)) return;
  const state = engine.getSnapshot().state;
  if (state === "idle") {
    resumePrompt.hidden = true;
    engine.start();
  }
  else if (state === "running" || state === "waiting") engine.pause();
  else if (state === "paused") engine.resume();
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
  if (open) $("closeSettings").focus();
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
    setSettingsOpen(false);
    if (!mic.calibrating) openMicSettings(false);
    if (calibration) {
      endCalibration();
      say("Calibración cancelada.", "info");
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
  if (document.hidden) stopFreePiano();
  if (document.hidden && engine) {
    const s = engine.getSnapshot().state;
    if (s === "running" || s === "waiting") engine.pause();
    audio.tick("paused", engine.getSnapshot().time, null, mode === "practice" ? practiceRate : 1);
  }
});

// ---------- Progreso y errores (RF-08) ----------

function resetPracticeFeedback(): void {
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
  return formatDuration(Math.floor(ticks / 100)) + (fraction ? "," + fraction : "");
}

function passageLabel({ from, to }: { from: number; to: number }): string {
  return from === to ? passageTime(from) : `${passageTime(from)} – ${passageTime(to)}`;
}

function showPracticeReport(practice: PracticeEngine, scope: "song" | "section" | "repeat"): void {
  const { laps, completed, wrong, timeouts } = practiceReport;
  if (!completed && !wrong && !timeouts) return;
  if (song) {
    sessionId ||= crypto.randomUUID?.() ?? Date.now() + "-" + Math.random();
    void saveSession({
      id: sessionId, songId: currentSongId, name: song.name, date: Date.now(),
      scope, completed, wrong, timeouts, laps,
    }).catch(() => say("No se guardó el historial. Revisa el almacenamiento del navegador.", "info"));
  }
  const range = practiceReport.reviewRange(practice.groups);
  const title = scope === "repeat" ? `${laps} ${laps === 1 ? "vuelta completa" : "vueltas completas"}`
    : scope === "song" ? "Terminaste la canción" : "Terminaste el tramo";
  $("practiceReportTitle").textContent = `${title} · ${completed} ${completed === 1 ? "nota completada" : "notas completadas"}`;
  $("practiceReportPrompt").textContent = range ? `Tramo para repasar · ${passageLabel(range)}` : "Sin errores registrados";
  els.reviewPassage.hidden = !range;
  els.playAgain.hidden = scope === "repeat";
  els.playAgain.classList.toggle("primary", !range);
  els.playAgain.classList.toggle("ghost", Boolean(range));
  els.reportDetails.hidden = !wrong && !timeouts;
  els.practiceReportTotals.textContent = `Teclas equivocadas: ${wrong} · Acordes fuera de tiempo: ${timeouts}`;
  const passages = practiceReport.hardestPassages().map(passage => {
    const item = document.createElement("li");
    const failures = passage.wrong + passage.timeouts;
    item.textContent = `${passageLabel(passage)} · ${failures} ${failures === 1 ? "fallo" : "fallos"}`;
    return item;
  });
  els.practiceReportPassages.replaceChildren(...passages);
  els.practiceReport.hidden = false;
  if (scope !== "repeat") els.practiceReport.scrollIntoView({ block: "nearest" });
}

els.reviewPassage.addEventListener("click", () => {
  if (!(engine instanceof PracticeEngine)) return;
  const range = practiceReport.reviewRange(engine.groups);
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
  audio.unlock();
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
  setText(els.state, "state", counting ? "Cuenta de entrada" : STATE_LABEL[state]);
  setText(els.done, "done", snap ? `${snap.completedNotes} / ${snap.totalNotes}` : "0 / 0");
  setText(els.errors, "errors", String(snap?.errors ?? 0));
  els.errors.classList.toggle("has-errors", (snap?.errors ?? 0) > 0);

  const pct = Math.round((snap?.progress ?? 0) * 100);
  if (pct !== last.pct) {
    last.pct = pct;
    els.bar.style.width = `${pct}%`;
    els.pct.textContent = `${pct} %`;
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
      els.seek.setAttribute("aria-valuetext", display.replace(" / ", " de "));
      setText(els.listenTime, "listenTime", display);
    }
  }

  const playLabel =
    state === "idle" ? "Iniciar" : state === "paused" ? "Reanudar" : state === "finished" ? "Terminó" : "Pausar";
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

// ---------- Bucle de dibujo ----------

function frame(now: number): void {
  engine?.update();
  const snap = engine?.getSnapshot() ?? null;
  if (snap) {
    const ceiling = mode === "practice" ? snap.currentGroup?.time ?? null : null;
    audio.tick(snap.countInBeats ? "idle" : snap.state, snap.time, ceiling, mode === "practice" ? practiceRate : 1);
  }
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
    "Este navegador no admite Web MIDI; podrás usar el teclado en pantalla. Para un piano real usa Chrome o Edge.",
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
    say("Puedes instalar MIDICoach desde el menú del navegador.", "info");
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
        say("MIDICoach ya puede abrirse sin conexión. El sonido de piano solo estará disponible si ya lo cargaste.", "ok"),
      onUpdateReady: () => say("Hay una versión nueva de MIDICoach. Se usará al recargar la página.", "info"),
    });
  });
}
