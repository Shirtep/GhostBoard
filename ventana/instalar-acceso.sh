#!/usr/bin/env bash
# Agrega GhostBoard al lanzador de aplicaciones (el menú), con la ruta de esta carpeta: toma
# osu-mod.desktop y cambia @CARPETA@ por donde está el proyecto. Si mueves la carpeta, vuelve a
# ejecutarlo. Para quitarlo: borrar ~/.local/share/applications/ghostboard.desktop
set -euo pipefail
carpeta="$(cd "$(dirname "$0")/.." && pwd)"
destino="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$destino"
# En Exec= la ruta va entre comillas (por si tiene espacios). Ahí el estándar de los .desktop pide
# dos barras antes de \ " ` y $.
ruta_exec="$(printf '%s' "$carpeta" | sed -e 's/[\\"`$]/\\\\&/g')"
contenido="$(<"$carpeta/ventana/osu-mod.desktop")"
contenido="${contenido//\"@CARPETA@/\""$ruta_exec"}"
contenido="${contenido//@CARPETA@/"$carpeta"}"
printf '%s\n' "$contenido" > "$destino/ghostboard.desktop"
echo "Listo: $destino/ghostboard.desktop"
