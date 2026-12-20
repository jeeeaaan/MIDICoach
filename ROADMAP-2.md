# MIDICoach · Roadmap 2

**Objetivo** — Volver al piano al día siguiente, abrir una canción guardada y saber qué se practicó la última vez. Mantener la aplicación gratuita y útil sin conexión, sin cuentas ni sincronización obligatoria.

El [primer roadmap](ROADMAP.md) recoge el rediseño y las pruebas de la PWA. Este ciclo conserva el teclado como protagonista y reúne las funciones nuevas en **Biblioteca**.

## 1. Biblioteca local

- [x] Permitir abrir un MIDI sin guardarlo y ofrecer **Guardar MIDI actual** después de validar el archivo.
- [x] Guardar una copia en IndexedDB. Usar la misma identificación por contenido que la digitación para reconocer el mismo archivo con otro nombre.
- [x] Mostrar las canciones guardadas más recientes primero, con nombre de archivo y número de notas.
- [x] Permitir abrir la copia o quitarla con confirmación. Conservar el original, los resúmenes y la digitación.
- [ ] Incorporar búsqueda por nombre y favoritos cuando la lista crezca.

**Prueba de uso** — Guardar un MIDI, cerrar la aplicación y volver a tocarlo sin red. Comprobar que dos archivos distintos con igual nombre se mantienen separados y que abrir una copia no pierde la digitación.

## 2. Historial de práctica

- [x] Registrar los resúmenes al completar una canción o un tramo y al pausar un bucle. Excluir Escuchar y sesiones sin actividad.
- [x] Mostrar fecha, canción, tipo de práctica, notas completadas, teclas equivocadas, acordes fuera de tiempo y vueltas. Actualizar la misma sesión al reanudar y volver a pausar un bucle.
- [x] Abrir la canción desde una sesión si hay una copia guardada. Permitir borrar el historial sin quitar canciones.
- [x] Filtrar por canción y periodo. Añadir pistas, velocidad, límites A–B y tiempo efectivo tocando. Completado en el [tercer roadmap](ROADMAP-3.md).
- [x] Comparar intentos del mismo tramo y mostrar los pasajes que siguen costando. Distinguir el modo de entrada para interpretar los fallos del micrófono. Completado en el [tercer roadmap](ROADMAP-3.md).

**Prueba de uso** — Tocar tres vueltas, pausar y reanudar. Al volver a pausar debe aparecer una sola sesión acumulada. Al reiniciar y terminar otra práctica debe aparecer una segunda sesión.

## 3. Continuar donde lo dejé

- [x] Guardar por canción la última posición, pistas, velocidad y tramo. Separar este punto de continuación del historial de resultados.
- [x] Ofrecer **Continuar** y **Desde el inicio**. Reanudar en pausa y al comienzo de un acorde completo.
- [x] Si cambia el rango, adaptar las notas antes de recuperar el punto. Si falta el MIDI, permitir elegir el original.

**Prueba de uso** — Cerrar a mitad de un acorde y volver a abrir en un teclado de 61 teclas. Continuar sin sumar errores ni duplicar el resumen.

El punto se guarda en este navegador al iniciar, completar un grupo, cambiar de velocidad, cometer un error o pausar. Si faltan teclas se busca el siguiente grupo tocable o el último disponible. Al terminar, reiniciar o elegir **Desde el inicio** se elimina el punto de esa canción. **Escuchar** no lo reemplaza.

## 4. Respaldo y control de los datos

- [x] Exportar e importar canciones, historial, digitación y puntos de continuación. Previsualizar conflictos antes de combinar datos.
- [x] Mostrar espacio utilizado y permitir borrar una sesión o los datos de una canción por separado.
- [x] Verificar migraciones en la PWA instalada, falta de espacio y almacenamiento bloqueado.

**Biblioteca → Datos** permite guardar un archivo JSON versionado y combinarlo sin conexión. El valor de espacio es una estimación de los MIDI y datos de práctica, sin la caché de la aplicación ni las muestras. Las copias idénticas se omiten. Los conflictos conservan la versión local salvo que se elija sustituirlos por la del respaldo.

**Límites actuales** — Los datos pertenecen a este navegador y sitio. Borrar los datos del sitio puede eliminarlos. La caché de la PWA y la biblioteca se gestionan por separado. Conviene conservar los MIDI originales. Una práctica incompleta fuera de un bucle todavía no genera un resumen.

## Siguientes decisiones

Tras varias sesiones reales, revisar si aporta más valor entrenar el ritmo, mejorar los acordes por micrófono o traducir la interfaz. El modo de ritmo sería opcional para conservar la práctica al propio paso.

## Verificación de la primera versión

Pasaron 204 pruebas unitarias, 127 comprobaciones de práctica y 25 de la PWA. En Chrome para pruebas se reabrió un MIDI con el servidor apagado. A 320 píxeles la biblioteca cabía en pantalla. Dos pausas del mismo bucle dejaron una sesión de 21 notas. Tras recargar, se abrió la copia desde el historial, se quitó la canción y se comprobó que el resumen seguía disponible. Al borrar el historial se conservaron las digitaciones de la demo.

## Verificación de la etapa 4

Pasaron 212 pruebas unitarias, 131 comprobaciones de práctica y 40 de PWA. Se comprobaron archivos renombrados y homónimos, el borrado de una sesión y la recuperación sin conexión. En un perfil temporal de Chrome se instaló la etapa 3 (`7b0b194`), se actualizó la aplicación y se volvió a abrir sin servidor. Se conservaron un MIDI, un resumen, una digitación v1 y el punto de continuación.

Se simularon el bloqueo del almacenamiento y la falta de espacio durante la importación. En esta última prueba se revirtieron los cambios de la biblioteca y la digitación. Queda probar la transferencia en un teléfono físico y el comportamiento con el almacenamiento del dispositivo realmente lleno.
