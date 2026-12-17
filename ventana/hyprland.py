# Vigila la ventana de osu! en Hyprland (solo lectura): si está a la vista, si tiene
# el foco y dónde está. Así el marcador se dibuja solo encima de osu!.
#
# Usa los dos "sockets" de Hyprland:
#   .socket.sock  → preguntas ("j/clients" = lista de ventanas en JSON), como hyprctl
#   .socket2.sock → avisos (cambió el foco, el escritorio, la pantalla completa…)
import json
import os
import socket

from gi.repository import GLib

CLASES_DEL_JUEGO = ("osu!", "osu!.exe")  # lazer (nativo) y stable (Wine)


def _carpeta():
    firma = os.environ.get("HYPRLAND_INSTANCE_SIGNATURE")
    base = os.environ.get("XDG_RUNTIME_DIR")
    return os.path.join(base, "hypr", firma) if firma and base else None


def preguntar(orden):
    """Pregunta algo a Hyprland, p. ej. "j/clients". None si no se puede."""
    carpeta = _carpeta()
    if not carpeta:
        return None
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
            s.settimeout(1)
            s.connect(os.path.join(carpeta, ".socket.sock"))
            s.sendall(orden.encode())
            datos = b""
            while trozo := s.recv(65536):
                datos += trozo
        return json.loads(datos)
    except (OSError, ValueError):
        return None


def donde_esta_osu():
    """
    (visible, con_foco, monitor, area) de la ventana de osu!, o None si no está abierto
    (o si esto no es Hyprland). area = (x, y, ancho, alto) dentro de su monitor.
    """
    ventanas = preguntar("j/clients")
    monitores = preguntar("j/monitors")
    activa = preguntar("j/activewindow") or {}
    if not ventanas or not monitores:
        return None
    juego = next((v for v in ventanas if v.get("class") in CLASES_DEL_JUEGO and v.get("mapped", True)), None)
    if not juego:
        return None
    monitor = next((m for m in monitores if m["id"] == juego.get("monitor")), None)
    if not monitor:
        return None

    # A la vista = su escritorio es el que se ve en ese monitor (por nombre: los
    # escritorios con nombre, como "gaming", no tienen número).
    escritorio = juego.get("workspace", {}).get("name")
    visible = escritorio in (monitor.get("activeWorkspace", {}).get("name"),
                             monitor.get("specialWorkspace", {}).get("name"))
    visible = visible and not juego.get("hidden", False)
    con_foco = activa.get("address") == juego.get("address")

    escala = monitor.get("scale", 1) or 1
    if juego.get("fullscreen"):
        area = (0, 0, monitor["width"] / escala, monitor["height"] / escala)
    else:
        (x, y), (ancho, alto) = juego["at"], juego["size"]
        area = (x - monitor["x"], y - monitor["y"], ancho, alto)
    return visible, con_foco, monitor["name"], area


class AvisosDeHyprland:
    """Llama a `al_cambiar()` cada vez que Hyprland avisa de algo (foco, escritorio…)."""

    def __init__(self, al_cambiar):
        self.al_cambiar = al_cambiar
        self.conexion = None
        self.pendiente = False
        self.conectar()

    def conectar(self):
        carpeta = _carpeta()
        if not carpeta:
            return
        try:
            self.conexion = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            self.conexion.connect(os.path.join(carpeta, ".socket2.sock"))
            self.conexion.setblocking(False)
        except OSError:
            self.conexion = None
            return
        GLib.io_add_watch(self.conexion.fileno(), GLib.PRIORITY_DEFAULT,
                          GLib.IOCondition.IN | GLib.IOCondition.HUP | GLib.IOCondition.ERR, self.al_leer)

    def al_leer(self, *_):
        try:
            datos = self.conexion.recv(65536)
        except BlockingIOError:
            return True
        except OSError:
            datos = b""
        if not datos:  # Hyprland cerró la conexión: reintentar en 2 s
            self.conexion.close()
            GLib.timeout_add_seconds(2, lambda: (self.conectar(), False)[1])
            return False
        # Llegan muchos avisos seguidos: juntarlos en una sola revisión.
        if not self.pendiente:
            self.pendiente = True
            GLib.timeout_add(60, self.avisar)
        return True

    def avisar(self):
        self.pendiente = False
        self.al_cambiar()
        return False
