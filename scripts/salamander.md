# Preparar y comparar los bancos de piano

Los MP3 y el [inventario](../src/audio/expressive.json) ya forman parte del proyecto. La compilación normal no necesita Python. Para regenerarlos desde la raíz en PowerShell, usa Python 3.14 y reserva unos 4 GB para los archivos de trabajo. Primero instala las dependencias del proyecto con npm.

```powershell
python -m pip install --target node_modules/.piano-tools imageio-ffmpeg==0.8.2 numpy==2.5.5
$env:PYTHONPATH = "$PWD/node_modules/.piano-tools"
curl.exe -fL --retry 3 -C - -o node_modules/SalamanderGrandPianoV3_48khz24bit.tar.bz2 https://archive.org/download/SalamanderGrandPianoV3/SalamanderGrandPianoV3_48khz24bit.tar.bz2
python scripts/prepare-salamander.py
python scripts/convert-salamander.py
npm test
```

El primer script compara la huella SHA-1 con la publicada en [Internet Archive](https://archive.org/metadata/SalamanderGrandPianoV3) y extrae las 480 tomas de teclas. El segundo usa FFmpeg con libmp3lame, comprueba la decodificación y genera el inventario. La conversión se probó con FFmpeg 9.0.2 en Windows. Si reemplazas los MP3 publicados, cambia la carpeta de versión en el conversor y actualiza las pruebas para evitar reutilizar entradas antiguas de la caché.

## Selección y mezcla

El archivo distribuido como V3 incluye una cabecera SFZ que dice V2. La [atribución](../public/samples/salamander/ATTRIBUTION.txt) identifica el archivo exacto. Se compararon las 16 intensidades en Do2, Do4 y Do6. Los cuatro puntos de prueba caen en los siguientes intervalos de `SalamanderGrandPianoV3.sfz`.

| Toma | Intervalo SFZ | Referencia MIDI | Intervalo en MIDICoach |
| --- | --- | --- | --- |
| v1 | 1–26 | 20 | 1–35 |
| v6 | 47–50 | 50 | 36–67 |
| v11 | 81–88 | 85 | 68–102 |
| v15 | 113–120 | 120 | 103–127 |

Se conservan el inicio y el volumen de cada grabación. Las colas largas se funden entre 5,5 y 6 segundos para limitar el consumo de memoria. Los 120 MP3 suman 13 747 680 bytes y las muestras estéreo decodificadas a 48 kHz ocupan unos 261,5 MB en PCM de 32 bits, sin contar el resto de la aplicación. La duración cambia al transponer.

El inventario guarda el nivel RMS de los primeros 500 ms en dBFS. Para cada altura, el reproductor interpola ese nivel entre referencias y aplica la diferencia respecto a la toma elegida, con un refuerzo máximo de 10 dB. Si falta una toma, busca otra intensidad de la misma altura. Si no encuentra ninguna altura a tres semitonos o menos, recurre al sintetizador.

## Prueba de escucha

1. Ejecuta `node scripts/piano-demo.mjs` y carga `node_modules/piano-demo.mid` en Escuchar. Elige Ligero en Ajustes → Sonido → Piano, activa el audio y reproduce desde el principio. Repite con Expresivo al mismo volumen. El parámetro `?piano=expresivo` sigue disponible para abrir la prueba sin cambiar la preferencia guardada.
2. Compara Do2, Do4 y Do6 a intensidades 20, 50, 85 y 120, el crescendo de Do4, los acordes fuertes y el arpegio suave.
3. Ejecuta `npm run verify:practice` para Ligero. Para Expresivo usa `$env:MIDICOACH_PIANO = "expressive"` antes de ejecutar el mismo comando. Después quita la variable con `Remove-Item Env:MIDICOACH_PIANO`.

En Edge con OfflineAudioContext estéreo a 48 kHz y GmSynth al 70 %, el mismo pasaje dio −25,3 LUFS en Ligero y −25,8 LUFS en Expresivo. Los picos reales fueron −5,4 y −8,3 dBTP respectivamente. El ataque del grave se vuelve más brillante al subir la intensidad y el arpegio suave queda más tenue en Expresivo. En el crescendo se distingue el cambio de timbre sin un salto brusco de volumen. Los acordes no saturaron. Falta medir la carga y la reproducción sostenida en teléfonos físicos antes de cambiar el valor predeterminado.

## Memoria y almacenamiento

El reproductor ordena las notas de las pistas de piano y anticipa hasta 256 eventos desde la posición actual. A 48 kHz prepara hasta 21 tomas distintas por ventana. Usa tres tareas de carga y decodificación y hasta dos adicionales para guardar MP3 sin decodificarlos. Las solicitudes simultáneas de la misma muestra se comparten.

En Practicar y Ritmo se da prioridad a una toma por altura para las notas de los próximos 120 ms y luego se completan las cuatro intensidades de las teclas del usuario mientras haya espacio. El acompañamiento y Escuchar solo preparan la capa escrita en el archivo. La pantalla usa 0,75 como intensidad de referencia. La entrada MIDI usa la velocidad de ataque dividida por 127. Un Note On con velocidad cero libera la tecla.

Ejecuta `npm run verify:expression` para comprobar la aplicación compilada con Web MIDI simulado y Web Audio en Edge o Chrome. La prueba compara el nivel RMS del ataque de cada búfer con el inventario del banco Expresivo. Verifica un acorde transpuesto de Do1 a Do2 en un teclado de 61 teclas, repeticiones a varias intensidades, el resultado rítmico y la reproducción del archivo a su altura original.

El contador de descarga suma los bytes de MP3 recibidos en esta sesión por ambos bancos. Las lecturas desde Cache Storage no lo incrementan. El indicador de memoria suma los búferes PCM retenidos por el reproductor, con un objetivo de 48 MiB. Las voces en curso, los trabajos de decodificación y el resto del navegador pueden ocupar memoria adicional.

La caché de Ligero sigue siendo `mipiano-samples-v1`. Expresivo usa `mipiano-expressive-v1` y la subcarpeta `expressive-v1/`. Si cambias la versión, actualiza también las rutas y los nombres de caché en `src/audio/pianoFiles.ts` y `pwa/sw.template.js`. Las descargas manuales requieren Cache Storage en un contexto seguro. Si el navegador deniega espacio, la reproducción puede utilizar la respuesta de red sin guardarla.
