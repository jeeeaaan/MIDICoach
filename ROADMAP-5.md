# MIDICoach · Roadmap 5

**Objetivo** — Abrir una partitura MusicXML o MXL y practicarla directamente en MIDICoach. Al entrar, cada persona podrá elegir entre las notas descendentes de MIDI y la lectura de una partitura. Ambas experiencias compartirán el piano, el sonido y los controles de práctica del [roadmap 4](ROADMAP-4.md).

**Estado** — Hitos 1 a 3 implementados en desarrollo. Los hitos 4 a 6 están pendientes. El alcance inicial es piano solo, con uno o dos pentagramas. Quedan para ciclos posteriores la edición de partituras, la lectura de PDF o fotos, la conversión de MIDI a partitura y las obras orquestales.

## 1. Elección en Inicio y pantalla de partitura

- [x] Mostrar dos botones en Inicio con una breve explicación. **MIDI · Notas descendentes** abrirá el flujo actual. **MusicXML / MXL · Partitura** llevará a una pantalla propia con la opción de abrir un archivo local.
- [x] Mantener accesibles la canción de prueba, la biblioteca, los ajustes y el cambio de idioma. Conservar el diseño oscuro y apilar los botones en teléfonos estrechos.
- [x] Separar la [navegación](src/navigation.ts) del estado de la sesión en [main.ts](src/main.ts). Al volver a Inicio, detener el reloj y las voces activas. Cancelar la selección de archivo conservará la obra actual.
- [x] Preparar los estados de selección, carga, error y retorno. Mantener la nueva entrada en desarrollo hasta que permita abrir y visualizar una partitura. Incluir textos en español e inglés, foco visible y navegación por teclado.

**Acceso local** — Ejecuta `npm run dev`, elige **MusicXML / MXL · Partitura** y abre [Dos vueltas](examples/piano.mxl). La pantalla muestra la partitura y permite ajustar el zoom. **Detalles** muestra pentagramas, compases, ataques, duración y tempo inicial. La compilación de producción sigue abriendo MIDI mientras se completa la práctica con partituras y la verificación previa a la publicación.

**Verificación automática** — `npm run verify:navigation` prueba la navegación en desarrollo con un piano MIDI simulado de 61 teclas y pedal, en español e inglés. `npm run verify:practice` comprueba el flujo MIDI de producción. Quedan pendientes las pruebas con piano y teléfono físicos.

**Prueba de uso** — Entrar en MIDI, practicar la demo, volver y abrir la pantalla de partitura. Cancelar y volver a MIDI varias veces. Comprobar que una pulsación produce un solo evento y que el sonido y las preferencias se conservan.

## 2. Importación local de MusicXML y MXL

- [x] Aceptar `.musicxml`, `.xml` y `.mxl`. Validar el contenido y admitir inicialmente documentos `score-partwise` para piano. En MXL, localizar la partitura mediante `META-INF/container.xml`, aunque haya otros XML en el paquete.
- [x] Limitar el tamaño de entrada, el número de archivos, los bytes descomprimidos durante la extracción y la cantidad de eventos. Rechazar rutas inseguras y evitar la resolución de entidades o recursos externos. Procesar todo en el dispositivo.
- [x] Conservar el original y construir un modelo de escritura con partes, compases, pentagramas, voces, alturas escritas, silencios, acordes, ligaduras de prolongación y digitaciones. Asignar identificadores estables a las notas escritas.
- [x] Derivar una secuencia para el motor con [NoteEvent](src/motor/types.ts) y un mapa de pulsos y compases. Calcular posiciones musicales antes de convertir a segundos. Cubrir divisiones, voces simultáneas, anacrusas, cambios de tempo y de compás. Documentar el tempo usado cuando falte.
- [x] Distinguir la nota escrita de cada aparición durante la reproducción mediante `sourceId` y una tabla de correspondencias. Admitir repeticiones simples con un límite de recorridos. Avisar ante saltos o finales que aún no se interpreten y evitar iniciar una práctica incorrecta.
- [x] Crear ejemplos originales mínimos equivalentes en XML y MXL, junto con casos de archivo vacío, dañado, excesivo o incompatible. Explicar el problema y permitir elegir otro archivo sin perder la sesión anterior.

### Alcance y límites del importador

