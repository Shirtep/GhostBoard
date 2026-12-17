#!/usr/bin/env python3
# Las ventanas "hijas" que dibujan el marcador. Cada una corre en su propio proceso:
#     dibujo.py capa|stream [--ejemplo=&fuente=demo…] [--prueba]
# Las abre, les da órdenes y las cierra el programa (osu-mod.py, a través de hijas.py: ahí está
# por qué van aparte y lo que se dicen). Si se cierra el programa, se cierran ellas.
#
# Las dos muestran la misma página que la fuente de navegador de OBS
# (overlays/marcador-fantasma/, servida por el grabador):
#   CapaEncimaDelJuego → capa transparente encima de osu!: deja pasar TODOS los clics,
#                        nunca toma el teclado y solo aparece cuando el programa lo dice.
#   VentanaStream      → ventana normal (se mueve, se agranda) con fondo verde,
#                        transparente o negro, para capturarla en OBS.

# gtk4-layer-shell tiene que cargarse ANTES que GTK (lo pide su documentación).
from ctypes import CDLL

CDLL("libgtk4-layer-shell.so")

import json  # noqa: E402
import os  # noqa: E402
import signal  # noqa: E402
import sys  # noqa: E402

import gi  # noqa: E402

os.environ.setdefault("GSK_RENDERER", "gl")  # (lo pone ya osu-mod.py: ver por qué ahí)
gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
gi.require_version("Gtk4LayerShell", "1.0")
gi.require_version("WebKit", "6.0")
gi.require_version("GioUnix", "2.0")
gi.require_version("GLibUnix", "2.0")
gi.require_foreign("cairo")
import cairo  # noqa: E402
from gi.repository import Gdk, GioUnix, GLib, GLibUnix, Gtk, WebKit  # noqa: E402
from gi.repository import Gtk4LayerShell as Capa  # noqa: E402

import hijas  # noqa: E402

# La sirve el grabador, como en Windows (antes, tosu en :24050, con un enlace en su carpeta "static").
# OSU_MOD_GRABADOR: otro grabador (para pruebas), el mismo que usa osu-mod.py.
DIRECCION = (os.environ.get("OSU_MOD_GRABADOR") or "http://127.0.0.1:24051") + "/marcador-fantasma/"


def log(*texto):
    print(*texto, file=sys.stderr, flush=True)  # el programa lo pasa a su registro


class VentanaDibujo:
    """Lo común: la página del marcador dentro de una ventana."""

    parametros = ""

    def __init__(self, ventana, avisar, ejemplo=""):
        self.ventana = ventana
        self.avisar = avisar  # avisar({"aviso": …}): al programa
        self.ejemplo = ejemplo  # "" o "&fuente=demo[&aspecto=stable|lazer]": la partida de ejemplo
        self.ventana.add_css_class("osu-mod-dibujo")
        self.web = WebKit.WebView()
        self.web.set_background_color(Gdk.RGBA(0, 0, 0, 0))
        self.web.get_settings().set_enable_write_console_messages_to_stdout(True)
        contenido = self.web.get_user_content_manager()
        contenido.register_script_message_handler("osuMod", None)
        contenido.connect("script-message-received::osuMod", self.al_recibir)
        self.web.connect("load-failed", self.al_fallar_la_carga)
        self.ventana.set_child(self.web)
        self.cargar()

    def cargar(self):
        self.web.load_uri(DIRECCION + self.parametros + self.ejemplo)

    def con_ejemplo(self, ejemplo):
        if ejemplo != self.ejemplo:
            self.ejemplo = ejemplo
            self.cargar()

    def recargar(self):
        """Volver a cargar la página (p. ej. al cambiar de idioma)."""
        if not self.cerrada:
            self.cargar()

    def al_fallar_la_carga(self, _web, _evento, direccion, error):
        if self.cerrada:
            return True
        log(f"no se pudo abrir {direccion} ({error.message}); ¿tosu está abierto? Reintento en 5 s")
        GLib.timeout_add_seconds(5, lambda: (self.cerrada or self.cargar(), False)[1])
        return True  # no mostrar la página de error

    def ejecutar(self, codigo):
        self.web.evaluate_javascript(codigo, -1, None, None, None, None, None)

    def recargar_ajustes(self):
        """Que la página lea ya los ajustes nuevos (si no, los lee sola cada 2 s)."""
        self.ejecutar("window.osuModRecargarAjustes && osuModRecargarAjustes()")

    def al_recibir(self, _contenido, valor):
        if self.cerrada:
            return ""
        mensaje = valor.to_string()
        if mensaje.startswith("motivo:"):
            log(mensaje[len("motivo:"):])
            self.avisar({"aviso": "motivo", "texto": mensaje[len("motivo:"):]})
        return mensaje

    cerrada = False

    def cerrar(self):
        """Cerrar DEL TODO. Con solo destroy(), la página seguía corriendo y una ventana cerrada
        se podía volver a mostrar (GTK lo permite: "A window is shown after it has been
        destroyed"): el 2026-12-01 la capa apagada reapareció encima de todo con la vista previa."""
        self.cerrada = True
        try:
            self.web.get_user_content_manager().unregister_script_message_handler("osuMod", None)
            self.web.terminate_web_process()  # la página deja de correr
        except Exception as error:  # noqa: BLE001 (cerrar igual)
            log(f"al cerrar la página: {error}")
        self.ventana.set_visible(False)
        self.ventana.destroy()


