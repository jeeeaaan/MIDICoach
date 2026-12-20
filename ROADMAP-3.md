# MIDICoach · Roadmap 3

**Objetivo** — Ayudar a quien practica a reconocer sus avances, mantener el pulso y decidir qué pasaje repasar en la siguiente sesión.

Este ciclo continúa el [segundo roadmap](ROADMAP-2.md). La práctica al propio ritmo seguirá siendo la opción predeterminada. Todas las etapas deben funcionar sin conexión, sin cuentas y con el rango de teclado elegido. Los controles adicionales se mostrarán solo cuando hagan falta.

## 1. Progreso por canción

- [x] Añadir filtros por canción y periodo en **Biblioteca → Historial**. Mostrar el número de sesiones, el tiempo efectivo de práctica y la evolución de los errores.
- [x] Guardar en las sesiones nuevas las pistas, el tramo A–B, la velocidad, el modo de práctica y la entrada utilizada. Contar el tiempo de práctica sin incluir pausas, cuenta de entrada ni el modo Escuchar.
- [x] Comparar intentos del mismo tramo con pistas, velocidad y condiciones equivalentes. Mostrar los errores por vuelta completa para que practicar más vueltas no penalice el resultado.
- [x] Conservar los resúmenes anteriores. Mostrar como desconocidos los datos que todavía no se registraban y mantener la importación de respaldos de la etapa anterior.

**Prueba de uso** — Practicar dos veces el mismo tramo con distinto número de vueltas y una tercera vez a otra velocidad. Comprobar que se distinguen los intentos comparables, que una pausa no suma tiempo y que los resúmenes antiguos siguen disponibles.

**Criterios aplicados** — La espera ante una nota o acorde cuenta como práctica activa. La comparación usa el intento equivalente anterior dentro del periodo seleccionado. Requiere el mismo rango, pistas, tramo, velocidad, tipo de práctica, entrada y cuenta de entrada. Para el micrófono también distingue la tolerancia y los acordes nota por nota. Los intentos con condiciones variables o datos antiguos quedan fuera de la comparación.

**Verificación de la etapa 1** — Pasaron 219 pruebas unitarias, la comprobación de tipos, la compilación, 135 comprobaciones de práctica y 44 de PWA. En Edge con MIDI simulado de 61 teclas se compararon tres vueltas y una al 75 %. El promedio pasó de 0,33 a 0 errores por vuelta completa, aunque se cometió un error en la vuelta parcial. El intento al 100 % quedó separado. Se comprobó el historial a 320 px y la combinación de respaldos antiguos y nuevos sin conexión. Quedan pendientes las pruebas físicas de la lista de publicación.

## 2. Modo ritmo opcional

- [x] Añadir **Ritmo** en las opciones de práctica. El reloj avanzará aunque falten notas. Mantener intacta la espera por nota o acorde en la práctica habitual.
- [x] Definir y probar la tolerancia de tiempo para notas y acordes. Distinguir aciertos a tiempo, anticipaciones, retrasos y omisiones sin contar dos veces la misma pulsación.
- [x] Probar primero con MIDI y teclado en pantalla. Evaluar la latencia del micrófono antes de ofrecer puntuaciones de precisión con esa entrada.
- [x] Separar los resultados de ritmo de los de práctica al propio paso. Excluir las notas omitidas por el rango del teclado.

**Prueba de uso** — Tocar una nota antes del pulso, dejar pasar un acorde y acertar la nota siguiente. El reloj debe continuar y el resumen debe reflejar cada evento una sola vez. Al volver a la práctica habitual, la canción debe esperar de nuevo.

**Criterios aplicados** — En **Opciones → Ritmo**, cada pulsación se asigna a una sola aparición de la tecla, la más próxima disponible dentro de ±200 ms. Hasta ±80 ms se considera a tiempo. Un acorde completo se evalúa según la tecla más alejada del pulso. Un acorde incompleto cuenta como una sola omisión. Las teclas equivocadas se registran aparte. El historial compara únicamente intentos del mismo modo.

**Micrófono** — El detector analiza el sonido cada 25 ms y requiere tres lecturas estables. Entre la primera y la tercera ya transcurren unos 50 ms, además del tiempo de captura y detección. Se mantiene fuera de Ritmo hasta medir la latencia con dispositivos físicos.

