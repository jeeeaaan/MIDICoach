# MIDICoach 🎹

[Practice now](https://midicoach.jeandev.workers.dev/) · [Español](README.md)

A Progressive Web App (PWA) for practicing piano with MIDI files. The song pauses until you play the correct note or chord on your MIDI keyboard, allowing you to learn at your own pace.

## Features

- **MIDI file loading:** Practice with your own `.mid` or `.midi` files.
- **Interactive practice:** The song waits until you play the correct notes or chords before continuing.
- **Physical MIDI keyboard support:** Connect a compatible keyboard to detect the notes you play.
- **Playback controls:** Start, pause, resume, or restart a practice session.
- **Progress tracking:** Monitor your progress throughout the song.
- **Practice summary:** Choose **Practicar este tramo** to loop the passage with the most mistakes. Adjust the start and end before playing. Pause a loop to review your totals.
- **Installable application:** Designed as a PWA that can be installed on compatible devices.

## Back up your practice

Open **Biblioteca → Datos** to see estimated storage use and export a JSON backup. It includes MIDI files saved to your library, session summaries, fingerings and resume points. Keep the originals, especially for songs you opened without saving.

On another device, choose **Importar**, review any conflicts and select **Combinar**. Local data takes priority unless you choose to replace conflicting entries. Identical MIDI files are recognized even if renamed. Keyboard range and calibration stay on each device.

Use **Historial → Borrar sesión** to delete one summary or **Canciones → Quitar** to remove just the saved MIDI. To delete all data for one song, select it in **Datos** and confirm.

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

## Project Status

This project is under development. Features such as adapting songs to the keyboard's playable range and improving audio playback may still be undergoing testing.

## Goal

The goal of MIDICoach is to make it easy to practice piano with MIDI songs at your own pace.