class CapaEncimaDelJuego(VentanaDibujo):
    parametros = "?ventana=1"

    def __init__(self, avisar, ejemplo="", prueba=False):
        ventana = Gtk.Window(title="GhostBoard")
        ventana.set_decorated(False)
        Capa.init_for_window(ventana)
        Capa.set_namespace(ventana, "osu-mod-marcador")
        Capa.set_layer(ventana, Capa.Layer.OVERLAY)  # encima incluso de la pantalla completa
        for borde in (Capa.Edge.TOP, Capa.Edge.BOTTOM, Capa.Edge.LEFT, Capa.Edge.RIGHT):
            Capa.set_anchor(ventana, borde, True)  # cubre el monitor entero
        Capa.set_exclusive_zone(ventana, -1)  # no empuja ni la empujan las barras
        Capa.set_keyboard_mode(ventana, Capa.KeyboardMode.NONE)  # nunca toma el teclado
        self.area = None
        super().__init__(ventana, avisar, ejemplo)

        self.web.connect("load-changed", self.al_cargar)

        # Que los clics atraviesen la ventana: su "región de entrada" queda vacía.
        ventana.connect("realize", self.dejar_pasar_clics)
        ventana.connect("map", self.dejar_pasar_clics)
        if prueba:
            movimiento = Gtk.EventControllerMotion()
            movimiento.connect("enter", lambda *_: log("ERROR: el puntero entró en la capa (no deja pasar clics)"))
            ventana.add_controller(movimiento)
        ventana.realize()  # crea la superficie (sin mostrarla) para fijar ya la región de entrada

    def dejar_pasar_clics(self, *_):
        superficie = self.ventana.get_surface()
        if superficie is not None:
            superficie.set_input_region(cairo.Region())  # región vacía = ningún clic es nuestro

    def al_recibir(self, contenido, valor):
        mensaje = super().al_recibir(contenido, valor)
        if mensaje in ("mostrar", "ocultar"):  # la página: empieza o termina la partida
            self.avisar({"aviso": "pagina", "mostrar": mensaje == "mostrar"})

    def mostrar(self, si, nombre_monitor=None):
        """Lo decide el programa (hijas.Capa): la partida, el atajo y dónde está osu!."""
        if self.cerrada or si == self.ventana.get_visible():
            return
        if si:
            Capa.set_monitor(self.ventana, buscar_monitor(nombre_monitor))  # None = el que elija el escritorio
        self.ventana.set_visible(si)
        log("visible" if si else "oculta")

    def poner_area(self, area):
        """Decirle a la página dónde está osu! dentro del monitor (si es una ventana)."""
        if area == self.area:
            return
        self.area = area
        self.pasar_area()

    def pasar_area(self):
        self.ejecutar("window.osuModArea && osuModArea(%g, %g, %g, %g)" % (tuple(self.area) if self.area else (0, 0, 0, 0)))

    def al_cargar(self, _web, evento):
        # Una página recién cargada (otro idioma, el ejemplo) no sabe dónde está osu!: se le repite.
        if evento == WebKit.LoadEvent.FINISHED and self.area:
            self.pasar_area()


