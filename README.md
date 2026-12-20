# MIDICoach 🎹

[Practicar ahora](https://midicoach.jeandev.workers.dev/) · [English](README.en.md)

MIDICoach es una aplicación gratuita para practicar piano con archivos MIDI. Las notas bajan hacia el teclado y la canción espera a que toques la nota o el acorde correcto.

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
- Al terminar, pulsa **Practicar este tramo** para repetir el pasaje con más fallos. Puedes ajustar los límites antes de empezar. En repetición, pausa para ver el resumen acumulado.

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
| `npm run verify:practice` | Compila y prueba la práctica con entradas simuladas. |
| `npm run verify:pwa` | Verifica la instalación, la caché y el uso sin conexión después de compilar. |

Las verificaciones en navegador requieren Node.js 22 o posterior y Edge o Chrome.

## Créditos

Las muestras de Salamander Grand Piano V3 proceden de Tone.js y se distribuyen bajo licencia CC BY 3.0. Consulta los créditos en la ayuda de la aplicación.