**Verificación de la etapa 2** — Pasaron 232 pruebas unitarias, la comprobación de tipos, la compilación, 141 comprobaciones de práctica y 48 de PWA. En Edge se simuló una anticipación de 140 ms, un acorde omitido y una nota a tiempo por MIDI. Una pulsación en pantalla 130 ms tarde produjo un retraso. Al desactivar Ritmo se recuperó la espera por nota. Sin conexión, se comprobó la vista a 320 px y se reanudó una práctica después de recargar sin duplicar las omisiones.

## 3. Metrónomo sincronizado

- [x] Leer los cambios de tempo y compás del MIDI. Compartir el reloj musical con la reproducción y la cuenta de entrada.
- [x] Ofrecer activación y volumen independientes, con un acento en el primer pulso de cada compás. Dejarlo apagado por defecto.
- [x] Sincronizar el pulso al cambiar de velocidad, pausar, reanudar, saltar de posición o repetir un tramo. En práctica al propio paso, silenciarlo mientras el reloj esté detenido.

**Prueba de uso** — Repetir un tramo con cambio de tempo al 75 % y después al 100 %. Comprobar que el clic sigue el pulso, se detiene en pausa y no se duplica al volver a A.

**Criterios aplicados** — El metrónomo se activa desde **Ajustes → Sonido**. El denominador del compás fija la figura de cada clic y el numerador indica cada cuántos pulsos se acentúa el primero. Un cambio de tempo conserva la posición dentro del compás. Un cambio de compás inicia uno nuevo. Sin indicaciones se usan 120 BPM y 4/4. La cuenta de entrada mantiene cuatro pulsos al tempo del inicio del tramo y comparte la salida del metrónomo cuando está activo.

**Verificación de la etapa 3** — Pasaron 242 pruebas unitarias, la comprobación de tipos, la compilación, 143 comprobaciones de práctica y 51 de PWA. Con reloj simulado se repitió un tramo con cambio de tempo al 75 % y al 100 %. Cada vuelta produjo cuatro clics y un solo inicio en A. También se comprobaron cambios de compás, pausas, espera por nota, saltos y cuenta de entrada. En Edge sin conexión, a 320 px, se activó el metrónomo con el audio de la canción apagado y se verificó un único acento inicial de Web Audio. Queda la prueba de escucha con dispositivos físicos.

## 4. Repaso de pasajes difíciles

- [x] Guardar por sesión los errores de cada pasaje y aprovechar los tramos A–B y el botón **Practicar este tramo** que ya existen.
- [x] Detectar dificultades que se repitan en varias sesiones comparables. Separar los errores de notas de los de ritmo y distinguir la entrada utilizada.
- [x] Sugerir un tramo desde el resumen o el historial, explicar el motivo y permitir ajustar los límites y la velocidad antes de empezar.
- [x] Mostrar si el pasaje mejora en los intentos siguientes. Evitar recomendaciones cuando todavía falten datos.

**Prueba de uso** — Fallar el mismo acorde en dos sesiones y otro acorde una sola vez. Revisar que se sugiera el pasaje recurrente, practicarlo y comprobar que el siguiente resumen refleje la mejora.

**Criterios aplicados** — El resumen sugiere un repaso al repetirse el mismo tipo de fallo en el mismo instante musical en al menos dos sesiones comparables consecutivas que incluyan esa nota o acorde. Se comparan la canción, pistas, modo, velocidad, rango, cuenta de entrada, entrada y tolerancia del micrófono. El repaso puede acortar el tramo si conserva ese punto. Se prioriza la dificultad que se repite en más sesiones y se comparan los fallos por vuelta completa. Una sesión sin ese fallo interrumpe la serie.

**Datos anteriores** — Los registros sin detalle siguen disponibles. Solo las sesiones con errores localizados o con constancia de haber completado la vuelta sin fallos sirven para medir el progreso del pasaje. El historial distingue las vueltas parciales y el resumen mantiene el repaso manual de la sesión actual.

**Verificación de la etapa 4** — Pasaron 249 pruebas unitarias, la comprobación de tipos, la compilación, 148 comprobaciones de práctica y 52 de PWA. En Edge con MIDI simulado se falló un acorde en dos sesiones y otro tres veces en una sola. El resumen priorizó el primero. Tras practicar el tramo más corto, la siguiente pausa mostró una mejora de 1 a 0 fallos por vuelta. También se verificó la recuperación sin conexión de respaldos con y sin detalle por pasaje.

