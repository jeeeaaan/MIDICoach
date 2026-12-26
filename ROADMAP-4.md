# MIDICoach · Roadmap 4

**Objetivo** — Conseguir que el piano responda con un timbre distinto al tocar suave o fuerte, que las notas se apaguen de forma natural y que la práctica siga siendo fluida en teléfonos y ordenadores.

Este ciclo continúa el [tercer roadmap](ROADMAP-3.md). La primera entrega será **Salamander Grand Piano V3 de 4 capas y 120 muestras**. El piano actual seguirá disponible como opción ligera. La mejora se evaluará por escucha y por su coste en descarga, memoria y tiempo de respuesta.

## 1. Salamander de 4 capas y 120 muestras

Hoy usamos 30 MP3 de Tone.js que ocupan 2 012 677 bytes y representan una única intensidad. Conservaremos esas 30 alturas de referencia y elegiremos cuatro grabaciones distintas de cada una. Las notas intermedias seguirán usando la muestra más cercana con la velocidad de reproducción ajustada.

- [x] Obtener el [banco original de Alexander Holm](https://archive.org/details/SalamanderGrandPianoV3). Comprobar la versión y el mapa de intensidades. El [archivo de atribución actual](public/samples/salamander/ATTRIBUTION.txt) identifica V3, pero el README incluido menciona V2.
- [x] Comparar las capas originales y elegir cuatro intensidades, desde suave hasta fuerte. Escuchar primero graves, medios y agudos. Conservar el ataque, el estéreo y las diferencias naturales de volumen entre capas.
- [x] Preparar un proceso reproducible de conversión a MP3. Generar un inventario con nota MIDI, capa y ruta. Verificar las 120 combinaciones únicas y decodificables, desde La0 hasta Do8. Documentar fuente, licencia CC BY 3.0, autor y transformaciones junto a las muestras y en los créditos.
- [x] En [PianoSampler](src/audio/pianoSampler.ts) y [GmSynth](src/audio/synth.ts), elegir la capa según la intensidad de la nota y la altura más cercana dentro de esa capa. Ajustar la ganancia para evitar saltos de volumen o aplicar dos veces la dinámica. Mantener el sintetizador de respaldo.
- [x] Probar primero en **Escuchar** y en el acompañamiento con las intensidades del archivo MIDI. Mantener el banco nuevo como opción de prueba hasta verificar la carga en móviles.

[Preparación, mediciones y prueba de escucha](scripts/salamander.md). El banco experimental se activa con `?piano=expresivo`. Ligero sigue como opción predeterminada hasta las pruebas móviles.

**Prueba de uso** — Reproducir el mismo MIDI con ambos bancos a volumen percibido comparable. Incluir una nota repetida con intensidades MIDI 20, 50, 85 y 120, un crescendo gradual, acordes fuertes y un pasaje suave. Anotar si se distingue el cambio de timbre, si se oyen saltos entre capas y si algún acorde satura. Ajustar las capas y sus umbrales antes de adoptar el banco.

## 2. Elección de sonido, memoria y uso sin conexión

- [x] Añadir **Ajustes → Sonido → Piano** con **Ligero** (30 muestras) y **Expresivo** (120). Empezar con Ligero, recordar la elección en el dispositivo y mostrar el tamaño real antes de descargar. Traducir controles, avisos, ayuda y etiquetas accesibles al inglés.
- [x] Separar las rutas y versiones de ambos bancos en el [service worker](pwa/sw.template.js). Descargar las muestras bajo demanda. Permitir preparar el banco completo para usarlo sin conexión, ver el progreso, reintentar y liberar su espacio sin tocar los MIDI ni los datos de práctica.
- [x] Limitar las descargas y decodificaciones simultáneas. Priorizar el registro de la canción y las notas próximas. Medir por separado los bytes descargados y la memoria de audio decodificado. Evitar que una pulsación espere a la red.
- [x] Si falta una capa, usar una intensidad disponible para la misma nota y después el banco ligero o la síntesis. Avisar si la descarga quedó incompleta. Conservar el sonido disponible al actualizar la PWA o agotar el espacio.

**Verificación local** — En Edge se probaron la pausa y reanudación de la descarga, la reproducción sin red tras cerrar y abrir, el cambio de piano sin reiniciar la práctica, la liberación selectiva y la actualización desde el roadmap 3. Las pruebas unitarias simulan la pérdida de red y de cuota. Queda medir en teléfonos físicos.

**Prueba de uso** — Abrir la aplicación por primera vez sin descargar el banco expresivo. Interrumpir su descarga, reanudarla y comprobar el funcionamiento sin red tras cerrar y abrir la PWA. Alternar los bancos varias veces durante la misma práctica y verificar que se conservan la posición, los errores y la sincronización.

## 3. Expresión al tocar con el piano MIDI

- [x] Conservar la intensidad que ya recibe [MidiInput](src/midiInput.ts) y transmitirla al sonido de los aciertos en [main.ts](src/main.ts). Convertir los valores 1–127 a la escala del motor de audio. Mantener la velocidad cero como liberación de tecla.
- [x] En **Practicar** y **Ritmo**, usar la intensidad de cada pulsación acertada, incluso dentro de un acorde. Conservar la intensidad escrita en el MIDI para **Escuchar** y el acompañamiento.
- [x] Mantener una intensidad de referencia para la pantalla cuando no haya un dato fiable. Reutilizar el piano elegido al tocar el teclado de bienvenida. Respetar las restricciones de audio del micrófono.
- [x] Mantener independientes la expresión y la evaluación. Tocar suave o fuerte no cambiará los aciertos, la puntuación rítmica ni el historial.

**Verificación local** — `npm run verify:expression` comprueba las muestras reproducidas en Edge con MIDI simulado de 61 teclas, un acorde transpuesto, repeticiones, la puntuación de Ritmo, la intensidad de la pantalla y el archivo original en Escuchar. Queda la prueba con el piano físico.

**Prueba de uso** — En el teclado de 61 teclas, repetir una nota de suave a fuerte y destacar la melodía de un acorde sobre un bajo suave. Verificar que cada tecla conserva su intensidad, también con pistas transpuestas. Comparar el resultado con la reproducción de ese mismo archivo en Escuchar.

## 4. Duración natural y pedal de sostenido

- [x] Relacionar cada pulsación con su voz de audio. Al soltar la tecla, aplicar una caída breve y natural. Sustituir el límite actual de tres segundos para los aciertos MIDI y permitir repetir una nota sin cortar bruscamente la anterior.
- [x] Interpretar el pedal MIDI CC64 por canal. Al levantarlo, liberar solo las notas cuyas teclas ya se soltaron. Mantener la validación de acordes independiente del pedal.
- [x] Leer el pedal del archivo para Escuchar y el acompañamiento. Al saltar de posición o volver a A, recuperar el estado correcto del pedal sin arrastrar voces de la vuelta anterior.
- [x] Limitar la polifonía y liberar las voces al pausar, reiniciar, cambiar de canción o desconectar el piano. Evitar que el pedal afecte al metrónomo o la percusión.

**Verificación local** — `npm run verify:expression` comprueba en Edge una pulsación de más de tres segundos, CC64 por canal, repeticiones, saltos en Escuchar, una vuelta A–B con pedal en el acompañamiento, pausa y desconexión. La entrada MIDI es simulada. Queda probar el tacto y la caída del sonido con el piano físico de 61 teclas y su pedal.

**Prueba de uso** — Mantener una tecla más de tres segundos, tocar un arpegio con pedal y levantarlo dejando una tecla pulsada. Repetir un tramo A–B con cambios de pedal, pausar y desconectar el teclado. Comprobar que no quedan notas sonando.

## 5. Bancos de sonido modulares, resonancia, reverberación y mezcla

### 5.1. Arquitectura modular de bancos de sonido

El objetivo es añadir o sustituir un piano compatible mediante sus grabaciones, un archivo de configuración y una entrada en el catálogo, sin modificar el motor de audio.

- [x] Definir un manifiesto por banco con identificador estable, versión, nombre, autor, licencia, atribución, tamaño y ganancia de referencia. Para cada muestra, indicar archivo, nota MIDI de origen y rango de intensidad.
- [x] Adaptar Ligero y Expresivo al mismo formato. Conservar la selección guardada y reutilizar las muestras en caché cuando sigan vigentes.
- [x] Hacer que el motor consulte el manifiesto para elegir la grabación y ajustar su altura. Admitir distintas cantidades de notas y capas sin depender de los nombres de archivo de Salamander.
- [x] Generar el selector de **Ajustes → Sonido → Piano** desde el catálogo. Descargar, actualizar y eliminar cada banco por separado. Si un banco falla, conservar el último disponible y ofrecer el sonido de respaldo.
- [x] Documentar cómo registrar otro piano y validar antes de compilar los identificadores, rutas, rangos de intensidad, archivos y créditos.

**Verificación local** — `npm run verify:banks` compila una copia temporal con dos pianos adicionales de 120 y 6 muestras. En Edge se comprobó el cambio durante la práctica, la actualización de un solo banco, la reapertura sin red y la eliminación independiente. Consulta la [guía para registrar un piano](scripts/pianos.md).

**Prueba de integración** — Registrar un banco de prueba de 120 muestras y otro con distinta distribución de notas y capas. Comprobar que basta con añadir los archivos y la configuración. Cambiar de banco durante la práctica, reabrir sin conexión y eliminar uno sin afectar al otro ni al progreso.

### 5.2. Resonancia, reverberación y mezcla

- [x] Evaluar por separado la resonancia con pedal y una reverberación de sala discreta. Comparar cada efecto activado y desactivado con el mismo pasaje y volumen. Incorporar solo los que mejoren la escucha sin ocultar ataques ni añadir retraso perceptible.
- [x] Si se usan grabaciones adicionales, verificar su permiso de redistribución, atribución y tamaño. Contabilizarlas aparte de las 120 muestras de piano.
- [x] Ofrecer una forma sencilla de volver al sonido seco. Mantener el clic del metrónomo fuera de los efectos y dejar margen de volumen para acordes densos, acompañamiento y batería.

**Verificación local** — [Comparación de las cuatro mezclas](scripts/mezcla.md) con `npm run verify:mix` en Edge. Ambos efectos son opcionales y se generan en memoria, con cero grabaciones adicionales. Se mantiene el sonido seco inicial. Queda contrastar la escucha en auriculares y altavoces y comprobar la respuesta al tocar en el piano físico.

**Prueba de uso** — Comparar con auriculares y altavoces una melodía lenta con pedal y un pasaje rápido con notas repetidas. Comprobar la claridad de cada ataque, el final de las notas y la separación entre piano y metrónomo.

## Verificación antes de publicar

[Resultados, mediciones y pasos para repetir la verificación](scripts/verificacion-roadmap-4.md).

- [x] Ejecutar pruebas unitarias, comprobación de tipos, compilación y verificaciones de práctica, PWA y actualización. Cubrir límites de las capas, muestras ausentes, notas repetidas, pedal y liberación de voces.
- [x] Actualizar desde el roadmap 3 con el banco ligero en caché. Confirmar que siguen disponibles el audio sin conexión, la biblioteca, la digitación, el historial, el idioma y los puntos de continuación.
- [x] Registrar en ordenador el tamaño real, el tiempo hasta la primera nota, la memoria máxima de muestras retenidas y los cortes de la señal en una práctica larga con ambos bancos y caché vacía y llena.
- [x] Revisar con MIDI simulado las alturas originales, transpuestas y omitidas en los seis tamaños de teclado admitidos.
- [x] Revisar los controles de sonido en español e inglés, en vertical y horizontal en Edge con dimensiones móviles. Confirmar la recuperación tras una descarga interrumpida o falta de espacio simulada.
- [ ] Repetir la medición en un teléfono físico, comparar con el ordenador y revisar la salida real con auriculares y altavoces.
- [ ] Probar el piano físico de 61 teclas con su pedal, incluyendo intensidad, acordes, repeticiones, transposición y desconexión.

La decisión de ofrecer ocho capas u otros modelos de piano queda para después de comparar los resultados de Ligero y Expresivo.
