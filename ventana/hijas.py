# Las ventanas que dibujan el marcador ("hijas"), vistas desde el programa (osu-mod.py).
#
# Cada una corre en su PROPIO proceso (dibujo.py) y el programa le da órdenes. Por qué: en Sway y en
# KDE (probados sin pantalla el 2026-12-17), la segunda página de WebKit de un mismo programa no
# recibía su tamaño (se quedaba en 0×0) y el marcador no se veía; con cada página en su proceso
# funcionó siempre. (En Hyprland andaba igual: así queda el mismo camino en todos.)
#
# Se hablan con una línea de JSON por mensaje:
#   órdenes (programa → ventana, por su entrada):
#     {"orden": "ejemplo", "ejemplo": "&fuente=demo…"}       cambiar la partida de ejemplo
#     {"orden": "recargar"}                                   volver a cargar la página (otro idioma)
#     {"orden": "ajustes"}                                    que la página lea ya los ajustes
#     {"orden": "mostrar", "si": true, "monitor": "DP-1"}     (capa) mostrar u ocultar; monitor null =
#                                                             el que elija el escritorio
#     {"orden": "area", "area": [x, y, ancho, alto] | null}   (capa) dónde está osu! en el monitor;
#                                                             null = la pantalla entera
#     {"orden": "cerrar"}
#   avisos (ventana → programa, por su salida):
#     {"aviso": "motivo", "texto": "…"}                       por qué se ve o no (lo dice la página)
#     {"aviso": "pagina", "mostrar": true}                    (capa) la página pide verse: hay partida
#     {"aviso": "cerrada"}                                    (stream) la cerraste tú
#   Si se cierra su entrada (el programa terminó, aunque sea de golpe), la ventana se cierra sola.
#   Lo que la ventana escribe en su salida de errores (y la consola de la página) va al registro.
#
# Lo que decide si la capa se ve (la partida, el atajo, dónde está osu!) se queda en el programa:
# es el que sabe del escritorio (escritorio.py).
import json
import os
import sys

from gi.repository import Gio, GLib

DIBUJO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dibujo.py")


def que_mostrar(activada, pide_verse, solo_sobre_osu, osu):
    """¿Se ve la capa? Devuelve (mostrar, monitor, area).
    osu: lo que dice el escritorio, (visible, con_foco, monitor, area), o None si no lo sabe, si no
    encontró osu! o si es la partida de ejemplo. monitor None = el que elija el escritorio;
    area None = la pantalla entera."""
    if not (activada and pide_verse):
        return False, None, None
    if osu is None:
        return True, None, None
    visible, con_foco, monitor, area = osu
    return bool((visible and con_foco) or not solo_sobre_osu), monitor, tuple(area) if area else None


def atender(ventana, linea):
    """(En la ventana) cumplir una orden del programa. Devuelve False si hay que cerrar."""
    try:
        orden = json.loads(linea)
    except ValueError:
        orden = None
    if not isinstance(orden, dict):
        print(f"orden que no entiendo: {linea!r}", file=sys.stderr, flush=True)
        return True
    que = orden.get("orden")
    if que == "cerrar":
        return False
    if que == "ejemplo":
        ventana.con_ejemplo(orden.get("ejemplo") or "")
    elif que == "recargar":
        ventana.recargar()
    elif que == "ajustes":
        ventana.recargar_ajustes()
    elif que == "mostrar" and hasattr(ventana, "mostrar"):
        ventana.mostrar(orden.get("si") is True, orden.get("monitor"))
    elif que == "area" and hasattr(ventana, "poner_area"):
        area = orden.get("area")
        ventana.poner_area(tuple(area) if area else None)
    return True


def leer_lineas(flujo, al_leer, al_terminar):
    """Leer un flujo línea por línea sin trabar el programa. al_terminar() cuando se acaba."""
    datos = Gio.DataInputStream.new(flujo)

    def seguir(_datos, resultado):
        try:
            linea, _ = datos.read_line_finish_utf8(resultado)
        except GLib.Error:
            linea = None
        if linea is None:
            al_terminar()
            return
        al_leer(linea)
        datos.read_line_async(GLib.PRIORITY_DEFAULT, None, seguir)

    datos.read_line_async(GLib.PRIORITY_DEFAULT, None, seguir)


