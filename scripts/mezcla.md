# Comparar el sonido de piano

Ejecuta `npm run verify:mix` desde la raíz con Node 22 y Edge o Chrome. La prueba usa Web Audio en un perfil temporal y guarda cuatro WAV de seis segundos en `comparacion.local/`. No se sirven con la PWA. Para volver a generarlos se sobrescriben los mismos cuatro archivos.

| Archivo | Qué escuchar |
| --- | --- |
| `seco.wav` | Ataques, pedal de sostenido y caída natural de referencia. |
| `resonancia.wav` | El primer acorde adquiere un poco más de cuerpo. Las repeticiones sin pedal se mantienen secas. |
| `sala.wav` | La cola después de soltar el acorde y el espacio entre ataques rápidos. |
| `ambos.wav` | La separación entre melodía y bajo con ambos efectos. |

Los archivos usan las muestras de [Salamander Grand Piano V3 de Alexander Holm, CC BY 3.0](../public/samples/salamander/ATTRIBUTION.txt) del banco Expresivo. El pasaje se ha interpretado con las muestras transpuestas, las envolventes y los efectos de MIDICoach. Mantén el mismo volumen al alternar las versiones. La primera parte tiene pedal hasta los 2,65 s. A los 3,5 s empiezan doce notas separadas por 125 ms, sin pedal.

## Mediciones locales

Se usó `OfflineAudioContext` en Edge a 48 kHz y el volumen de la canción al 70 %. La partitura y la ganancia directa fueron idénticas. Los WAV son estéreo PCM de 16 bits sin normalización individual. Las mediciones se hicieron antes de cuantizar a 16 bits.

| Efecto | Cambio RMS en Ligero | Cambio RMS en Expresivo | Mayor cambio RMS en ataques de ambos bancos |
| --- | ---: | ---: | ---: |
| Resonancia | −0,02 dB | −0,02 dB | 0,20 dB |
| Sala | +0,12 dB | +0,15 dB | 0,75 dB |
| Ambos | +0,10 dB | +0,14 dB | 0,75 dB |

La referencia es el pasaje seco de cada banco. Se midieron los ataques entre 8 y 48 ms después de cada inicio programado. La primera muestra que superó 0,0001 en valor absoluto fue la misma en las cuatro mezclas. Al comparar el metrónomo solo con los efectos encendidos y apagados, la diferencia máxima fue cero. También se aislaron el bombo, el bajo y las cuerdas.

En las cuerdas sintetizadas, dos renderizados secos de control llegaron a diferir al terminar los osciladores (residuo RMS de −77,8 dB respecto a la señal). Para los instrumentos de acompañamiento se comprueban tanto la diferencia máxima durante la nota, inferior a 0,00001, como el residuo relativo del pasaje completo con la cola, inferior a −65 dB.

La prueba de margen usa diez notas de piano simultáneas, bajo, cuerdas, bombo y clic, con volumen al máximo. Los picos absolutos fueron 0,881 en Ligero y 0,880 en Expresivo, con 1 como escala completa. Para que todas las notas de Ligero usen las tomas originales en esa prueba, se carga el banco completo en el entorno de escritorio. La aplicación mantiene su ventana de 48 MiB.

## Implementación y límites

- El sonido directo llega al mezclador sin pasar por la convolución. Los dos efectos se suman antes del volumen, el compresor y el limitador. Solo reciben las voces de piano. El metrónomo conserva su volumen y salida propios.
- La resonancia aproxima 56 cuerdas amortiguadas con frecuencias de la escala de piano y una entrada gradual a partir de 12 ms. CC64 abre el envío por canal en vivo. En los archivos se usan los intervalos de pedal de cada nota, ajustados a la velocidad de práctica.
- La sala usa una respuesta estéreo de 720 ms con 18 ms de retardo inicial y agudos atenuados. Las dos respuestas se generan localmente y se reutilizan. No añaden muestras al catálogo ni descargas. Los dos búferes de respuesta suman unos 361 kB a 48 kHz, aparte de la memoria interna de Web Audio.
- La comparación digital permite detectar desplazamientos de ataque y medir el nivel de este pasaje. Queda comprobar con auriculares, altavoces y teclado físico la claridad, la latencia de extremo a extremo y el rendimiento en el dispositivo real.
