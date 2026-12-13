# MIDICoach · Roadmap de práctica

Propuesta del 12 de diciembre de 2026 · Base del rediseño en `e4e980b`

**Objetivo** — Que una persona pueda abrir una canción, tocarla y volver directamente a la parte que le costó. Mantener la app gratuita, sencilla y útil sin conexión, con las notas y el teclado como protagonistas.

| Orden | Etapa | Resultado para quien practica |
| --- | --- | --- |
| 1 | Validar el rediseño | Puedo tocar una canción sin perderme entre los controles. |
| 2 | Reconocimiento por micrófono | Sé qué notas se detectaron y cómo continuar si un acorde se atasca. |
| 3 | Resumen y repetición | Puedo volver al pasaje que más me costó con un toque. |
| 4 | Controles del micrófono | Veo la información útil sin perder espacio para tocar. |
| 5 | Ayuda breve | Encuentro una respuesta y vuelvo a la misma práctica. |

Las etapas son independientes salvo la presentación del micrófono, que depende de distinguir los estados de la etapa 2. Si falta un piano físico para validar el detector, se puede avanzar con el resumen dejando esa comprobación abierta.

## 1. Validar el rediseño en sesiones reales

El inicio, la barra de reproducción, Ajustes, Opciones y la pantalla completa ya están implementados. Antes de mover más controles, registrar dónde se interrumpe la práctica.

| Sesión propuesta | Recorrido | Qué comprobar |
| --- | --- | --- |
| Piano MIDI de 61 teclas | Abrir un MIDI conocido, elegir una pista y practicar a 75 % | Las notas adaptadas coinciden con el teclado y se distinguen las omitidas. |
| Teléfono | Abrir la demo, girar la pantalla, ampliar, tocar y salir | Las teclas quedan libres. Mostrar los controles no toca notas ni borra el progreso. |
| PWA sin conexión | Tras la primera visita, abrir la demo y pasar de Escuchar a Practicar | Se puede escuchar, tocar y consultar la ayuda sin red. |
| Canción con acordes | Tocar un tramo A–B durante tres vueltas y revisar el resumen | La vuelta se reinicia en A y el resumen acumula los resultados. |

- [ ] Anotar dispositivo, pasos, resultado esperado y observado en cada sesión.
- [ ] Corregir primero cualquier bloqueo, pérdida de progreso o tecla inaccesible.

### Registro de la primera ronda · 12 de diciembre de 2026

Base probada en Edge de escritorio sobre `881c92b`. La etapa sigue abierta para las sesiones físicas.

| Recorrido | Resultado observado | Pendiente |
| --- | --- | --- |
| MIDI simulado de 61 teclas | Al seleccionar la pista de extremos se avisó de 2 omisiones entre 4 notas. La pista grave se desplazó una octava y se pudieron tocar sus dos acordes a 75 %. | Conectar el piano real, comprobar Do2 y Do7 y revisar las marcas rojas de las notas omitidas. |
| Pantalla completa | En cinco tamaños de ventana, desde 320 × 680 hasta 1100 × 780, los controles dejaron libre el teclado. Un toque sobre las notas recuperó la barra sin sumar errores. Salir conservó el progreso. | Girar un teléfono durante una canción y tocar con varios dedos. |
| Sin conexión | Tras apagar el servidor, la demo avanzó en Escuchar, esperó Mi4 en Practicar y permitió abrir la ayuda. Pasaron las 20 comprobaciones de la PWA. | Confirmar el sonido y la pulsación de teclas en la PWA instalada en el teléfono sin red. |
| Tres vueltas A–B | Con dos acordes de tres notas y un error intencional en la primera vuelta, el resumen mostró 6, 12 y 18 notas. El contador mantuvo un solo error. | Comprobar la comodidad del reinicio al tocar en el piano físico. |

Para repetir esta ronda, ejecutar `npm run verify:practice` y después `npm run verify:pwa`. El primer verificador crea el MIDI de prueba en memoria.

**Cierre** — Completar los cuatro recorridos y dejar registradas las molestias menores por frecuencia. Mantener el diseño actual donde la práctica fluye.

## 2. Aislar el fallo del micrófono

En pruebas con audio simulado, Do4 + Mi4 llegó a mostrarse como Do2 y la práctica quedó en 0/20. En otra ejecución, Do4 + Do5 quedó pendiente en 4/20. En ambos casos el contador marcó cero errores. También se observó que Edge ocultaba la página durante la calibración. Las pruebas pasaron dos veces al aislar la ventana. La causa de los fallos de acordes sigue abierta.

