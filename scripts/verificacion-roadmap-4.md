# Verificación del roadmap 4

**Resultado local del 22 de diciembre de 2026.** Se ejecutaron las comprobaciones automáticas sobre la aplicación del commit `bc543f9` en Windows, con Node 22.19.0, Vite 8.4.0 y Edge sin interfaz en perfiles temporales. La publicación y las pruebas con dispositivos físicos siguen pendientes.

## Cobertura

| Comprobación | Resultado |
| --- | --- |
| TypeScript y compilación de producción | Correctos, incluida la validación de los manifiestos |
| Pruebas unitarias | 293/293, sin omisiones |
| Practicar con Ligero y Expresivo | 156/156 por banco, incluido el micrófono simulado |
| Expresión y pedal | 44/44 |
| Mezcla | 32/32 |
| PWA de producción | 76/76 |
| PWA con dos bancos adicionales temporales | 81/81 |
| Actualización desde los roadmaps 2 y 3 | 19/19 y 20/20, respectivamente |

Se comprobó la actualización desde `5e5359c` en el mismo origen, con la pieza guardada y la práctica en curso. Tras apagar el servidor, la aplicación recuperó la preferencia de idioma inglés y las 61 teclas. Se comprobó que el Do4 de Ligero en caché (78 718 bytes) se decodificaba y contenía señal. Se compararon la biblioteca, las digitaciones, las sesiones y los puntos de continuación antes y después de la actualización.

En español e inglés se comprobaron los controles de sonido a 320 × 680 y 740 × 360, su tamaño, sus etiquetas y la posibilidad de alcanzarlos tras desplazarse. Se interrumpió la descarga de Expresivo y se provocó `QuotaExceededError` al guardar los MP3 en Cache Storage. Se conservaron las muestras previas, apareció la opción de reintentar y se completaron las 120 sin perder la muestra de Ligero.

En los rangos de 25, 37, 49, 61, 76 y 88 teclas se comprobaron los extremos, las pistas transpuestas una octava arriba o abajo y las omisiones. Se verificó que se conservaban las alturas originales, el pedal y la intensidad para la reproducción.

Durante las primeras ejecuciones Edge cerró la ventana de prueba o dejó la pestaña oculta, suspendiendo la animación. El verificador ahora abre la URL en una pestaña normal del perfil temporal y la mantiene activa. En otra ejecución de Ligero falló una petición local del micrófono simulado. Al repetir la prueba aislada se completaron todas las comprobaciones. La causa de esa petición fallida no quedó confirmada.

## Práctica larga en ordenador

Los archivos de Ligero suman **2 012 677 bytes** en 30 MP3. Los de Expresivo suman **13 747 680 bytes** en 120 MP3. Se comprobó el tamaño en disco y en los manifiestos.

| Banco | Caché inicial | Duración real del audio | Primera decodificación | Primera señal | Pico de muestras retenidas | Solicitudes MP3 | Silencios > 40 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ligero | Vacía | 127,91 s | 384 ms | 9,67 ms | 47,36 MB | 9 | 0 |
| Ligero | Llena | 127,89 s | 137 ms | 9,67 ms | 47,36 MB | 0 | 0 |
| Expresivo | Vacía | 127,83 s | 166 ms | 9,67 ms | 48,38 MB | 36 | 0 |
| Expresivo | Llena | 127,89 s | 142 ms | 9,67 ms | 48,38 MB | 0 | 0 |

Cada fila corresponde a la última ejecución local completa de 480 notas, con cuatro intensidades, cambios de CC64 y ambos efectos activos. El ejercicio de 120 s avanza cuando la interfaz espera la tecla correcta. Las esperas entre pulsaciones explican la duración real. Hubo 480 aciertos y cero errores en cada pasada. En una ejecución anterior de Expresivo con caché llena, el primer MP3 tardó 84 ms en decodificarse. Los tiempos individuales no bastan para concluir que un banco sea más rápido que otro.

- **Primera decodificación** mide desde la activación del audio hasta que se decodifica el primer MP3. La caché llena contiene los archivos comprimidos. La decodificación se inicia en un contexto nuevo. Las cifras dependen del equipo, la carga del navegador y el servidor local.
- **Primera señal** mide desde el primer mensaje MIDI simulado hasta el primer valor de audio por encima de 0,0001, después del limitador. En cada pasada se registraron 479 arranques de muestras para 480 notas. Hay sonido de respaldo mientras se cargan los MP3. Esta medida incluye la respuesta del motor y excluye el teclado físico, el controlador de audio y el altavoz.
- **Memoria** recoge el máximo mostrado para los búferes PCM retenidos por el reproductor, en MB decimales. El límite es 48 MiB (50,33 MB). La memoria total del proceso incluye además decodificaciones en curso, voces en caída y efectos.
- **Continuidad** se mide con un AudioWorklet a 48 kHz sobre la señal digital, en silencio hacia los altavoces. Se buscan intervalos internos de más de 40 ms por debajo del umbral en ambos canales. Edge no expuso el contador de interrupciones del dispositivo de salida. Los cortes físicos y la latencia de extremo a extremo siguen sin verificar.

## Cómo repetirlo

Con las dependencias instaladas y Edge o Chrome disponible, ejecutar desde la raíz en PowerShell. Los verificadores usan perfiles temporales.

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/verify-practice.mjs
$env:MIDICOACH_PIANO = "expressive"
node scripts/verify-practice.mjs
Remove-Item Env:MIDICOACH_PIANO
node scripts/verify-practice.mjs --expression
node scripts/verify-practice.mjs --mix
node scripts/verify-pwa.mjs
node scripts/verify-pwa.mjs --banks
node scripts/verify-pwa.mjs --upgrade
node scripts/verify-pwa.mjs --upgrade --from-roadmap3
foreach ($bank in "light", "expressive") {
  foreach ($cache in "empty", "full") {
    node scripts/verify-practice.mjs --endurance $bank $cache 120
  }
}
```

Para una sola medición con compilación incluida, ejecutar `npm run verify:endurance -- expressive full 120`. El último argumento es la duración musical en segundos, entre 5 y 1800. Cada perfil empieza vacío. Con `full` el verificador guarda el banco antes de activar el audio.

## Pendiente en dispositivos físicos

1. En un teléfono, repetir el mismo pasaje con cada banco antes y después de guardarlo completo. Comparar el arranque, la memoria, la continuidad y la respuesta en ambas orientaciones. Reabrir la PWA sin red y contrastar [las cuatro mezclas](mezcla.md) con auriculares y altavoces.
2. En el teclado de 61 teclas, comprobar la intensidad individual dentro de un acorde, mantener una tecla más de tres segundos y soltar el pedal con otra tecla pulsada. Repetir un tramo A–B, pausar y desconectar. Confirmar que las notas omitidas siguen en el acompañamiento y que no quedan voces sostenidas.
