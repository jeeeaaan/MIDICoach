# Registrar un piano en MIDICoach

Cada piano se distribuye con la aplicación. El catálogo se incluye en el código de la PWA y las grabaciones se descargan a demanda. La opción **Guardar sin conexión** descarga todo el banco seleccionado.

## Archivos y catálogo

1. Guarda los MP3 en una carpeta propia bajo `public/samples/`. Usa grabaciones con permiso de redistribución, conserva los avisos de licencia y documenta sus transformaciones. Los créditos del selector enlazan la fuente declarada.
2. Crea un manifiesto en `src/audio/`. Puedes copiar [light.json](../src/audio/light.json) o [expressive.json](../src/audio/expressive.json). Este ejemplo usa tamaños ilustrativos que debes sustituir por los reales.

```json
{
  "id": "estudio",
  "version": 1,
  "name": "Estudio",
  "nameEn": "Studio",
  "author": "Autor de las grabaciones",
  "license": "CC BY 4.0",
  "attribution": "Piano de estudio",
  "source": "https://example.org/piano",
  "gain": 0.35,
  "bytes": 240000,
  "samples": [
    {"path":"estudio/a.mp3","bytes":70000,"midi":48,"min":1,"max":55},
    {"path":"estudio/b.mp3","bytes":90000,"midi":48,"min":56,"max":127},
    {"path":"estudio/c.mp3","bytes":80000,"midi":64,"min":1,"max":127}
  ]
}
```

3. Importa el JSON y añade la entrada en [catalog.ts](../src/audio/catalog.ts). Mantén los otros bancos que quieras ofrecer. El primero es el predeterminado.

```ts
import estudio from "./estudio.json" with { type: "json" };
// Junto con las demás importaciones del catálogo.
export const catalog: PianoManifest[] = [light, expressive, estudio];
```

4. Ejecuta `npm run build`. El validador de Vite revisa metadatos, archivos, tamaños, cabeceras MP3 y rangos. Usa `npm run preview` y abre `/?piano=estudio` para probarlo. Comprueba la decodificación, el volumen y los cambios de capa con audio real.

## Cómo interpretar el manifiesto

- `id` empieza con una letra minúscula y admite letras ASCII minúsculas, dígitos y guiones. Debe ser único y estable. `nameEn` es opcional. La fuente de los créditos debe usar HTTPS.
- Cada ruta es relativa a `public/samples/`, con barras normales, letras ASCII, dígitos, guiones o guiones bajos y extensión MP3. Las rutas son exclusivas de cada grabación. Los tamaños se expresan en bytes, incluido el total del banco.
- `midi` es la altura grabada (0–127). Cada altura debe cubrir una vez las intensidades 1–127 mediante intervalos inclusivos `min` y `max`. La velocidad cero libera la tecla. Se utiliza la altura más cercana y, en caso de empate, la más grave. La velocidad de reproducción se multiplica por `2 ** ((tecla - midi) / 12)`.
- `gain` es la ganancia de referencia, mayor que cero y hasta 1. Por defecto se aplica una curva de intensidad. Para calibrar la dinámica grabada, indica en todas las capas de una altura una intensidad de referencia `anchor` dentro de su intervalo y el nivel RMS de ataque `attackDb` en dBFS. El motor interpola entre referencias. El número original de capa de Salamander (`layer`) es solo informativo.
- Conviene distribuir suficientes alturas y usar tomas cortas. El reproductor estima la ventana de precarga con seis segundos estéreo por muestra y controla la memoria retenida con el tamaño real de los búferes.

## Actualizaciones y pruebas

Conserva el identificador e incrementa `version` (entero positivo) cuando sustituyas grabaciones. Usa rutas nuevas para los MP3 modificados, de modo que una versión abierta anteriormente no reciba otro contenido bajo la misma URL. La caché se separa por banco y versión. Si las grabaciones siguen vigentes conserva la versión y las rutas. Los cambios de nombre o créditos por sí solos no requieren volver a descargar.

**Actualizar piano** prepara la versión nueva y retira las anteriores de esa instalación al terminar. Una descarga interrumpida conserva el avance. **Liberar espacio** borra las muestras del piano seleccionado, incluidas las versiones antiguas. Al faltar una grabación se busca otra capa disponible, el piano anterior o el predeterminado. Como último recurso se usa el sintetizador.

Ejecuta `npm run verify:banks` en Edge o Chrome. Crea una copia temporal con dos bancos de prueba a partir de MP3 locales, comprueba el cambio durante la práctica, la actualización, la reapertura sin red y la eliminación independiente. Esos bancos quedan fuera de la compilación de distribución.
