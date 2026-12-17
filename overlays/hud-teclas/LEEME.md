# HUD de teclas

Lluvia de teclas + panel de KPS (conteo por tecla, MAX, AVG, CUR, TOT) con gráfica.
Solo **lee** datos a través de tosu: no toca el juego ni tus inputs.

## Probar sin jugar

Abre `index.html?fuente=demo&fondo=%23222` en el navegador (doble clic al
archivo y agrega eso al final de la dirección). Inventa teclas como si fuera
una partida de mania, con descansos y fin de partida incluidos.

## Usarlo con el juego (Linux, lazer)

1. **Una sola vez:** dale a tosu permiso para leer el juego:
   ```
   sudo setcap cap_sys_ptrace=eip <carpeta de tosu>/tosu
   ```
   Hay que repetirlo cada vez que actualices tosu, porque el permiso es del archivo.
2. Abre osu!lazer y después tosu.
3. El HUD está en: **http://127.0.0.1:24050/hud-teclas/**
   - En OBS: *Fuente de navegador* → esa dirección, ancho 1920, alto 1080.
   - Para ver el estado de la conexión: agrega `?debug=1` al final.

Este folder está enlazado dentro de tosu
(`~/.local/share/tosu/static/hud-teclas`), así que cualquier cambio aquí se ve
al recargar.

## Configurar

Todo está en **`config.js`**: nombres de teclas, colores, posiciones, tamaño,
velocidad y dirección de la lluvia, segundos de la gráfica. Guarda el archivo y
recarga la fuente en OBS.

## Límites actuales

- **lazer:** tosu entrega como máximo 4 teclas → perfecto para 4K, no para 5K+.
- **stable en mania (y taiko):** tosu no entrega teclas, así que el HUD se
  queda quieto. Para eso hace falta otra fuente que lea el teclado
  directamente (pendiente).
- tosu revisa el juego cada 10 ms: la lluvia tiene esa precisión (para verla
  sobra).

## En Windows (laptop)

tosu en Windows guarda los overlays en la carpeta `static` junto a `tosu.exe`.
Lo más simple: en `tosu.env` (junto a `tosu.exe`) poner
`STATIC_FOLDER_PATH=` con la ruta a la carpeta `overlays` de este proyecto
en el disco compartido. Así tosu sirve directamente estos overlays.