- [Importación](src/musicxml/import.ts) de una parte de piano `score-partwise` en UTF-8. Se conservan el archivo original, el XML y la [escritura](src/musicxml/part.ts) en memoria. Una cancelación o un error conserva la última importación válida y la sesión MIDI. El visor, la práctica con partitura y la persistencia corresponden a los hitos 3, 4 y 6.
- Para MXL se usa zip.js 2.28.2 (BSD-3-Clause) con descompresión nativa. Se leen el manifiesto y la obra que indica, según la [estructura MXL de MusicXML 4.0](https://www.w3.org/2021/06/musicxml40/tutorial/compressed-mxl-files/). El XML se procesa con saxes 6.0.0 (ISC), sin cargar DTD ni recursos remotos. La validación cubre el subconjunto musical admitido y no comprueba todo el esquema XSD.
- [Límites](src/musicxml/model.ts) de 8 MiB de entrada, 64 entradas ZIP, 64 KiB de manifiesto y 12 MiB descomprimidos. Se comprueban los tamaños declarados y los bytes recibidos. El lector admite hasta 200 000 elementos XML, 64 niveles, 5 000 compases, 20 000 notas o silencios escritos, 8 pasadas por repetición, 10 000 visitas a compases y 50 000 eventos desplegados.
- La [secuencia](src/musicxml/playback.ts) usa negras como unidad musical y convierte ambos extremos de cada nota mediante [BeatMap](src/motor/beatMap.ts). Antes de la primera indicación se aplican **120 negras por minuto**, 4/4 y una división por negra. Se interpretan [indicaciones de tempo](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/sound/) y marcas metronómicas numéricas. Cada pentagrama con notas produce una pista de piano.
- La tabla `occurrences` relaciona el identificador escrito, la visita al compás, los tiempos y el `sourceId` del ataque. Una ligadura continua en la misma voz, pentagrama y altura comparte ataque. Las [repeticiones simples](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/repeat/) tienen dos pasadas por defecto. Se rechazan los finales alternativos, saltos indicados, repeticiones anidadas, notas de adorno, transposiciones instrumentales y ligaduras incompletas.

### Ejercicio y comprobación

Abre **Dos vueltas** en [MusicXML](examples/piano.musicxml), [XML](examples/piano.xml) o [MXL](examples/piano.mxl). El paquete incluye un XML adicional antes de la partitura. En los tres casos se esperan dos pentagramas, tres compases escritos, cinco visitas, 13 ataques y 8,50 segundos. La anacrusa dura 0,50 s y el tramo repetido empieza en 0,50 y 4,50 s.

`npm test` incluye [pruebas del importador](test/musicxml.test.ts) con valores esperados independientes, errores de formato y límites. `npm run verify:navigation` importa los tres ejemplos en el navegador, cambia de idioma y comprueba la recuperación tras un error.

**Prueba de uso** — Abrir el mismo ejercicio en los tres formatos y comparar alturas, tiempos, duración, compases y repeticiones con valores esperados independientes. Una nota ligada entre compases tendrá un solo ataque. Un acorde mantendrá todos sus sonidos simultáneos.

## 3. Visualización de la partitura

- [x] Evaluar un visor como OpenSheetMusicDisplay con los ejemplos del hito 2. Comprobar licencia, tamaño, fuentes locales, tiempo de carga y acceso a cada nota dibujada antes de elegir la dependencia.
- [x] Cargar el visor solo al entrar en Partitura. Mostrar título, claves, armadura, compases y los dos pentagramas de piano. Ofrecer contraste legible, zoom y ajuste al ancho disponible.
- [x] Vincular las notas dibujadas al modelo escrito. Conservar el compás visible al girar la pantalla o cambiar el zoom y reconstruir las referencias después de redistribuir la partitura.
- [x] Mostrar un error recuperable si el visor falla. Mantener disponible el acceso a MIDI.

### Elección y funcionamiento del visor

Se probó [OpenSheetMusicDisplay 3.0.0](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay/releases/tag/3.0.0) en Edge con **Dos vueltas** antes de añadirlo al proyecto. Se eligió por el acceso a los compases y a cada cabeza de nota en SVG, incluso dentro de un acorde. Se conservan la [licencia BSD de tres cláusulas](licenses/opensheetmusicdisplay.txt) y los [avisos del paquete](licenses/opensheetmusicdisplay.bundle.txt).

El archivo JavaScript distribuido por la biblioteca ocupa 1 495 913 bytes, 386 775 con gzip. La prueba inicial desde el servidor local tardó unos 413 ms en cargar el script y 511 ms hasta terminar el primer dibujo. Es una medición de escritorio, independiente del tiempo que pueda tardar en un teléfono. La notación usa trazados SVG y el texto usa fuentes disponibles en el dispositivo. No se observaron solicitudes externas ni descargas de fuentes.

El [adaptador de dibujo](src/musicxml/engraving.ts) se carga bajo demanda después de importar una obra. Recibe una copia del documento validado y descarta imágenes y enlaces. Los identificadores `data-measure-index` y `data-written-id` corresponden al índice del compás y a las notas escritas. El visor no despliega las repeticiones ni reproduce audio.

El [control de lectura](src/scoreViewer.ts) permite ampliar o reducir entre 60 % y 200 % respecto al ajuste de ancho. Guarda el índice del compás visible, vuelve a dibujar tras cambiar de ancho y reconstruye las referencias SVG. Al salir libera el dibujo. Si falla se puede reintentar con la misma obra o abrir otra.

### Comprobación en navegador

`npm run verify:navigation` comprueba el dibujo con los tres formatos, los diez símbolos de nota y silencio del ejemplo, las ligaduras entre sistemas, una variante con armadura, un pentagrama con valores implícitos, el cambio de tamaño entre 320 × 680 y 740 × 360 y la recuperación tras un error simulado. También verifica que MIDI no solicite el visor. Queda pendiente repetir la prueba en un teléfono físico.

**Prueba de uso** — Comparar el ejercicio de dos pentagramas con su escritura esperada. Revisar acordes, silencios y ligaduras al cambiar de línea. Girar el teléfono y ampliar el segundo sistema sin regresar al principio.

## 4. Práctica sincronizada y seguimiento visual

- [ ] Conectar la secuencia al [motor de práctica](src/motor/engine.ts), [Escuchar](src/motor/listen.ts) y Ritmo. Usar el mismo reloj para audio, cursor, teclado y notas descendentes. Evitar que el visor reproduzca audio por separado.
- [ ] En Practicar, resaltar las notas pendientes, indicar aciertos parciales y esperar el acorde completo. En Ritmo y Escuchar, avanzar según el reloj. Seguir los cambios de sistema sin ocultar el compás activo.
- [ ] Ofrecer **Partitura**, **Notas descendentes** y **Ambas** para obras MusicXML. Abrir en Partitura y conservar posición, velocidad, aciertos y estado de pausa al cambiar de vista.
- [ ] Reutilizar la adaptación al rango del teclado. Mantener la escritura original, señalar las octavas desplazadas y notas omitidas, y pedir solo las teclas practicables. En Escuchar, reproducir las alturas originales.
- [ ] Sincronizar pausa, reanudación, reinicio, búsqueda y finalización. Al saltar, cancelar las voces anteriores y ubicar el cursor en la aparición correcta del compás.

**Prueba de uso** — Con una entrada MIDI simulada de 61 teclas, tocar parte de un acorde, cambiar de vista y completarlo. Verificar que la práctica avanza una sola vez. Repetir con el teclado visual y comprobar en Escuchar que la segunda pasada de una repetición sigue la escritura correcta.

## 5. Digitación, manos y práctica por compases

- [ ] Leer las digitaciones del 1 al 5 y vincularlas a cada nota del acorde. Dar prioridad a la edición manual, después a la indicación del archivo y finalmente a la sugerencia automática si está activada. Permitir restaurar la indicación original.
- [ ] Reutilizar [digitación](src/fingering.ts) en las tres vistas. Conservar las correcciones al cambiar de rango o repetir un pasaje. Mantener intacto el archivo de origen.
- [ ] Permitir practicar ambas manos o una sola y controlar el acompañamiento de la otra. Proponer la separación por pentagrama cuando sea adecuada y permitir corregirla. Si la mano es ambigua, ofrecer selección por pentagrama o voz.
- [ ] Seleccionar un compás o tramo desde la partitura, repetirlo y conectarlo con [secciones](src/practiceSection.ts), historial y repaso de errores. Distinguir anacrusas, números de compás repetidos y distintas pasadas.

**Prueba de uso** — Corregir un dedo dentro de un acorde, practicar dos compases con la izquierda y escuchar la derecha. Repetir el tramo y volver a ambas manos. Confirmar la corrección en las tres vistas y restaurar el dedo del archivo.

## 6. Biblioteca, uso sin conexión y móviles

- [ ] Ampliar [biblioteca](src/libraryStore.ts) y [copias de seguridad](src/backup.ts) con formato, archivo original y datos de práctica. Reconocer registros antiguos como MIDI y conservar sus identificadores, historial y digitaciones. Validar también los archivos restaurados.
- [ ] Identificar el formato en la lista y abrir cada obra en su pantalla. Recuperar vista, posición, tramo, selección de manos y correcciones tras cerrar la aplicación.
- [ ] Preparar el visor, fuentes y dependencias locales para uso sin conexión mediante el [service worker](pwa/sw.template.js). Indicar cuándo están disponibles y permitir reintentar una descarga incompleta. Comprobar que la ruta MIDI sigue funcionando sin cargar el visor.
- [ ] Medir carga, memoria y fluidez con una obra larga en escritorio y teléfono. Revisar orientación vertical y horizontal, controles táctiles, seguimiento del cursor y espacio para el teclado. Liberar los recursos del visor al cambiar de obra.

**Prueba de uso** — Actualizar una instalación con MIDI guardados. Añadir un MXL, corregir un dedo, cerrar y abrir sin red. Reanudar la práctica, exportar una copia y restaurarla en un perfil vacío. Comparar obras, progreso y digitaciones de ambos formatos.

## Verificación antes de publicar

- [ ] Ejecutar `npm test`, `npm run typecheck` y `npm run build`. Incluir pruebas del importador, correspondencia entre escritura y reproducción, límites de archivos y compatibilidad de copias.
- [ ] Añadir una prueba de navegador reproducible para los tres formatos, las tres vistas, los modos de práctica y los errores de carga. Verificar español e inglés.
- [ ] Ejecutar `npm run verify:practice`, `npm run verify:expression`, `npm run verify:mix`, `npm run verify:pwa` y `npm run verify:upgrade`. Incluir una actualización desde el roadmap 4 con datos guardados.
- [ ] Probar con piano físico de 61 teclas y pedal, y con teléfono real en ambas orientaciones y sin conexión. Registrar por separado las pruebas simuladas y las físicas pendientes.
- [ ] Documentar formatos compatibles, límites, licencias, resultados y problemas conocidos antes de habilitar el acceso público.
