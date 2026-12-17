# GhostBoard en Linux

> **Experimental.** La versión para Linux es código para quien sepa arreglárselas: no tiene instalador,
> no baja tosu sola y el importador se compila a mano. La versión pensada para usarse es la de Windows.

Una **ventana de configuración** (la "padre"), que es una ventana normal. Al abrirla, abre también:

- tosu, si no estaba abierto;
- el grabador de partidas;
- las ventanas que **dibujan** el marcador (las "hijas"): encima del juego y, si la activas, la
  ventana para stream.

**Al cerrar la ventana de configuración se cierra todo lo que abrió.**

La configuración es **la misma página que en Windows**: cuatro pestañas (General, En el juego, Stream,
Avanzado), en cuatro idiomas, con el aviso de versiones nuevas y Donar. Cada opción explica para qué
sirve; el detalle está en [`docs/interfaz.md`](../docs/interfaz.md). Este archivo cuenta solo lo propio
de Linux. En Linux se apunta sobre todo a **osu!lazer** (stable no existe para Linux).

## Abrirlo

```
./iniciar.sh                              # o ./ventana/osu-mod.py
./ventana/osu-mod.py --alternar           # ocultar/mostrar el marcador al vuelo (para un atajo)
./ventana/osu-mod.py --salir              # cerrar todo
./ventana/osu-mod.py --demo               # empezar con una partida inventada
```

Abrirlo dos veces no crea dos copias: la segunda solo trae al frente la ventana que ya está abierta.

**Como cualquier programa** (en el lanzador de aplicaciones): `./ventana/instalar-acceso.sh`. Crea
`~/.local/share/applications/ghostboard.desktop` con la ruta de esta carpeta: si la mueves, vuelve a
ejecutarlo.

## Tecla para ocultarlo y mostrarlo

En Windows se elige en la configuración. En Linux (Wayland) un programa no puede mirar el teclado de los
demás, así que se usa un **atajo del escritorio** que ejecute `--alternar`. En Hyprland
(`~/.config/hypr/config/binds.lua`; Super+Shift+M está libre):

```lua
hl.bind(mainMod .. " + SHIFT + M", hl.dsp.exec_cmd("<carpeta>/ventana/osu-mod.py --alternar"), { description = "GhostBoard: mostrar/ocultar el marcador" })
```

En Sway (`~/.config/sway/config`): `bindsym $mod+Shift+m exec <carpeta>/ventana/osu-mod.py --alternar`.
En KDE: Configuración del sistema → Teclado → Atajos → "Añadir nuevo" → "Orden", con la misma orden.

## tosu

- En Linux hay que bajarlo a mano: [sus versiones](https://github.com/tosuapp/tosu/releases), el
  archivo `tosu-linux-….zip`. (En Windows el programa lo baja solo.)
- El programa lo busca, en este orden: donde diga `OSU_MOD_TOSU_BIN`; en
  `~/.local/share/osu_mod/tosu/tosu` (puede ser un enlace: `ln -s <tu tosu> ~/.local/share/osu_mod/tosu/tosu`);
  como `tosu` en el PATH. Si no está, el resumen de arriba lo dice.
- Necesita permiso para leer la memoria de osu!: `sudo setcap cap_sys_ptrace=eip <ruta del archivo de tosu>`
  (al archivo de verdad, no al enlace). Se pierde si tosu se actualiza: conviene `ENABLE_AUTOUPDATE=false`
  en `~/.config/tosu/tosu.env`.
- Si tosu se atasca con lazer (pasa cuando lazer tarda en arrancar: todos los puntajes en 0), el
  programa lo vuelve a abrir solo, como mucho 3 veces.

## Encima del juego

- Es una "capa" de Wayland, como la barra de Noctalia: queda encima del juego en pantalla completa sin
  sacarlo de ella, deja pasar **todos** los clics y nunca toma el teclado.
- **"Solo sobre osu!"**: se oculta si osu! está en otro escritorio, minimizado o si otra ventana tiene el
  foco. Si osu! está en una ventana (no en pantalla completa), el marcador se coloca dentro de ella.
- **Depende del escritorio** (`escritorio.py`; la configuración dice lo que se puede en el tuyo):

  | Escritorio | Encima del juego | Solo sobre osu! |
  |---|---|---|
  | Hyprland | Sí | Sí |
  | KDE Plasma (6) | Sí | Sí (un script de KWin, solo lee, que se quita al cerrar) |
  | Sway | Sí | Sí |
  | niri, COSMIC, Wayfire, river, labwc… | Sí | No: ocupa la pantalla entera y se ve durante la partida aunque pases a otra ventana |
  | GNOME | No (GNOME no lo permite): usa la fuente de navegador de OBS o la ventana para stream | — |

  Probado en Hyprland con el juego; en KDE, Sway y GNOME, sin pantalla (2026-12-17).

## OBS en Linux (Wayland, Hyprland)

- **Lo más simple:** fuente **"Navegador"** con la dirección de la configuración (pestaña Stream),
  400 × 1000 a 60 fps. No necesita ninguna ventana.
- **"Captura de juego"** (obs-vkcapture) solo lista programas abiertos con su lanzador
  (`obs-gamecapture ~/.local/bin/osu-lazer.AppImage`). **"Captura de ventana (Xcomposite)"** solo ve
  programas X11. Para la ventana para stream: **"Captura de ventana (PipeWire)"** → selector de
  Hyprland → pestaña de ventanas ("Allow a restore token" para que no pregunte cada vez).
- Si capturas la pantalla entera, la capa encima del juego ya sale en la grabación: con la fuente de
  navegador además, el marcador saldría dos veces.

## Archivos

- `osu-mod.py`: la ventana de configuración (la página `servicios/configuracion/`, servida por el
  grabador) y el arranque.
- `dibujo.py`: las ventanas que dibujan (capa encima del juego y ventana para stream). Cada una corre en
  su propio proceso; `hijas.py` es cómo les da órdenes el programa.
- `escritorio.py`: qué escritorio es y qué deja hacer; dónde está osu! en Sway y KDE.
- `hyprland.py`: dónde está osu! y si está a la vista en Hyprland (solo lee lo que dice Hyprland).
- `ajustes.py`: los valores de fábrica de los ajustes (la misma lista que `servicios/ajustes.mjs`).
  - Se guardan en `~/.config/osu_mod/ajustes.json`: son de cada computadora, no van en la carpeta
    compartida. El marcador (también el de OBS) los lee a través del grabador.
- Registro: `~/.local/share/osu_mod/osu-mod.log` (botón "Registro" en Avanzado → Estado).

## Consumo (medido con la demo visible, 2560×1440 a 120 Hz)

- ~8 % de un núcleo y ~380 MB de memoria (la mayor parte es WebKit, el motor que dibuja el HTML).
  Desde el 2026-12-17, cada ventana que dibuja va en su propio proceso: unos 130 MB más por cada una
  encendida (medido sin pantalla).
- Usa el motor de dibujo OpenGL de GTK. Con Vulkan, el de por defecto, gastaba 50–95 % de un núcleo.

## Necesita

`gtk4`, `libadwaita`, `gtk4-layer-shell`, `webkitgtk-6.0`, `python-gobject`, `python-cairo`, Node.js y
.NET (10 o más nuevo, para el importador de replays). En Arch/CachyOS: `sudo pacman -S …`. Un escritorio con
Wayland (en X11 puro no está pensado).

En Hyprland no existe "minimizar": la ventana de configuración se puede dejar en otro escritorio.
