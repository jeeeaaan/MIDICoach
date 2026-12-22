# MIDICoach 🎹

[Practice now](https://midicoach.jeandev.workers.dev/) · [Español](README.md)

A Progressive Web App (PWA) for practicing piano with MIDI files. The song pauses until you play the correct note or chord on your MIDI keyboard, allowing you to learn at your own pace.

The app starts in Spanish. Open **Ajustes → Idioma** and select **English**. To switch back, choose **Settings → Language → Español**. Both languages work offline. Your browser remembers the language locally. Switching language changes note names from Do, Re, Mi to C, D, E while keeping your place, file names and track names.

## Features

- **MIDI file loading:** Practice with your own `.mid` or `.midi` files.
- **Interactive practice:** The song waits until you play the correct notes or chords before continuing.
- **Physical MIDI keyboard support:** Connect a compatible keyboard to detect the notes you play.
- **Playback controls:** Start, pause, resume, or restart a practice session.
- **Progress tracking:** Monitor your progress throughout the song.
- **Practice summary:** Choose **Practice this section** to prepare a review loop. Adjust the boundaries and speed before playing. Pause the loop to review your totals.
- **Installable application:** Designed as a PWA that can be installed on compatible devices.

## Rhythm practice

Open **Options → Rhythm**, enable **Practice with rhythm** and press **Start**. The song keeps moving even when you miss notes. Use MIDI or the on-screen keyboard. Changing this option restarts the attempt. Turn it off to return to self-paced practice.

Play within 80 ms of the beat for an on-time result. Attacks more than 80 ms and up to 200 ms from the beat register as early or late. Each chord counts once, based on the key farthest from the beat. An incomplete chord counts as one miss. Notes outside the adapted range are excluded. Microphone input remains available in self-paced practice only.

## Metronome

Turn on **Settings → Sound → Metronome** and adjust its volume. It starts off and works in self-paced practice, rhythm practice and listening mode, even with song audio off and no piano connected. Use headphones with microphone input so the microphone does not pick up the clicks.

A higher click marks the first beat of each bar. The metronome follows tempo, time signature and playback speed. It falls silent during pauses and while the song waits for a note. The four count-in beats use the tempo and meter at the start of the selected section.

## Progress by song

In **Library → History**, filter by song and date range to see sessions and active practice time. Waiting for a note or chord counts as practice. Pauses, count-ins and **Listen** are excluded.

Each attempt is compared with the previous one in the selected period that matches the song, section, practice type, tracks, speed, keyboard range, count-in and input. Errors include wrong keys plus chord timeouts in self-paced practice or early, late and missed events in rhythm practice. Averages only include completed laps. Totals include the current lap too. Older sessions keep their original data.

## Review across sessions

If the same kind of error occurs at the same note or chord in two consecutive comparable sessions, the summary explains where and why to review. Choose **Practice this section** to prepare an A–B loop. Complete a lap and pause to check whether errors per lap went down. You can narrow the section around the same chord. Keep the tracks, speed, mode, range, count-in and input unchanged for a comparison.

Open **Library → History → Errors by passage** for wrong keys, chord timeouts and timing errors. Partial laps appear separately. Older summaries without this detail remain available and are excluded from passage comparisons.

## Back up your practice

Open **Library → Data** to see estimated storage use and export a JSON backup. It includes MIDI files saved to your library, session summaries, fingerings and resume points. Keep the originals, especially for songs you opened without saving.

On another device, choose **Import**, review any conflicts and select **Merge**. Local data takes priority unless you choose to replace conflicting entries. Identical MIDI files are recognized even if renamed. Keyboard range and calibration stay on each device.

Use **History → Delete session** to delete one summary or **Songs → Remove** to remove just the saved MIDI. To delete all data for one song, select it in **Data** and confirm.

## Technologies

- TypeScript
- Vite
- HTML and CSS
- Web MIDI API
- Progressive Web App (PWA)

## Getting Started

Make sure you have [Node.js](https://nodejs.org/) installed.

1. Clone the repository or download the project.
2. Open a terminal in the project directory.
3. Install the dependencies:

   ```bash
   npm install
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

5. Open the URL displayed in your terminal in a compatible browser.

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts the development server. |
| `npm run build` | Checks TypeScript and builds the production version. |
| `npm run test` | Runs the automated tests. |
| `npm run typecheck` | Checks TypeScript types. |
| `npm run preview` | Previews the production build locally. |

## How to Use

1. Open MIDICoach in a compatible browser.
2. Use the on-screen keyboard or connect your MIDI keyboard and grant access when prompted.
3. Load a MIDI file or try the demo song.
4. Select the tracks you want to practice.
5. Start practicing and play the indicated notes or chords.
6. The song continues when you play the expected notes correctly.

## Requirements and Compatibility

- You can use the on-screen keyboard without any additional hardware.
- A physical MIDI keyboard requires a browser with Web MIDI support.
- Experimental microphone input may have trouble recognizing some chords.

Web MIDI support depends on the browser and operating system. A compatible desktop browser is recommended.

## Piano sound and offline practice

Connect your MIDI keyboard and turn on **Settings → Sound → Audio**. In Practice
and Rhythm, each correct key responds to how hard you play it. Try playing a
soft bass note and bringing out the melody in the same chord. Expressive also
changes the tone. Velocity has no effect on scoring and is not stored in practice
history. Backing tracks and Listen retain the velocities in the MIDI file.
The welcome keyboard uses the selected piano. On-screen keys use a fixed velocity.

Hold a key to let it ring. The sustain pedal (CC64) keeps released notes sounding
on its MIDI channel. Lifting the pedal leaves held keys sounding. Each sample
decays to its natural end. Listen and backing tracks use the pedal in the file,
including after a seek. Chord scoring still depends on key presses.

Under **Settings → Sound → Piano**, enable **Pedal resonance** to add body while
the sustain pedal is down, or **Room reverb** for a short stereo decay.
**Dry sound** turns both off without changing sustain or volume. It is the
initial setting. The app remembers both choices on this device. The metronome
and drums stay dry. Neither effect needs additional recordings.
Run `npm run verify:mix` to compare the four mixes in Edge or Chrome.

Under **Settings → Sound → Piano**, choose Light (30 samples, 2.01 MB total)
or Expressive (120 samples, 13.75 MB). Light is the default. Your selection is
saved on this device and you can switch during playback. The player loads upcoming
notes on demand. Choose **Save offline** to download the entire piano. You can
pause, resume or retry. **Free up space** removes only the selected piano’s saved
samples, keeping the other piano, MIDI files and practice data. Both banks use Alexander
Holm's Salamander Grand Piano V3 under CC BY 3.0. See [credits and changes](public/samples/salamander/ATTRIBUTION.txt).

**Update piano** keeps the previous download until the new version is complete.
If a recording is missing, the app tries another layer, the previous piano or
the basic sound. See [how to register a piano](scripts/pianos.md) (in Spanish).

## Project Status

This project is under development. Features such as adapting songs to the keyboard's playable range and improving audio playback may still be undergoing testing.

## Goal

The goal of MIDICoach is to make it easy to practice piano with MIDI songs at your own pace.
