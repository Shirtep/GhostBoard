#!/usr/bin/env bash
# Abre el programa del marcador fantasma (ventana de configuración). Él se encarga del
# resto: abre tosu (si no estaba abierto), el grabador y la ventana que dibuja el marcador.
# Al cerrar la ventana de configuración se cierra todo lo que abrió.
#
# Sin ventanas (por ejemplo, solo para OBS desde otra máquina): node servicios/grabador.mjs
cd "$(dirname "$0")" || exit 1
exec ./ventana/osu-mod.py "$@"
