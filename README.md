# MIDICoach 🎹

[Practicar ahora](https://midicoach.jeandev.workers.dev/) · [English](README.en.md)

MIDICoach es una aplicación gratuita para practicar piano con archivos MIDI. Las notas bajan hacia el teclado y la canción espera a que toques la nota o el acorde correcto.

La aplicación se abre en español. En **Ajustes → Idioma** puedes elegir **English** sin interrumpir la práctica. La elección se guarda en este navegador y funciona sin conexión. Las notas pasan de Do, Re, Mi a C, D, E. Los nombres de archivos y pistas se conservan.

## Empieza a tocar

1. Abre MIDICoach y elige **Probar una canción** o **Abrir mi MIDI** para cargar un archivo `.mid` o `.midi`.
2. Usa el teclado de la pantalla o pulsa **Conectar piano** y concede acceso a tu teclado MIDI. También puedes elegir el micrófono experimental en **Ajustes**.
3. En **Opciones**, selecciona las pistas que quieras practicar.
4. Elige **Practicar** y pulsa **Iniciar**. Si prefieres oír primero la canción completa, elige **Escuchar**.

## Practica a tu ritmo

- En **Biblioteca**, guarda una copia del MIDI para abrirla sin conexión y consulta tus resúmenes en **Historial**.
- Al abrir de nuevo la misma canción en **Practicar**, elige **Continuar** y luego **Reanudar**. Volverás al acorde pendiente con tus pistas, velocidad y tramo. **Desde el inicio** descarta el punto guardado y conserva el historial.
- Ajusta la velocidad, activa la cuenta de entrada o repite un tramo A–B.
- Elige un teclado de 25, 37, 49, 61, 76 u 88 teclas o calibra tu propio rango.
- Asigna dedos a las notas o genera sugerencias de digitación. Tus cambios se guardan por canción en el navegador.
- Usa la pantalla completa para concentrarte en las notas. Toca la zona de notas para recuperar los controles.
- Al terminar, pulsa **Practicar este tramo** para preparar un repaso. Puedes ajustar los límites y la velocidad antes de empezar. En repetición, pausa para ver el resumen acumulado.

## Practicar con ritmo

En **Opciones → Ritmo**, activa **Practicar con ritmo** y pulsa **Iniciar**. Las notas avanzan aunque dejes pasar alguna. Puedes tocar con MIDI o con el teclado en pantalla. Desactiva Ritmo para volver a esperar cada nota o acorde. Cambiar esta opción reinicia el intento.

| Resultado | Momento de la pulsación |
| --- | --- |
| A tiempo | Hasta 80 ms antes o después del pulso |
| Anticipación | Más de 80 ms y hasta 200 ms antes |
| Retraso | Más de 80 ms y hasta 200 ms después |
| Omisión | Falta alguna tecla al cerrar la ventana de 200 ms |

Cada acorde cuenta una vez. Si está completo, se evalúa la tecla más alejada del pulso. Las teclas equivocadas se registran aparte. Las notas que no caben en el rango del teclado quedan fuera de la evaluación. El micrófono sigue disponible en la práctica habitual mientras se comprueba su latencia.

## Metrónomo

Activa **Ajustes → Sonido → Metrónomo** y ajusta su volumen. Está apagado al abrir la aplicación. Funciona en **Practicar**, **Ritmo** y **Escuchar**, incluso sin piano conectado y con el audio de la canción apagado. Si utilizas el micrófono, usa audífonos para evitar que capte el clic.

El primer pulso de cada compás suena más agudo. El metrónomo sigue el tempo, el compás y la velocidad de reproducción. Se silencia en pausa y mientras la canción espera una nota. En un tramo A–B, los cuatro pulsos de entrada usan el tempo y el compás vigentes en A.

## Progreso por canción

En **Biblioteca → Historial**, elige una canción y un periodo para ver las sesiones y el tiempo efectivo. La espera para tocar una nota o acorde cuenta como práctica. Las pausas, la cuenta de entrada y **Escuchar** quedan fuera.

Cada intento se compara con el anterior del periodo que coincida en canción, tramo, tipo de práctica, pistas, velocidad, rango, cuenta de entrada y forma de tocar. A las teclas equivocadas se suman los acordes fuera de tiempo en la práctica habitual o las anticipaciones, retrasos y omisiones en Ritmo. El promedio solo incluye vueltas completas. Los totales también incluyen la vuelta en curso.

Si cambias de velocidad, entrada o rango durante una práctica, verás el resumen sin comparación. Los resúmenes y puntos de continuación antiguos se conservan con los datos que registraron.

## Repaso entre sesiones

Cuando el mismo tipo de fallo aparece en la misma nota o acorde en dos sesiones comparables consecutivas, el resumen propone un **Repaso sugerido**. Verás el momento, el motivo y el número de sesiones. Si solo hay un intento, puedes repasar los fallos de esa sesión manualmente.

**Practicar este tramo** prepara una repetición A–B con una nota o acorde de contexto a cada lado, si caben. Ajusta los límites o la velocidad y pulsa **Iniciar**. Completa al menos una vuelta y pausa para ver si bajaron los fallos por vuelta en el punto difícil. Puedes acortar el tramo conservando ese punto. Para comparar, mantén las mismas pistas, velocidad, modo, rango, cuenta de entrada y forma de tocar.

En **Biblioteca → Historial → Fallos por pasaje** puedes distinguir teclas equivocadas, acordes fuera de tiempo y errores de ritmo. Las vueltas parciales se muestran por separado. Los resúmenes antiguos sin este detalle se conservan y quedan fuera de las comparaciones por pasaje.

## Respaldo de tus prácticas

En **Biblioteca → Datos**, puedes ver el espacio aproximado que ocupan tus prácticas y exportar un archivo JSON. Incluye los MIDI guardados en la biblioteca, el historial, las digitaciones y los puntos de continuación. Conserva los archivos originales, en especial los que abriste sin guardar.

Para llevar tus prácticas a otro dispositivo, elige **Importar**, revisa los conflictos y pulsa **Combinar**. Por defecto se conservan los datos locales. Puedes elegir usar la versión del respaldo para todos los conflictos. Los MIDI idénticos se reconocen aunque cambie el nombre. La calibración y el rango del teclado se quedan en cada dispositivo.

En **Historial**, **Borrar sesión** quita un resumen. En **Canciones**, **Quitar** elimina solo la copia del MIDI. Para borrar todo lo asociado a una canción, selecciónala en **Datos** y confirma.

## Compatibilidad y uso sin conexión

Puedes practicar con el teclado en pantalla sin conectar un piano. Para usar un piano MIDI necesitas un navegador compatible con Web MIDI, como Chrome o Edge en escritorio. El reconocimiento por micrófono es experimental y puede confundir algunos acordes.

Puedes instalar MIDICoach en dispositivos compatibles. Tras la primera visita, la aplicación funciona sin conexión. Las muestras de piano se descargan al usarlas. Si una muestra no está disponible, se usa un sonido básico.

## Desarrollo local

El proyecto usa TypeScript, Vite, HTML, CSS, Canvas, Web MIDI, Web Audio y un service worker. Necesitas [Node.js](https://nodejs.org/) y npm.

Descarga o clona el repositorio y ejecuta estos comandos en la carpeta del proyecto.

```bash
npm install
npm run dev
```

Abre la dirección que aparece en la terminal.

| Comando | Función |
| --- | --- |
| `npm test` | Ejecuta las pruebas unitarias. |
| `npm run typecheck` | Comprueba los tipos de TypeScript. |
| `npm run build` | Comprueba los tipos y genera la versión de producción. |
| `npm run preview` | Sirve la versión compilada en local. |
| `npm run build:scores` | Compila la PWA de prueba con MIDI, MusicXML y MXL en `dist-scores`. |
| `npm run preview:scores` | Sirve la PWA con partituras para probarla en local. |
| `npm run verify:navigation` | Comprueba la navegación, el visor y la práctica con partituras en desarrollo. |
| `npm run verify:scores` | Actualiza una instalación del roadmap 4, comprueba la restauración sin red y mide una obra larga en Edge o Chrome. Requiere Git, `tar` y el commit `bc543f9`. |
| `npm run verify:practice` | Compila y prueba la práctica con entradas simuladas. |
| `npm run verify:expression` | Prueba la intensidad, la duración y el pedal CC64 en un teclado simulado de 61 teclas y en la reproducción del archivo. |
| `npm run verify:pwa` | Verifica la instalación, la caché y el uso sin conexión después de compilar. |
| `npm run verify:upgrade` | Compila, ejecuta las pruebas de PWA y comprueba la actualización desde el segundo roadmap y la restauración de ambas generaciones de respaldos. |

Las verificaciones en navegador requieren Node.js 22 o posterior y Edge o Chrome.

Para probar la actualización también necesitas Git, `tar` y el commit `2dbd312` en el historial local. La prueba usa un perfil temporal del navegador y genera sus propios MIDI y respaldos. Consulta las comprobaciones pendientes con dispositivos físicos en el [tercer roadmap](ROADMAP-3.md).

## Probar partituras sin conexión

La entrada de partituras está en desarrollo. La compilación de producción sigue abriendo MIDI. Para probar la versión instalable con partituras, ejecuta `npm run build:scores` y después `npm run preview:scores`. Usa la misma dirección local y el mismo perfil de navegador para conservar los datos entre visitas.

1. Elige **MusicXML / MXL · Partitura** con conexión y espera a que aparezca **Visor disponible sin conexión**. Si la descarga se interrumpe, pulsa **Reintentar**.
2. Abre [Dos vueltas](examples/piano.mxl) y pulsa **Biblioteca → Guardar partitura actual**. La aplicación guarda el archivo original en este dispositivo. La digitación, las manos y los ajustes de práctica se guardan automáticamente.
3. Cierra la pestaña, detén el servidor local y vuelve a la misma dirección. Abre la obra desde **Biblioteca**. Si hay un punto de práctica, pulsa **Reanudar** para tocar el acorde pendiente.
4. En **Biblioteca → Datos** puedes exportar un respaldo. La versión con partituras lee también los respaldos MIDI antiguos. Mantén una copia de los archivos originales fuera del navegador.

Consulta los [formatos admitidos, límites y mediciones del roadmap 5](ROADMAP-5.md). El visor utiliza notación SVG y fuentes del dispositivo. Las muestras de piano se gestionan aparte.

## Elegir piano y practicar sin conexión

En **Ajustes → Sonido → Piano** elige Ligero (30 muestras, 2,01 MB en total) o
Expresivo (120 muestras, 13,75 MB). La aplicación empieza con Ligero y recuerda
tu elección en este dispositivo. Puedes cambiar de sonido durante la canción.

Conecta el piano MIDI y activa **Ajustes → Sonido → Audio**. En **Practicar** y
**Ritmo**, cada tecla acertada responde a la intensidad de tu pulsación. Prueba
a tocar el bajo suavemente y destacar la melodía del acorde. Con Expresivo
también cambia el timbre. La intensidad no afecta a la evaluación ni se guarda
en el historial. El acompañamiento y **Escuchar** respetan el archivo original.

Mantén una tecla pulsada para dejarla resonar. El pedal de sostenido (CC64)
prolonga las notas que sueltas en su canal. Al levantarlo, las que mantienes
pulsadas siguen sonando. Cada grabación decae hasta su final natural.
El pedal del archivo controla el acompañamiento y **Escuchar**, incluso al
saltar a otro pasaje. La evaluación de acordes sigue usando las pulsaciones.

En **Ajustes → Sonido → Piano** puedes activar **Resonancia con pedal**
para dar más cuerpo a las notas con el pedal bajado y **Reverberación de sala**
para añadir una cola estéreo breve. **Sonido seco** apaga ambos efectos
sin cambiar el sostenido ni el volumen. Es la mezcla inicial. La aplicación
recuerda los dos ajustes en este dispositivo. El metrónomo y la percusión
quedan fuera de los efectos. No se descargan grabaciones adicionales.

Ejecuta `npm run verify:mix` para [comparar las cuatro mezclas](scripts/mezcla.md)
con el mismo pasaje en Edge o Chrome.

El teclado de bienvenida usa el piano elegido. Las teclas en pantalla tienen
una intensidad fija. Si la muestra aún no está lista, se usa el sonido disponible
para que la pulsación se oiga de inmediato.

Al activar el audio se preparan las próximas notas. Para tener todas las alturas
e intensidades disponibles sin red, pulsa **Guardar sin conexión** y espera a que
aparezca **Listo sin conexión**. Puedes pausar, reanudar o reintentar la descarga.
**Liberar espacio** quita las muestras guardadas del piano elegido y conserva
el otro piano, los MIDI y los datos de práctica. Al usarlo de nuevo con conexión
se guardarán las muestras necesarias.

Si hay una versión nueva, **Actualizar piano** conserva la descarga anterior
hasta completar la nueva. La selección, los créditos y el espacio ocupado
se muestran por banco. Si faltan grabaciones se intenta usar otra capa,
el piano anterior o el sonido de respaldo.

Consulta la [guía para registrar otro piano](scripts/pianos.md) y la
[preparación de Salamander y prueba de escucha](scripts/salamander.md).
Para probar la actualización desde el tercer roadmap, compila y ejecuta
`node scripts/verify-pwa.mjs --upgrade --from-roadmap3` con el commit `5e5359c` disponible.

## Créditos

Salamander Grand Piano V3 de Alexander Holm se distribuye bajo CC BY 3.0. Ligero utiliza las muestras de Tone.js y Expresivo se convirtió desde los WAV originales. Consulta la [atribución y las transformaciones](public/samples/salamander/ATTRIBUTION.txt).