## 5. Interfaz en inglés

- [x] Reunir los textos de la interfaz, ayuda, avisos y etiquetas de accesibilidad en español e inglés.
- [x] Añadir un selector en **Ajustes** y recordar la preferencia en el dispositivo. Mantener el español como idioma inicial para usuarios actuales.
- [x] Adaptar fechas, cantidades y plurales. Conservar los nombres originales de archivos y pistas.
- [x] Incluir ambos idiomas en la caché de la PWA y revisar la interfaz en pantallas estrechas.

**Prueba de uso** — Cambiar de idioma sin conexión, cerrar la PWA y abrirla otra vez. Confirmar que se conservan el idioma, la canción guardada, su historial y el punto de continuación.

**Implementación** — El español sigue siendo el idioma inicial. **Ajustes → Idioma** cambia los controles, los avisos, la ayuda, los nombres de las notas y el resumen sin reiniciar la práctica. El idioma se guarda en el navegador y queda fuera de los respaldos. El catálogo se incluye en el JavaScript que ya guarda la PWA.

**Verificación de la etapa 5** — Pasaron 254 pruebas unitarias, la comprobación de tipos, la compilación, 155 comprobaciones de práctica y 61 de PWA. En Edge, con el servidor apagado, se cambió el idioma mientras la canción esperaba Do4 (C4). Al volver a abrir la página se recuperaron el inglés, el MIDI, su historial, el punto de continuación y el teclado de 61 teclas. Se revisaron Ajustes, el resumen y la ayuda a 320 px, la barra en vertical y horizontal y la conservación de la selección del editor de digitación. Quedan pendientes las pruebas físicas de publicación.

## Verificación antes de publicar

- [x] Ejecutar las pruebas unitarias, la comprobación de tipos, la compilación y las pruebas de práctica y PWA.
- [x] Actualizar una instalación con datos del ciclo anterior y comprobar la restauración de un respaldo antiguo y otro nuevo.
- [x] Revisar las transposiciones y omisiones con entrada simulada en los rangos de 25, 37, 49, 61, 76 y 88 teclas.
- [ ] Validar en un teléfono físico la transferencia de datos, el uso sin conexión y las vistas vertical y horizontal. Comprobar el comportamiento con poco espacio disponible.
- [ ] Probar con el piano físico de 61 teclas. Comprobar los extremos del rango, tocar los acordes transpuestos y escuchar el metrónomo al cambiar la velocidad, pausar y repetir A–B.

### Resultados en Edge

Pasaron 254 pruebas unitarias, la comprobación de tipos, la compilación, 155 comprobaciones de práctica, 61 de PWA y 17 de actualización. Para repetir la prueba de actualización, ejecuta `npm run verify:upgrade` con el historial de Git disponible.

- **Actualización.** La versión `2dbd312` creó la biblioteca, el historial, la digitación y un punto de continuación. El nuevo service worker sustituyó la caché sin interrumpir el intento. Tras apagar el servidor, se recuperaron el teclado de 61 teclas, el tramo al 75 %, el error y la espera en Mi4.
- **Respaldos.** Se restauraron por separado el JSON anterior y el nuevo con datos de Ritmo. Al volver a exportar se compararon los MIDI, sesiones, digitaciones y puntos de continuación. Se comprobó que la digitación seguía editable y cada copia recuperaba su modo.
- **Pantalla y espacio.** Con entrada táctil emulada se confirmó la importación a 320 × 680 y 740 × 360. Al agotar la cuota de `localStorage` del perfil temporal se mostró el aviso y la biblioteca quedó sin cambios. Tras liberar espacio se pudo importar. Falta comprobar el intercambio entre dispositivos y el comportamiento del navegador en un teléfono real.
- **Teclados.** Con MIDI simulado, los seis tamaños conservaron ambos acordes de la pista grave al adaptarlos. En 61 teclas se desplazaron una octava. En la pista de rango amplio se omitieron dos notas en los cinco teclados más pequeños y se conservaron las cuatro en 88 teclas.

La búsqueda por nombre y los favoritos siguen pendientes del segundo roadmap. Se retomarán cuando el tamaño de la biblioteca dificulte encontrar una canción.
