# MIDICoach · Roadmap de práctica

El siguiente ciclo está en [Roadmap 2 · Biblioteca e historial](ROADMAP-2.md).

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

- [x] Repetir el ejercicio integrado en diez ejecuciones independientes como punto de partida. Guardar aciertos e incidencias por acorde, incluidos los intentos fallidos.
- [x] Comparar Do4 + Mi4, Do4 + Sol4, Do4 + Do5 y Do4 + Mi4 + Sol4. Incluir Do4 solo, Do4 + Fa4 y un acorde mantenido para comprobar que no avanza de más.
- [x] Separar las incidencias de calibración o página oculta de los fallos con la página visible. Revisar el nivel, el intervalo entre lecturas, las notas detectadas y el avance del motor.
- [ ] Repetir los mismos casos con el sonido de un piano físico de 61 teclas y el micrófono, sin entrada MIDI simultánea. Comparar ataques suaves y normales. Registrar solo resultados, sin guardar audio personal.
- [x] Si se reproduce un fallo, añadir una prueba que lo demuestre antes de ajustar el detector. Comparar los resultados con las mismas muestras y condiciones.

**Cierre** — En la serie de verificación, cada acorde válido avanza una vez, los controles incorrectos no avanzan y sostener el acorde no duplica el progreso. Documentar aparte los resultados físicos y las limitaciones pendientes. Mientras se investiga, conservar **Acordes nota por nota** como alternativa.

Punto de partida técnico en `scripts/practice-checks.mjs`, `src/audio/micInput.ts`, `src/audio/chordDetector.ts` y `playMicNotes` de `src/main.ts`.

### Diagnóstico del 12 de diciembre de 2026

En Edge, con un perfil temporal por ejecución y muestras Salamander enviadas al micrófono virtual, el ejercicio llegó a 20/20 sin errores las diez veces con la versión `bc9b58d`. La calibración funcionó y la página permaneció visible durante las muestras. En los cuatro acordes, el medidor alcanzó valores entre 0,730 y 0,890 sobre 1. El mayor intervalo observado entre actualizaciones del medidor fue de 30 ms.

El registro reveló dos avisos incorrectos incluso cuando el ejercicio avanzaba. Al pasar de una tríada a una nota individual, el detector interpretaba la periodicidad conjunta de las teclas como un Do2. Además, al mantener Do4 + Sol4, la aplicación ya pedía Do5 antes de que se pudiera tocar el acorde siguiente. El primer caso se reprodujo también con tonos sintéticos. El bloqueo histórico de la canción no se reprodujo en esta serie y su causa sigue abierta.

La corrección comprueba si el bajo estimado tiene un pico propio en el espectro mientras siguen sonando al menos dos teclas del acorde anterior. Los avisos del acorde siguiente aparecen cuando el motor ya acepta ese acorde.

| Resultado con las mismas muestras de piano | Antes | Después |
| --- | --- | --- |
| Do4 solo y Do4 + Fa4 rechazados ante Do4 + Mi4 | 10/10 | 10/10 |
| Do4 + Mi4 mantenido durante 1,4 s avanza una sola vez | 10/10 | 10/10 |
| Do4 + Sol4 reconocido | 10/10 | 10/10 |
| Do4 solo rechazado ante la octava | 10/10 | 10/10 |
| Do4 + Do5 reconocido | 10/10 | 10/10 |
| Do4 + Mi4 + Sol4 reconocido | 10/10 | 10/10 |
| Ejercicio completo con 20 notas y cero errores | 10/10 | 10/10 |
| Incidencia al mostrar Do2 tras la tríada | 10/10 | 0/10 |
| Incidencia al pedir Do5 mientras aún sonaba Do4 + Sol4 | 10/10 | 0/10 |

En la segunda serie tampoco hubo fallos de calibración ni muestras con la página oculta. Los picos de los cuatro acordes estuvieron entre 0,739 y 0,893, con un máximo de 30 ms entre lecturas.

El usuario indica que el micrófono funciona bien con su piano. Falta una comparación controlada de ataques suaves y normales con el piano físico. Para obtener los registros de las muestras simuladas, ejecutar `npm run verify:practice` con la variable de entorno `MIDICOACH_TRACE_MIC=1`. Ante un fallo, el verificador muestra los registros automáticamente. No guarda grabaciones.

## 3. Volver al pasaje difícil desde el resumen

El resumen agrupa los fallos en intervalos de cuatro segundos y muestra hasta cinco pasajes. Ofrece repasar el que acumula más fallos. En caso de empate, propone el primero de la sesión.

> **Terminaste la canción**  
> Completaste 48 notas. El pasaje con más dificultades fue de 0:12 a 0:16.  
> **Practicar este tramo** · Volver a tocar

- [x] Mostrar primero las notas completadas y el pasaje más difícil. Dejar el desglose de teclas equivocadas y acordes fuera de tiempo en el detalle.
- [x] Al pulsar **Practicar este tramo**, preparar la repetición A–B con acordes completos y, cuando sea posible, un grupo de notas antes y después. Respetar el tramo original, las pistas, el rango, la velocidad y la digitación. Esperar a que la persona pulse Iniciar.
- [x] Permitir ajustar A y B o volver a la canción completa. Si no hubo fallos, ofrecer otra vuelta sin inventar un pasaje difícil.
- [x] En repetición, evitar que el resumen interrumpa cada vuelta. En pantalla completa, permitir consultarlo al terminar sin tapar el teclado durante la interpretación.

**Cierre** — Desde el resumen se puede preparar un tramo con un toque. Probar un único error, errores al principio y al final, un acorde, una vuelta sin errores y varias repeticiones. No atribuir al pianista fallos de detección que el motor no ha registrado.

