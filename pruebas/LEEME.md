# Pruebas automáticas

Revisan que lo que ya funciona siga funcionando después de un cambio. No tocan el juego, tus
ajustes ni tus partidas: usan una carpeta temporal, puertos libres y un tosu de mentira.

```
node --test pruebas/
```

(Desde la carpeta del proyecto. En Windows, también desde la carpeta de red.)

- `calculos.test.mjs`: los cálculos de la página: el puntaje de un fantasma según las notas
  juzgadas, el ajuste al puntaje guardado, los multiplicadores de mods (lazer y stable), la
  posición por modo.
- `grabador.test.mjs`: qué partidas entrega el grabador (cliente, modo, tuyas y de otros, límites,
  números de usuario para las fotos), los ajustes y que no se puedan cambiar desde otra página. También
  el tosu "atascado" con lazer (`canciones: ''` en `partidaEnVivo`): lo dice `/estado` y no se guardan partidas sin notas.
- `pagina.test.mjs`: la página de verdad en un navegador sin ventana (Edge en Windows, Brave en
  Linux), con el grabador y un tosu de mentira: tabla Local y Global de stable, fotos, los números
  de reserva (`numeros/`, si el skin no trae los suyos), cambiar de mapa, "ajustar", un replay que también es fantasma, lazer, la ventana para stream. Si no hay
  navegador, se saltan.
- `configuracion.test.mjs`: la página de configuración como dentro del programa de Windows (con
  un `window.chrome.webview` de mentira): el resumen de arriba ("Falta tosu", "Abre osu!",
  "Listo · osu! stable"; en la versión empaquetada, "Preparando (solo la primera vez)" y el aviso
  si la descarga falla), las cuatro páginas con pestañas (y que se recuerde la última), la clave
  de osu!, los juegos detectados, la tecla y el cambio de idioma. También `/estado` → `juego`.
- `actualizacion.test.mjs`: cuándo avisar de una versión nueva, y que el paquete lleve todos los archivos que usa
  el grabador. (En las demás pruebas nunca se le pregunta a GitHub: `arrancarGrabador({ proyecto })`.)
- `textos.test.mjs`: que cada texto del programa tenga su línea en `servicios/textos.json` en inglés,
  japonés y chino, con los mismos datos entre llaves, y que no sobre ninguna.
  `node pruebas/textos.test.mjs --faltan` lista los que faltan.
- `importador.test.mjs` (lenta, ~7 min): el importador con los replays de stable de esta
  computadora, contra el puntaje que guardó stable, por modo. Solo con
  `OSU_MOD_PRUEBAS_LENTAS=1` (en PowerShell: `$env:OSU_MOD_PRUEBAS_LENTAS='1'`).

`ayuda.mjs` tiene lo común: partidas de ejemplo, arrancar el grabador, el tosu de mentira (`callar(true)`: como
tosu con osu! cerrado), el navegador (con `captura()` para revisar a ojo) y `COMO_EL_PROGRAMA`.
