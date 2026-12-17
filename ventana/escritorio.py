# Qué escritorio es y qué deja hacer (todo de solo lectura: nunca se toca la ventana de osu!).
#
#   capa → ¿se puede dibujar encima del juego? Hace falta el protocolo "wlr-layer-shell": lo tienen
#          Hyprland, KDE Plasma, Sway, niri, COSMIC, Wayfire, river, labwc… GNOME no.
#   foco → ¿se puede saber dónde está osu! y si tiene el foco? Para "Solo sobre osu!" y para dibujar
#          dentro de la ventana de osu! cuando no está en pantalla completa. Cada escritorio lo dice a
#          su manera:
#            Hyprland  → su socket (hyprland.py)
#            Sway      → su socket (el protocolo de i3)
#            KDE       → un script de KWin que nos avisa por D-Bus cuando cambia algo
#          En los demás no se sabe: la capa ocupa la pantalla entera y se ve durante la partida,
#          aunque pases a otra ventana.
#
# Uso: escritorio = detectar(app, al_cambiar). al_cambiar() se llama cuando algo cambió (foco,
# escritorio, tamaño…); después, escritorio.donde_esta_osu() dice cómo está osu!.
import json
import os
import socket
import struct

from gi.repository import Gio, GLib
from gi.repository import Gtk4LayerShell as Capa

import hyprland

# lazer (su "app_id" de Wayland) y stable (Wine: la clase de su ventana de X11).
CLASES_DEL_JUEGO = {"osu!", "osu!.exe"}


def log(*texto):
    print("[escritorio]", *texto, flush=True)


def detectar(app, al_cambiar):
    """El escritorio en el que corre el programa (con GTK ya conectado a la pantalla)."""
    if os.environ.get("HYPRLAND_INSTANCE_SIGNATURE"):
        escritorio = Hyprland(al_cambiar)
    elif os.environ.get("SWAYSOCK"):
        escritorio = Sway(al_cambiar)
    elif "KDE" in os.environ.get("XDG_CURRENT_DESKTOP", "").upper().split(":"):
        escritorio = KDE(app, al_cambiar)
    else:
        escritorio = Escritorio()
    log(f"{escritorio.nombre or 'escritorio sin nombre'}: "
        f"{'se puede' if escritorio.capa else 'NO se puede'} dibujar encima del juego; "
        f"{'sabe' if escritorio.foco else 'no sabe'} dónde está osu!")
    return escritorio


class Escritorio:
    """Uno cualquiera: se dibuja encima si tiene layer-shell, pero no se sabe dónde está osu!."""

    foco = False

    def __init__(self):
        # Lo que diga el escritorio ("KDE", "GNOME", "niri"…); "" si no dice nada.
        self.nombre = os.environ.get("XDG_CURRENT_DESKTOP", "").split(":")[-1]
        self.capa = Capa.is_supported()

    def donde_esta_osu(self):
        """(visible, con_foco, monitor, area) o None si no se sabe (ver hyprland.donde_esta_osu)."""
        return None

    def para_la_pagina(self):
        return {"nombre": self.nombre, "capa": self.capa, "foco": self.foco}

    def cerrar(self):
        pass


class Hyprland(Escritorio):
    foco = True

    def __init__(self, al_cambiar):
        super().__init__()
        self.nombre = "Hyprland"
        self.avisos = hyprland.AvisosDeHyprland(al_cambiar)

    def donde_esta_osu(self):
        return hyprland.donde_esta_osu()