**Verificación del 12 de diciembre de 2026** — En la demo, un error al inicio de un tramo de tres notas propuso las dos primeras sin salirse de la selección. En Edge, con un teclado simulado de 61 teclas al 75 %, el resumen contabilizó 18 notas en tres vueltas y 21 al pausar después del siguiente acorde. También se comprobó el acceso desde pantalla completa a 320 × 680 y 740 × 360. Al preparar el repaso, la aplicación sale de pantalla completa para mostrar los selectores A y B.

## 4. Compactar los controles del micrófono

- [x] Dejar visibles el estado, las notas detectadas y **Detener micrófono**. Agrupar dispositivo, nivel y calibración en Configurar.
- [x] Mostrar un aviso prioritario a la vez. Distinguir una desconexión, señal incierta y notas que faltan. Mantener accesible la opción de tocar nota por nota.
- [x] Comprobar que los avisos no desplazan el piano en vertical, horizontal ni pantalla completa.

**Cierre** — Ante un acorde incompleto se entiende qué falta. Ante una desconexión se puede reconectar y reanudar sin perder la posición. Con entrada MIDI, los controles del micrófono permanecen ocultos.

**Verificación del 12 de diciembre de 2026** — En Edge, con audio simulado, el aviso de desconexión conservó la posición y la altura del piano a 320 × 680, 360 × 740, 740 × 360 y 1100 × 780. En pantalla completa se interrumpió la entrada tras el primer Mi4 de la demo y se reanudó en el segundo sin sumar errores. A 320 píxeles de ancho se pudieron leer Do4, Mi4 y Sol4 junto al aviso «Falta La4». Al detener el micrófono se liberó la entrada y se ocultó la barra.

## 5. Simplificar la ayuda

- [x] Abrir con tres tareas frecuentes. Probar una canción, conectar el piano y repetir un pasaje.
- [x] En digitación, explicar primero los números y cómo editar una nota. Dejar las sugerencias y la copia de patrones para después.
- [x] Enlazar los problemas del micrófono desde sus avisos. Conservar los enlaces existentes, la instalación sin conexión, los créditos y las licencias.

**Cierre** — Desde el teléfono se puede localizar una instrucción, volver a la canción en pausa y reanudar desde el mismo punto, también sin conexión.

**Verificación del 12 de diciembre de 2026** — En Edge, la ayuda mostró las tres tareas a 320 × 680 y mantuvo visible el botón de regreso al desplazarse, también a 740 × 360. Con MIDI simulado, la práctica conservó el primer acierto y un error y se reanudó en el segundo Mi4. Desde el aviso de desconexión del micrófono simulado se pudo consultar la solución y volver a **Reconectar**. Sin servidor, a 360 × 740, se consultaron los tramos y la instalación y se reanudó la práctica en la misma nota. Se conservaron los 13 enlaces a temas anteriores, los créditos y la licencia.

## Comprobaciones antes de publicar

- [x] Ejecutar `npm run typecheck`, `npm test` y `npm run verify:practice`. Esta última orden también compila la aplicación.
- [x] Ejecutar `npm run verify:pwa` sobre esa compilación y verificar una actualización de la PWA instalada.
- [x] Revisar los tamaños de 25, 37, 49, 61, 76 y 88 teclas con un MIDI que exceda algún rango. Distinguir las pruebas simuladas de las realizadas con hardware.
- [x] Registrar los resultados de móvil, teclado MIDI y micrófono por separado. Dejar explícito cualquier caso pendiente antes de decidir la publicación.

### Revisión local del 13 de diciembre de 2026

TypeScript y compilación correctos. Pasaron 204 pruebas unitarias, 123 comprobaciones de práctica y 24 de PWA. La actualización instalada se probó por separado en un origen local.

| Recorrido | Resultado | Pendiente en dispositivos físicos |
| --- | --- | --- |
| Móvil emulado | En vertical a 360 × 740 se ve la barra inferior. A 740 × 360 la vista normal requiere desplazamiento. En pantalla completa se ven los controles y las teclas. Un toque simulado en Mi4 avanzó a 1 de 15 sin errores. | Girar el teléfono, probar acordes multitáctiles y escuchar sin red. |
| MIDI simulado | Los seis tamaños conservaron ambos acordes graves. De las cuatro notas extremas se pudieron practicar dos en los teclados de 25 a 76 teclas y las cuatro en el de 88. Tras cambiar de pista o tamaño, los límites automáticos abarcan todas las notas tocables y se respeta el tramo manual. | Confirmar Do2 y Do7 con el piano de 61 teclas y practicar el bucle A–B. |
| Micrófono simulado | Se verificaron la calibración, los acordes, la desconexión y la reanudación con muestras y señales de prueba. | Comparar ataques suaves y normales en el piano real. |
| PWA instalada | En un perfil temporal de Chrome 156 se instaló la compilación de `e4e980b` y se solicitó la actualización mientras esperaba Mi4. La página avisó sin recargar. Al cerrar y reabrir sin servidor, MIDICoach recuperó las 61 teclas, el dedo 5 de la demo y la muestra de Do4. | Verificar el nombre del acceso directo y la actualización en el teléfono cuando se publique. |

La primera reapertura sin red reveló que el navegador podía pedir los estilos y el código con cabeceras distintas de las usadas al guardarlos. La aplicación ahora busca esos archivos por la misma URL del precaché y recupera el HTML de la versión activa. También restaura el tamaño general del teclado al iniciar. El progreso de la práctica sigue siendo temporal y se pierde al cerrar la aplicación.