class Hija:
    """Una ventana que dibuja, en su proceso. al_terminar(hija) se llama si termina sin que se lo
    pidamos (la cerraste tú, si es la de stream, o se cayó)."""

    tipo = ""
    programa = None  # para las pruebas: otro programa en lugar de dibujo.py

    def __init__(self, ejemplo, al_terminar, prueba=False, log=print):
        self.ejemplo = ejemplo  # "" o "&fuente=demo[&aspecto=stable|lazer]": la partida de ejemplo
        self.al_terminar = al_terminar
        self.log = log
        self.motivo = None
        self.cerrada = False  # se la cerró desde el programa
        self.cerrada_por_ti = False  # (stream) la cerraste tú
        orden = (self.programa or [sys.executable, DIBUJO]) + [self.tipo, "--ejemplo=" + ejemplo]
        if prueba:
            orden.append("--prueba")
        lanzador = Gio.SubprocessLauncher.new(Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE
                                              | Gio.SubprocessFlags.STDERR_PIPE)
        self.proceso = lanzador.spawnv(orden)
        self.entrada = self.proceso.get_stdin_pipe()
        leer_lineas(self.proceso.get_stdout_pipe(), self.al_leer, self.al_acabar)
        leer_lineas(self.proceso.get_stderr_pipe(), self.al_escribir, lambda: None)

    def ordenar(self, **orden):
        if self.cerrada:
            return
        try:
            self.entrada.write_all((json.dumps(orden) + "\n").encode("utf-8"), None)
        except GLib.Error as error:
            self.log(f"[{self.tipo}] no se le pudo dar la orden {orden.get('orden')}: {error.message}")

    def al_escribir(self, linea):
        """Lo que escribe aparte (sus mensajes, la consola de la página): al registro."""
        if linea.strip():
            self.log(f"[{self.tipo}]", linea.rstrip())

    def al_leer(self, linea):
        try:
            aviso = json.loads(linea)
        except ValueError:
            aviso = None
        if isinstance(aviso, dict):
            self.al_avisar(aviso)
        else:
            self.al_escribir(linea)

    def al_avisar(self, aviso):
        if aviso.get("aviso") == "motivo":
            self.motivo = str(aviso.get("texto"))
        elif aviso.get("aviso") == "cerrada":
            self.cerrada_por_ti = True

    def al_acabar(self):
        """Terminó su proceso (se cierra su salida)."""
        if not self.cerrada:
            self.cerrada = True
            self.al_terminar(self)

    def estado(self):
        """Por qué se ve o no el marcador (para la ventana de configuración)."""
        return self.motivo or "esperando datos de tosu"

    def con_ejemplo(self, ejemplo):
        if ejemplo != self.ejemplo:
            self.ejemplo = ejemplo
            self.ordenar(orden="ejemplo", ejemplo=ejemplo)

    def recargar(self):
        self.ordenar(orden="recargar")

    def recargar_ajustes(self):
        self.ordenar(orden="ajustes")

    def cerrar(self):
        """Cerrarla (si ya no responde, igual se cierra: al cerrarse su entrada)."""
        if self.cerrada:
            return
        self.ordenar(orden="cerrar")
        self.cerrada = True
        try:
            self.entrada.close(None)
        except GLib.Error:
            pass


class Capa(Hija):
    """Encima del juego: se ve solo durante la partida, si no la ocultaste con el atajo y (con
    «Solo sobre osu!») si osu! está a la vista y con el foco."""

    tipo = "capa"

    def __init__(self, escritorio, ejemplo, solo_sobre_osu, al_terminar, prueba=False, log=print):
        self.escritorio = escritorio  # el de escritorio.detectar(): dice dónde está osu!, si lo sabe
        self.activada = True  # se alterna con --alternar (atajo de teclado)
        self.pide_verse = False  # lo decide la página: ¿hay partida en curso?
        self.solo_sobre_osu = solo_sobre_osu
        self.visible = False
        self.area = None
        self.revision = None
        super().__init__(ejemplo, al_terminar, prueba, log)

    def al_avisar(self, aviso):
        super().al_avisar(aviso)
        if aviso.get("aviso") == "pagina":
            self.pide_verse = aviso.get("mostrar") is True
            self.actualizar()
            # Durante la partida, revisar cada segundo dónde está osu! (si es una ventana y le
            # cambias el tamaño, no todos los escritorios avisan).
            if self.pide_verse and self.revision is None:
                self.revision = GLib.timeout_add_seconds(1, self.revisar)

    def revisar(self):
        if not self.pide_verse or self.cerrada:
            self.revision = None
            return False
        self.actualizar()
        return True

    def actualizar(self):
        """Mostrar u ocultar según la partida, el atajo y dónde está osu!."""
        if self.cerrada:
            return
        quiere = self.activada and self.pide_verse
        osu = self.escritorio.donde_esta_osu() if quiere and not self.ejemplo else None
        mostrar, monitor, area = que_mostrar(self.activada, self.pide_verse, self.solo_sobre_osu, osu)
        if quiere and area != self.area:
            self.area = area
            self.ordenar(orden="area", area=area)
        if mostrar != self.visible:
            self.visible = mostrar
            self.ordenar(orden="mostrar", si=mostrar, monitor=monitor)

    def estado(self):
        if not self.activada:
            return "oculto: desactivado con el atajo (--alternar)"
        if self.pide_verse and not self.visible:
            return "oculto: osu! no está a la vista o no tiene el foco («Solo sobre osu!»)"
        return super().estado()

    def alternar(self):
        self.activada = not self.activada
        self.log("[capa] " + ("activada" if self.activada else "desactivada (no se mostrará hasta reactivarla)"))
        self.actualizar()

    def cerrar(self):
        if self.revision is not None:
            GLib.source_remove(self.revision)
            self.revision = None
        super().cerrar()


class Stream(Hija):
    """La ventana para stream: una ventana normal, para capturarla en OBS."""

    tipo = "stream"