class Sway(Escritorio):
    """Sway (y compatibles): el protocolo de i3 por $SWAYSOCK. Mensajes: "i3-ipc" + largo + tipo + JSON."""

    foco = True
    ARBOL = 4
    SUSCRIBIR = 2

    def __init__(self, al_cambiar):
        super().__init__()
        self.nombre = "Sway"
        self.al_cambiar = al_cambiar
        self.ruta = os.environ["SWAYSOCK"]
        self.avisos = None
        self.pendiente = False
        self.suscribirse()

    def pedir(self, conexion, tipo, cuerpo=b""):
        conexion.sendall(b"i3-ipc" + struct.pack("=II", len(cuerpo), tipo) + cuerpo)
        cabecera = self.leer(conexion, 14)
        largo, _tipo = struct.unpack("=II", cabecera[6:])
        return json.loads(self.leer(conexion, largo))

    @staticmethod
    def leer(conexion, cuanto):
        datos = b""
        while len(datos) < cuanto:
            trozo = conexion.recv(cuanto - len(datos))
            if not trozo:
                raise OSError("Sway cerró la conexión")
            datos += trozo
        return datos

    def suscribirse(self):
        try:
            self.avisos = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            self.avisos.connect(self.ruta)
            self.pedir(self.avisos, self.SUSCRIBIR, b'["window", "workspace", "output"]')
            self.avisos.setblocking(False)
        except (OSError, ValueError) as error:
            log(f"no pude escuchar a Sway: {error}")
            self.avisos = None
            return
        GLib.io_add_watch(self.avisos.fileno(), GLib.PRIORITY_DEFAULT,
                          GLib.IOCondition.IN | GLib.IOCondition.HUP | GLib.IOCondition.ERR, self.al_leer)

    def al_leer(self, *_):
        try:
            datos = self.avisos.recv(65536)
        except BlockingIOError:
            return True
        except OSError:
            datos = b""
        if not datos:  # Sway se cerró (o se reinició): reintentar en 2 s
            self.avisos.close()
            self.avisos = None
            GLib.timeout_add_seconds(2, lambda: (self.suscribirse(), False)[1])
            return False
        # (No hace falta entender el aviso: se vuelve a preguntar todo. Juntar los seguidos.)
        if not self.pendiente:
            self.pendiente = True
            GLib.timeout_add(60, self.avisar)
        return True

    def avisar(self):
        self.pendiente = False
        self.al_cambiar()
        return False

    def donde_esta_osu(self):
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conexion:
                conexion.settimeout(1)
                conexion.connect(self.ruta)
                arbol = self.pedir(conexion, self.ARBOL)
        except (OSError, ValueError):
            return None
        return osu_en_el_arbol_de_sway(arbol)

    def cerrar(self):
        if self.avisos:
            self.avisos.close()
            self.avisos = None


def osu_en_el_arbol_de_sway(arbol):
    """Busca la ventana de osu! en el árbol de Sway (GET_TREE). Aparte para poder probarlo."""
    def recorrer(nodo, monitor):
        if nodo.get("type") == "output":
            monitor = nodo
        clase = nodo.get("app_id") or (nodo.get("window_properties") or {}).get("class")
        if clase in CLASES_DEL_JUEGO:
            return nodo, monitor
        for hijo in nodo.get("nodes", []) + nodo.get("floating_nodes", []):
            encontrado = recorrer(hijo, monitor)
            if encontrado:
                return encontrado
        return None

    encontrado = recorrer(arbol, None)
    if not encontrado or not encontrado[1]:
        return None
    juego, monitor = encontrado
    caja, dentro, pantalla = juego["rect"], juego.get("window_rect") or {}, monitor["rect"]
    area = (caja["x"] + dentro.get("x", 0) - pantalla["x"], caja["y"] + dentro.get("y", 0) - pantalla["y"],
            dentro.get("width", caja["width"]), dentro.get("height", caja["height"]))
    return bool(juego.get("visible")), bool(juego.get("focused")), monitor["name"], area