class VentanaStream(VentanaDibujo):
    parametros = "?ventana=stream"

    def __init__(self, avisar, ejemplo=""):
        # Como en Windows: OBS la encuentra por el título. 330 × 840: caben las 6 entradas.
        ventana = Gtk.Window(title="GhostBoard (Ventana para stream)")
        ventana.set_default_size(330, 840)
        super().__init__(ventana, avisar, ejemplo)
        ventana.present()


def buscar_monitor(nombre):
    """El monitor de GTK con ese nombre (el del conector, p. ej. "DP-6"), o None."""
    if not nombre:
        return None
    lista = Gdk.Display.get_default().get_monitors()
    for i in range(lista.get_n_items()):
        if lista.get_item(i).get_connector() == nombre:
            return lista.get_item(i)
    return None


def preparar_estilo():
    """Fondo transparente para las ventanas de dibujo (el color lo pone la página)."""
    estilo = Gtk.CssProvider()
    estilo.load_from_string("window.osu-mod-dibujo, window.osu-mod-dibujo > * { background: transparent; }")
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), estilo,
                                              Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)


def main():
    tipo = sys.argv[1] if len(sys.argv) > 1 else ""
    if tipo not in ("capa", "stream"):
        print("uso: dibujo.py capa|stream [--ejemplo=…] [--prueba]", file=sys.stderr)
        return 2
    ejemplo = next((a[len("--ejemplo="):] for a in sys.argv[2:] if a.startswith("--ejemplo=")), "")

    # La salida queda SOLO para los avisos al programa: lo demás que se escriba ahí (WebKit escribe
    # en ella los mensajes de la consola de la página) va a la salida de errores.
    canal = os.fdopen(os.dup(sys.stdout.fileno()), "w", encoding="utf-8")
    os.dup2(sys.stderr.fileno(), sys.stdout.fileno())

    def avisar(aviso):
        try:
            canal.write(json.dumps(aviso) + "\n")
            canal.flush()
        except (OSError, ValueError):
            pass  # el programa ya no está: se cierra al acabarse la entrada

    bucle = GLib.MainLoop()
    preparar_estilo()
    if tipo == "capa":
        ventana = CapaEncimaDelJuego(avisar, ejemplo, prueba="--prueba" in sys.argv)
    else:
        ventana = VentanaStream(avisar, ejemplo)

    def terminar(*_):
        if not ventana.cerrada:
            ventana.cerrar()
        bucle.quit()
        return GLib.SOURCE_REMOVE

    def al_cerrar_la_ventana(*_):
        # La cerraste tú (la de stream; la capa no se puede cerrar con el ratón): se avisa y se
        # termina. El programa apaga su interruptor.
        avisar({"aviso": "cerrada"})
        GLib.idle_add(terminar)
        return True  # la cierra terminar(), del todo

    ventana.ventana.connect("close-request", al_cerrar_la_ventana)
    hijas.leer_lineas(GioUnix.InputStream.new(sys.stdin.fileno(), False),
                      lambda linea: hijas.atender(ventana, linea) or terminar(), terminar)
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, signal.SIGINT, terminar)
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, signal.SIGTERM, terminar)
    bucle.run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