- [ ] Repetir el ejercicio integrado en diez ejecuciones independientes como punto de partida. Guardar aciertos e incidencias por acorde, incluidos los intentos fallidos.
- [ ] Comparar Do4 + Mi4, Do4 + Sol4, Do4 + Do5 y Do4 + Mi4 + Sol4. Incluir Do4 solo, Do4 + Fa4 y un acorde mantenido para comprobar que no avanza de más.
- [ ] Separar las incidencias de calibración o página oculta de los fallos con la página visible. Revisar el nivel, el intervalo entre lecturas, las notas detectadas y el avance del motor.
- [ ] Repetir los mismos casos con el sonido de un piano físico de 61 teclas y el micrófono, sin entrada MIDI simultánea. Comparar ataques suaves y normales. Registrar solo resultados, sin guardar audio personal.
- [ ] Si se reproduce un fallo, añadir una prueba que lo demuestre antes de ajustar el detector. Comparar los resultados con las mismas muestras y condiciones.

**Cierre** — En la serie de verificación, cada acorde válido avanza una vez, los controles incorrectos no avanzan y sostener el acorde no duplica el progreso. Documentar aparte los resultados físicos y las limitaciones pendientes. Mientras se investiga, conservar **Acordes nota por nota** como alternativa.

Punto de partida técnico en `scripts/practice-checks.mjs`, `src/audio/micInput.ts`, `src/audio/chordDetector.ts` y `playMicNotes` de `src/main.ts`.

## 3. Volver al pasaje difícil desde el resumen

El resumen ya agrupa los fallos en intervalos de cuatro segundos y muestra hasta cinco pasajes. La primera mejora será convertir uno de esos resultados en una acción útil.

> **Terminaste la canción**  
> Completaste 48 notas. El pasaje con más dificultades fue de 0:12 a 0:16.  
> **Practicar este tramo** · Volver a tocar

- [ ] Mostrar primero las notas completadas y el pasaje más difícil. Dejar el desglose de teclas equivocadas y acordes fuera de tiempo en el detalle.
- [ ] Al pulsar **Practicar este tramo**, preparar la repetición A–B con acordes completos y, cuando sea posible, un grupo de notas antes y después. Respetar el tramo original, las pistas, el rango, la velocidad y la digitación. Esperar a que la persona pulse Iniciar.
- [ ] Permitir ajustar A y B o volver a la canción completa. Si no hubo fallos, ofrecer otra vuelta sin inventar un pasaje difícil.
- [ ] En repetición, evitar que el resumen interrumpa cada vuelta. En pantalla completa, permitir consultarlo al terminar sin tapar el teclado durante la interpretación.

**Cierre** — Desde el resumen se puede preparar un tramo con un toque. Probar un único error, errores al principio y al final, un acorde, una vuelta sin errores y varias repeticiones. No atribuir al pianista fallos de detección que el motor no ha registrado.

Reutilizar `PracticeReport.hardestPassages()` y `PracticeSection`. El intervalo del informe sirve para localizar los fallos. Los límites A–B deben coincidir con grupos reales de notas.

## 4. Compactar los controles del micrófono

- [ ] Dejar visibles el estado, las notas detectadas y **Detener micrófono**. Agrupar dispositivo, nivel y calibración en Configurar.
- [ ] Mostrar un aviso prioritario a la vez. Distinguir una desconexión, señal incierta y notas que faltan. Mantener accesible la opción de tocar nota por nota.
- [ ] Comprobar que los avisos no desplazan el piano en vertical, horizontal ni pantalla completa.

**Cierre** — Ante un acorde incompleto se entiende qué falta. Ante una desconexión se puede reconectar y reanudar sin perder la posición. Con entrada MIDI, los controles del micrófono permanecen ocultos.

## 5. Simplificar la ayuda

- [ ] Abrir con tres tareas frecuentes. Probar una canción, conectar el piano y repetir un pasaje.
- [ ] En digitación, explicar primero los números y cómo editar una nota. Dejar las sugerencias y la copia de patrones para después.
- [ ] Enlazar los problemas del micrófono desde sus avisos. Conservar los enlaces existentes, la instalación sin conexión, los créditos y las licencias.

**Cierre** — Desde el teléfono se puede localizar una instrucción, volver a la canción en pausa y reanudar desde el mismo punto, también sin conexión.

## Comprobaciones antes de publicar

- [ ] Ejecutar `npm run typecheck`, `npm test` y `npm run verify:practice`. Esta última orden también compila la aplicación.
- [ ] Ejecutar `npm run verify:pwa` sobre esa compilación y verificar una actualización de la PWA instalada.
- [ ] Revisar los tamaños de 25, 37, 49, 61, 76 y 88 teclas con un MIDI que exceda algún rango. Distinguir las pruebas simuladas de las realizadas con hardware.
- [ ] Registrar los resultados de móvil, teclado MIDI y micrófono por separado. Dejar explícito cualquier caso pendiente antes de decidir la publicación.