class KDE(Escritorio):
    """KDE Plasma (KWin). KWin no responde preguntas sobre las ventanas, pero le podemos dar un
    script (lo mismo que hacen kdotool y otros): avisa por D-Bus a este programa cada vez que
    cambia el foco, el escritorio o la ventana de osu!. El script solo LEE: no mueve ni toca nada."""

    foco = True
    RUTA = "/local/osu_mod/escritorio"
    INTERFAZ = "local.osu_mod.Escritorio"
    NOMBRE_DEL_SCRIPT = "ghostboard"
    XML = f"""<node><interface name="{INTERFAZ}">
                <method name="Ventana"><arg type="s" name="datos" direction="in"/></method>
              </interface></node>"""

    def __init__(self, app, al_cambiar):
        super().__init__()
        self.nombre = "KDE Plasma"
        self.al_cambiar = al_cambiar
        self.ultimo = None  # lo último que avisó KWin (None: todavía nada, u osu! cerrado)
        self.registro = None
        self.bus = app.get_dbus_connection()
        if not self.bus:
            log("sin D-Bus: no se sabe dónde está osu!")
            self.foco = False
            return
        info = Gio.DBusNodeInfo.new_for_xml(self.XML).interfaces[0]
        self.registro = self.bus.register_object(self.RUTA, info, self.al_recibir, None, None)
        self.archivo = os.path.join(GLib.get_user_runtime_dir(), f"osu_mod-kwin-{os.getpid()}.js")
        with open(self.archivo, "w", encoding="utf-8") as archivo:
            archivo.write(script_de_kwin(app.get_application_id(), self.RUTA, self.INTERFAZ))
        if not self.cargar_script():
            self.foco = False

    def kwin(self, ruta, interfaz, metodo, parametros=None, tipo=None):
        return self.bus.call_sync("org.kde.KWin", ruta, interfaz, metodo, parametros,
                                  GLib.VariantType(tipo) if tipo else None, Gio.DBusCallFlags.NONE, 3000, None)

    def cargar_script(self):
        try:
            # Si quedó uno de antes (el programa se cerró de golpe), quitarlo primero.
            self.kwin("/Scripting", "org.kde.kwin.Scripting", "unloadScript",
                      GLib.Variant("(s)", (self.NOMBRE_DEL_SCRIPT,)), "(b)")
            (numero,) = self.kwin("/Scripting", "org.kde.kwin.Scripting", "loadScript",
                                  GLib.Variant("(ss)", (self.archivo, self.NOMBRE_DEL_SCRIPT)), "(i)").unpack()
            self.kwin(f"/Scripting/Script{numero}", "org.kde.kwin.Script", "run")
            return True
        except GLib.Error as error:
            log(f"no pude darle el script a KWin: {error.message}")
            return False

    def al_recibir(self, _conexion, _remitente, _ruta, _interfaz, _metodo, parametros, invocacion):
        (texto,) = parametros.unpack()
        invocacion.return_value(None)
        try:
            self.ultimo = json.loads(texto) if texto else None
        except ValueError:
            self.ultimo = None
        self.al_cambiar()

    def donde_esta_osu(self):
        d = self.ultimo
        if not d:
            return None
        return d["visible"], d["foco"], d["monitor"], (d["x"], d["y"], d["ancho"], d["alto"])

    def cerrar(self):
        if not self.bus:
            return
        try:
            self.kwin("/Scripting", "org.kde.kwin.Scripting", "unloadScript",
                      GLib.Variant("(s)", (self.NOMBRE_DEL_SCRIPT,)), "(b)")
        except GLib.Error:
            pass
        if self.registro:
            self.bus.unregister_object(self.registro)
            self.registro = None
        try:
            os.remove(self.archivo)
        except OSError:
            pass


def script_de_kwin(servicio, ruta, interfaz):
    """El script para KWin (JavaScript de KWin 6). Solo lee y avisa."""
    return """// GhostBoard: avisa dónde está la ventana de osu! (solo lee; no mueve ni toca ninguna ventana).
const CLASES = %(clases)s;
const esOsu = (v) => CLASES.includes(String(v.resourceClass).toLowerCase()) || CLASES.includes(String(v.resourceName).toLowerCase());
let vigilada = null;

// quitada: la ventana que se está cerrando (KWin avisa antes de sacarla de la lista).
function informar(quitada) {
    const osu = workspace.windowList().find((v) => v !== quitada && esOsu(v)) || null;
    if (osu !== vigilada) {
        vigilada = osu;
        if (osu) {
            osu.frameGeometryChanged.connect(avisar);
            osu.fullScreenChanged.connect(avisar);
            osu.minimizedChanged.connect(avisar);
            osu.outputChanged.connect(avisar);
            osu.desktopsChanged.connect(avisar);
        }
    }
    if (!osu || !osu.output) {
        callDBus(%(servicio)s, %(ruta)s, %(interfaz)s, "Ventana", "");
        return;
    }
    const g = osu.clientGeometry, pantalla = osu.output.geometry;
    const enEsteEscritorio = osu.onAllDesktops || osu.desktops.includes(workspace.currentDesktop);
    callDBus(%(servicio)s, %(ruta)s, %(interfaz)s, "Ventana", JSON.stringify({
        visible: !osu.minimized && enEsteEscritorio,
        foco: workspace.activeWindow === osu,
        monitor: osu.output.name,
        x: g.x - pantalla.x, y: g.y - pantalla.y, ancho: g.width, alto: g.height,
    }));
}
function avisar() {
    informar(null);
}

workspace.windowActivated.connect(avisar);
workspace.windowAdded.connect(avisar);
workspace.windowRemoved.connect(informar);
workspace.currentDesktopChanged.connect(avisar);
avisar();
""" % {"clases": json.dumps(sorted(c.lower() for c in CLASES_DEL_JUEGO)), "servicio": json.dumps(servicio),
       "ruta": json.dumps(ruta), "interfaz": json.dumps(interfaz)}
