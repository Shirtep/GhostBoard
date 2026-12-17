#!/usr/bin/env python3
# =====================================================================
#  GHOSTBOARD · marcador fantasma (programa para Linux)
#
#  Una ventana "padre", la de configuración: es una ventana normal que muestra la MISMA página
#  de configuración que el programa de Windows (servicios/configuracion/, la sirve el grabador).
#  Al abrirla, abre también lo que haga falta:
#    - tosu (si no estaba abierto) y el grabador de partidas;
#    - las ventanas "hijas" que dibujan el marcador, cada una con su interruptor y en su propio
#      proceso (hijas.py y dibujo.py):
#        · encima del juego: capa invisible que deja pasar los clics y solo aparece sobre
#          osu! durante la partida;
#        · ventana para stream: ventana normal para capturar en OBS.
#      (La fuente de navegador de OBS funciona siempre, sin ventana.)
#  Al CERRAR la ventana de configuración se cierra todo lo que abrió.
#
#  La página y el programa se hablan como en Windows (docs/interfaz.md, "Lo que se dicen la
#  página y el programa"): la página manda {tipo: 'lista' | 'ajustes' | 'demo' | 'reintentarTosu'
#  | 'abrir'} por window.webkit.messageHandlers.configuracion; el programa le manda su estado cada
#  segundo llamando a window.osuModMensaje(…).
#
#  Uso:  ./ventana/osu-mod.py              abrir (o traer al frente si ya está abierto)
#        ./ventana/osu-mod.py --alternar   ocultar/mostrar el marcador al vuelo (para un atajo)
#        ./ventana/osu-mod.py --salir      cerrar todo
#        ./ventana/osu-mod.py --demo       empezar con una partida inventada
#
#  Necesita: gtk4, libadwaita, gtk4-layer-shell, webkitgtk-6.0, python-gobject, python-cairo.
# =====================================================================

# gtk4-layer-shell tiene que cargarse ANTES que GTK (lo pide su documentación). Aquí solo se usa
# para saber si el escritorio la permite (escritorio.py); las capas las dibuja dibujo.py.
from ctypes import CDLL

CDLL("libgtk4-layer-shell.so")

import glob  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import shutil  # noqa: E402
import signal  # noqa: E402
import sys  # noqa: E402
import time  # noqa: E402
import urllib.request  # noqa: E402

import gi  # noqa: E402

# Motor de dibujo de GTK: OpenGL ("gl"; antes de GTK 4.24 se llamaba "ngl"). Medido el
# 2026-11-29 con la demo visible (2560×1440): OpenGL ~5 % de un núcleo; Vulkan (el de por
# defecto) 50–95 %; por software 190 %. (Lo heredan las ventanas que dibujan.)
os.environ.setdefault("GSK_RENDERER", "gl")

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
gi.require_version("Adw", "1")
gi.require_version("Gtk4LayerShell", "1.0")
gi.require_version("WebKit", "6.0")
gi.require_version("GLibUnix", "2.0")
gi.require_foreign("cairo")
from gi.repository import Adw, Gdk, Gio, GLib, GLibUnix, WebKit  # noqa: E402

import ajustes as almacen  # noqa: E402
import escritorio as escritorios  # noqa: E402
import hijas  # noqa: E402

NOMBRE = "GhostBoard"
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRABADOR = os.path.join(RAIZ, "servicios", "grabador.mjs")
DIRECCION_TOSU = "http://127.0.0.1:24050/"
DIRECCION_GRABADOR = os.environ.get("OSU_MOD_GRABADOR") or "http://127.0.0.1:24051"
PAGINA = DIRECCION_GRABADOR + "/configuracion/"
CARPETA_PARTIDAS = os.environ.get("OSU_MOD_DATOS") or os.path.join(RAIZ, "datos", "partidas")
# La carpeta de datos del programa. (En Linux sigue llamándose osu_mod: en Windows pasó a GhostBoard.)
CARPETA_DATOS = os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "osu_mod")
# El registro: lo que antes solo salía en la terminal. Lo abre el botón "Registro" de la página.
REGISTRO = os.path.join(CARPETA_DATOS, "osu-mod.log")


def buscar_tosu():
    """Dónde está tosu, en este orden: OSU_MOD_TOSU_BIN; ~/.local/share/osu_mod/tosu/tosu (puede ser
    un enlace al tuyo, esté donde esté); "tosu" en el PATH. Si no está en ninguno, la de la carpeta
    de datos: el resumen dice que falta y dónde. (En Linux el programa todavía no lo baja solo.)"""
    if os.environ.get("OSU_MOD_TOSU_BIN"):
        return os.environ["OSU_MOD_TOSU_BIN"]
    propio = os.path.join(CARPETA_DATOS, "tosu", "tosu")
    if os.path.exists(propio):
        return propio
    return shutil.which("tosu") or propio

_registro = None


def log(*texto):
    global _registro
    linea = " ".join(str(t) for t in texto)
    print("[osu_mod]", linea, flush=True)
    try:
        if _registro is None:
            os.makedirs(os.path.dirname(REGISTRO), exist_ok=True)
            _registro = open(REGISTRO, "w", encoding="utf-8")  # uno nuevo en cada arranque
        _registro.write(time.strftime("%H:%M:%S ") + linea + "\n")
        _registro.flush()
    except OSError:
        pass  # sin registro: no es grave


def pedir(direccion, espera=0.4, cuerpo=None):
    """GET (o POST con un JSON) a un servicio local: el texto de la respuesta, o None si no responde."""
    try:
        pedido = urllib.request.Request(direccion)
        if cuerpo is not None:
            pedido.data = json.dumps(cuerpo).encode("utf-8")
            pedido.add_header("Content-Type", "application/json")
        with urllib.request.urlopen(pedido, timeout=espera) as respuesta:
            return respuesta.read().decode("utf-8", "replace")
    except Exception:
        return None


def abrir_afuera(direccion):
    """Abrir un enlace o un archivo con el programa de siempre (el navegador, el editor…)."""
    try:
        Gio.AppInfo.launch_default_for_uri(direccion, None)
    except GLib.Error as error:
        log(f"no se pudo abrir {direccion}: {error.message}")


class Servicio:
    """Un programa que abrimos nosotros (tosu, el grabador) y que se cierra al salir."""

    def __init__(self, orden, carpeta, al_escribir=None):
        banderas = Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE if al_escribir \
            else Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE
        lanzador = Gio.SubprocessLauncher.new(banderas)
        lanzador.set_cwd(carpeta)
        self.proceso = lanzador.spawnv(orden)
        if al_escribir:
            self.al_escribir = al_escribir
            self.flujo = Gio.DataInputStream.new(self.proceso.get_stdout_pipe())
            self.leer()

    def leer(self):
        self.flujo.read_line_async(GLib.PRIORITY_DEFAULT, None, self.al_leer)

    def al_leer(self, flujo, resultado):
        try:
            linea, _ = flujo.read_line_finish_utf8(resultado)
        except GLib.Error:
            return
        if linea is None:
            return  # el programa terminó
        self.al_escribir(linea)
        self.leer()

    def sigue_abierto(self):
        return self.proceso.get_identifier() is not None

    def cerrar(self):
        self.proceso.send_signal(signal.SIGTERM)


def aviso_de_compilacion():
    """Si el código del importador es más nuevo que lo compilado (pasó el 2026-12-16: el de Linux
    era del 30 de noviembre). Solo lo ve quien programa: queda en español, como en Windows."""
    compilado = os.path.join(RAIZ, "herramientas", "importador", "bin", "Release", "net10.0", "Importador.dll")
    fuentes = glob.glob(os.path.join(RAIZ, "herramientas", "importador", "*.cs")) + \
        [os.path.join(RAIZ, "herramientas", "importador", "Importador.csproj")]
    if not os.path.exists(compilado):
        return "Falta compilar el importador: cd herramientas/importador && dotnet build -c Release"
    if max(os.path.getmtime(f) for f in fuentes) > os.path.getmtime(compilado):
        return "El importador tiene cambios sin compilar: cd herramientas/importador && dotnet build -c Release"
    return None


class Configuracion:
    """La ventana padre: muestra la página de configuración y es dueña de las ventanas que dibujan."""

    def __init__(self, app, demo=False, prueba=False):
        self.app = app
        self.ajustes = almacen.cargar()
        self.fecha_ajustes = self.fecha_del_archivo()
        self.demo = demo
        self.demo_como = ""  # el ejemplo, con el aspecto de "stable" o "lazer"; "" = el que verías al jugar
        self.prueba = prueba
        self.capa = None  # la ventana hija encima del juego (si está activada): una hijas.Capa
        self.stream = None  # la ventana hija para stream (si está activada): una hijas.Stream
        self.caidas = {"capa": 0, "stream": 0}  # cuántas veces se cerró sola cada una
        self.servicios = []
        self.tosu = None  # el tosu que abrimos nosotros
        self.ruta_tosu = buscar_tosu()
        self.estado_tosu, self.detalle_tosu = "", ""
        self.reaperturas, self.ultima_reapertura = 0, 0.0
        self.pagina_lista = False
        self.vueltas = 0
        self.aviso = aviso_de_compilacion()

        # La vista previa nunca queda puesta de una vez anterior (saldría en el stream).
        if self.ajustes["vistaPrevia"]:
            self.cambiar_ajustes({"vistaPrevia": False}, aplicar=False)

        self.abrir_servicios()
        # Qué deja hacer el escritorio (Hyprland, KDE, Sway, GNOME…): ver escritorio.py.
        self.escritorio = escritorios.detectar(app, self.al_cambiar_algo_en_el_escritorio)
        self.ventana = Adw.ApplicationWindow(application=app, title=NOMBRE)
        self.ventana.set_default_size(680, 860)  # como la de Windows
        self.ventana.connect("close-request", self.al_cerrar)
        self.web = self.crear_pagina()
        vista = Adw.ToolbarView()
        vista.add_top_bar(Adw.HeaderBar())
        vista.set_content(self.web)
        self.ventana.set_content(vista)
        self.ventana.present()
        self.mostrar_espera("Abriendo…")

        self.aplicar_ventanas()
        GLib.timeout_add(1000, self.al_tic)

    # ------------------------------ servicios ------------------------------

    def abrir_servicios(self):
        self.abrir_tosu()
        if pedir(DIRECCION_GRABADOR + "/estado") is None:
            log("abriendo el grabador")
            self.servicios.append(Servicio(["node", GRABADOR], RAIZ, self.al_escribir_grabador))
        else:
            log("el grabador ya estaba abierto aparte")

    def abrir_tosu(self):
        """Abre tosu si no responde su puerto. Su proceso se llama "MainThread", no "tosu"."""
        if pedir(DIRECCION_TOSU) is not None:
            if not self.tosu:
                self.estado_tosu, self.detalle_tosu = "aparte", ""
            return
        self.ruta_tosu = buscar_tosu()
        if not os.path.exists(self.ruta_tosu):
            self.estado_tosu, self.detalle_tosu = "fallo", f"no está en {self.ruta_tosu}"
            log(f"no encontré tosu en {self.ruta_tosu}")
            return
        log(f"abriendo tosu ({self.ruta_tosu})")
        # (Su carpeta de trabajo, la del archivo de verdad: el de la carpeta de datos puede ser un enlace.)
        self.tosu = Servicio([self.ruta_tosu], os.path.dirname(os.path.realpath(self.ruta_tosu)))
        self.estado_tosu, self.detalle_tosu = "abierto", ""

    def cerrar_tosu(self):
        if self.tosu:
            self.tosu.cerrar()
            self.tosu = None

    def revisar_tosu(self):
        """Cada 3 s: si el tosu que abrimos se cerró, y si se atascó con lazer."""
        if self.tosu and not self.tosu.sigue_abierto():
            self.tosu = None
            self.estado_tosu, self.detalle_tosu = "fallo", "se cerró"
            log("tosu se cerró")
        if self.estado_tosu == "aparte" and pedir(DIRECCION_TOSU) is None:
            self.abrir_tosu()  # el que estaba abierto aparte se cerró: abrir el nuestro
        self.reabrir_tosu_si_se_atasco()

    def reabrir_tosu_si_se_atasco(self):
        """tosu 4.27 anota la carpeta de canciones de lazer una sola vez: si lazer todavía cargaba,
        queda vacía y nunca lee la partida (GET /estado → tosuAtascado). Se vuelve a abrir el tosu
        que abrimos, cada 30 s como mucho y hasta 3 veces seguidas (como en Windows:
        Servicios.ReabrirTosuSiSeAtascoAsync)."""
        if self.estado_tosu != "abierto" or time.monotonic() - self.ultima_reapertura < 30:
            return
        texto = pedir(DIRECCION_GRABADOR + "/estado")
        if texto is None:
            return
        if not json.loads(texto).get("tosuAtascado"):
            self.reaperturas = 0
            return
        if self.reaperturas >= 3:
            self.estado_tosu, self.detalle_tosu = "fallo", "no consigue leer osu!lazer, ni volviéndolo a abrir"
            return
        self.reaperturas += 1
        self.ultima_reapertura = time.monotonic()
        log("tosu no terminó de leer lazer (carpeta de canciones vacía): se vuelve a abrir")
        self.cerrar_tosu()
        self.abrir_tosu()

    def al_escribir_grabador(self, linea):
        log("[grabador]", linea.strip())

    def al_cerrar(self, *_):
        self.app.quit()  # cierra también las ventanas hijas
        return False

    def cerrar_todo(self):
        self.cambiar_ajustes({"vistaPrevia": False}, aplicar=False)  # que no quede puesta en el stream
        for ventana in self.ventanas_hijas():
            ventana.cerrar()
        self.escritorio.cerrar()
        self.cerrar_tosu()
        for servicio in self.servicios:
            servicio.cerrar()

    # ------------------------------ la página ------------------------------

    def crear_pagina(self):
        web = WebKit.WebView()
        web.set_background_color(Gdk.RGBA(0.09, 0.098, 0.114, 1))  # el fondo de la página: sin destello blanco
        contenido = web.get_user_content_manager()
        contenido.register_script_message_handler("configuracion", None)
        contenido.connect("script-message-received::configuracion", self.al_recibir_mensaje)
        web.connect("decide-policy", self.al_decidir)
        web.connect("load-failed", self.al_fallar_la_carga)
        return web

    def mostrar_espera(self, texto):
        """Mientras el grabador no responde: un aviso en vez de la página."""
        self.pagina_lista = False
        html = (f'<!doctype html><meta charset="utf-8"><body style="margin:0;padding:32px;background:#17191d;'
                f'color:#9a9fa8;font:15px/1.5 system-ui,sans-serif"><h2 style="color:#e8e9eb;font-weight:600;'
                f'margin:0 0 12px">{NOMBRE}</h2><p>{texto}</p></body>')
        self.web.load_html(html, "about:blank")

    def abrir_configuracion(self):
        self.pagina_lista = False
        self.web.load_uri(PAGINA)

    def al_fallar_la_carga(self, _web, _evento, direccion, error):
        if direccion.startswith(DIRECCION_GRABADOR):
            self.mostrar_espera(f"No se pudo abrir la configuración ({error.message}). Se sigue intentando cada 3 s.<br>"
                                f"Registro: {REGISTRO}")
        return True  # no mostrar la página de error de WebKit

    def al_decidir(self, _web, decision, tipo):
        """Los enlaces (osu.ppy.sh, tosu, OBS…) se abren en tu navegador, no aquí."""
        if tipo not in (WebKit.PolicyDecisionType.NAVIGATION_ACTION, WebKit.PolicyDecisionType.NEW_WINDOW_ACTION):
            return False
        direccion = decision.get_navigation_action().get_request().get_uri()
        propia = direccion.startswith(DIRECCION_GRABADOR) or direccion.startswith(("about:", "data:"))
        if tipo == WebKit.PolicyDecisionType.NEW_WINDOW_ACTION or not propia:
            decision.ignore()
            abrir_afuera(direccion)
            return True
        return False

    def al_recibir_mensaje(self, _contenido, valor):
        try:
            datos = json.loads(valor.to_string())
        except (ValueError, TypeError):
            return
        tipo = datos.get("tipo") if isinstance(datos, dict) else None
        if tipo == "lista":  # la página terminó de cargar
            self.pagina_lista = True
            self.enviar_estado()
        elif tipo == "ajustes":  # la página acaba de guardar algo
            self.aplicar_ajustes()
        elif tipo == "demo":
            self.poner_demo(datos.get("activo") is True, datos.get("como"))
        elif tipo == "reintentarTosu":
            self.reaperturas = 0
            self.abrir_tosu()
        elif tipo == "abrir":
            que = datos.get("que")
            if que == "registro":
                abrir_afuera(GLib.filename_to_uri(REGISTRO))
            elif que == "partidas":
                os.makedirs(CARPETA_PARTIDAS, exist_ok=True)
                abrir_afuera(GLib.filename_to_uri(CARPETA_PARTIDAS))

    def enviar_estado(self):
        """El estado del programa, para la página (el resumen de arriba, Avanzado → Estado…)."""
        if not self.pagina_lista:
            return
        partes = []
        if self.capa:
            partes.append("Encima del juego: " + self.capa.estado())
        elif self.ajustes["encimaDelJuego"] and not self.escritorio.capa:
            partes.append(f"Encima del juego: no se puede en {self.escritorio.nombre or 'este escritorio'} "
                          "(no tiene el protocolo wlr-layer-shell)")
        elif self.ajustes["encimaDelJuego"]:
            partes.append(f"Encima del juego: {self.SE_CAYO} (ver el registro)")
        if self.stream:
            partes.append("Ventana para stream: " + self.stream.estado())
        elif self.ajustes["ventanaStream"]:
            partes.append(f"Ventana para stream: {self.SE_CAYO} (ver el registro)")
        if not partes:
            partes.append("sin ventanas: solo la fuente de navegador (OBS)")
        estado = {
            "tipo": "estado",
            "marcador": "\n".join(partes),
            "escritorio": self.escritorio.para_la_pagina(),  # qué se puede hacer en este escritorio
            "tosu": {
                "estado": self.estado_tosu,
                "detalle": self.detalle_tosu,
                "version": None,
                "carpeta": os.path.dirname(os.path.realpath(self.ruta_tosu)) if self.estado_tosu == "abierto" else None,
            },
            "ocultoConAtajo": bool(self.capa and not self.capa.activada),
            "demo": self.demo,
            "demoComo": self.demo_como,
            "aviso": self.aviso,
            "preparando": None,
            "fallo": None,
            "version": None,  # la versión de desarrollo no la muestra (como en Windows)
        }
        self.web.evaluate_javascript(f"window.osuModMensaje && window.osuModMensaje({json.dumps(estado)})",
                                     -1, None, None, None, None, None)

    # ------------------------------ cada segundo ------------------------------

    def al_tic(self):
        self.vueltas += 1
        if self.fecha_del_archivo() != self.fecha_ajustes:
            self.aplicar_ajustes()  # los cambió la página (o el grabador)
        self.enviar_estado()
        if self.vueltas % 3 == 0:
            self.revisar_tosu()
        if not self.pagina_lista and not (self.web.get_uri() or "").startswith(PAGINA) \
                and pedir(DIRECCION_GRABADOR + "/estado") is not None:
            self.abrir_configuracion()  # el grabador ya responde
        return True

    # ------------------------------ ajustes ------------------------------

    @staticmethod
    def fecha_del_archivo():
        try:
            return os.path.getmtime(almacen.ARCHIVO)
        except OSError:
            return 0

    def cambiar_ajustes(self, cambios, aplicar=True):
        """Como en Windows: a través del grabador (POST /ajustes), para no pisar lo que escriba la
        página. Si el grabador todavía no responde, directo en el archivo."""
        if pedir(DIRECCION_GRABADOR + "/ajustes", espera=2, cuerpo=cambios) is None:
            self.ajustes.update(cambios)
            almacen.guardar(self.ajustes)
        if aplicar:
            self.aplicar_ajustes()

    def aplicar_ajustes(self):
        anteriores = self.ajustes
        self.ajustes = almacen.cargar()
        self.fecha_ajustes = self.fecha_del_archivo()
        if self.ajustes.get("idiomaPrograma") != anteriores.get("idiomaPrograma"):
            for ventana in self.ventanas_hijas():
                ventana.recargar()  # el marcador, en el idioma nuevo
        self.aplicar_ventanas()
        if self.capa and self.capa.solo_sobre_osu != self.ajustes["soloSobreOsu"]:
            self.capa.solo_sobre_osu = self.ajustes["soloSobreOsu"]
            self.capa.actualizar()
        for ventana in self.ventanas_hijas():
            ventana.recargar_ajustes()

    # ------------------------------ las ventanas que dibujan ------------------------------

    def ventanas_hijas(self):
        return [v for v in (self.capa, self.stream) if v]

    def ejemplo(self):
        """Lo que se agrega a la dirección del marcador para ver el ejemplo ("" = sin ejemplo)."""
        if not self.demo:
            return ""
        return "&fuente=demo" + (f"&aspecto={self.demo_como}" if self.demo_como else "")

    # Si una ventana que dibuja se cierra sola (se cayó), se vuelve a abrir; hasta 3 veces.
    REABRIR = 3
    SE_CAYO = "se cerró sola varias veces y no se vuelve a abrir"

    def aplicar_ventanas(self):
        """Abrir o cerrar la capa encima del juego y la ventana para stream, cada una según su interruptor.
        (La capa, solo si el escritorio la permite: en GNOME no. La página lo explica.)"""
        if self.ajustes["encimaDelJuego"] and not self.capa and self.escritorio.capa \
                and self.caidas["capa"] <= self.REABRIR:
            self.capa = hijas.Capa(self.escritorio, self.ejemplo(), self.ajustes["soloSobreOsu"],
                                   self.al_terminar_hija, self.prueba, log)
            log("dibujando encima del juego")
        elif not self.ajustes["encimaDelJuego"] and self.capa:
            self.capa.cerrar()
            self.capa = None
            log("ya no se dibuja encima del juego")

        if self.stream and not self.ajustes["ventanaStream"]:
            ventana, self.stream = self.stream, None
            ventana.cerrar()
        if self.ajustes["ventanaStream"] and not self.stream and self.caidas["stream"] <= self.REABRIR:
            self.stream = hijas.Stream(self.ejemplo(), self.al_terminar_hija, log=log)
            log("ventana para stream abierta")

        # Apagar y volver a encender el interruptor la deja intentar otra vez.
        for tipo, clave in (("capa", "encimaDelJuego"), ("stream", "ventanaStream")):
            if not self.ajustes[clave]:
                self.caidas[tipo] = 0

    def al_terminar_hija(self, hija):
        """Una ventana que dibuja terminó sin que se lo pidiéramos."""
        if hija is self.stream and hija.cerrada_por_ti:
            # La cerraste tú (no la configuración): se apaga su interruptor.
            self.stream = None
            self.cambiar_ajustes({"ventanaStream": False})
            return
        if hija is self.capa:
            self.capa = None
        elif hija is self.stream:
            self.stream = None
        else:
            return
        self.caidas[hija.tipo] += 1
        log(f"la ventana que dibuja ({hija.tipo}) se cerró sola"
            + ("; se vuelve a abrir" if self.caidas[hija.tipo] <= self.REABRIR else "; " + self.SE_CAYO))
        self.aplicar_ventanas()

    def poner_demo(self, activo, como=None):
        self.demo = activo
        self.demo_como = como if activo and como in ("stable", "lazer") else ""
        for ventana in self.ventanas_hijas():
            ventana.con_ejemplo(self.ejemplo())
        self.enviar_estado()

    def alternar(self):
        if self.capa:
            self.capa.alternar()
            return "activado" if self.capa.activada else "desactivado"
        if not self.escritorio.capa:
            return f"no hay marcador encima del juego (no se puede en {self.escritorio.nombre or 'este escritorio'})"
        if self.ajustes["encimaDelJuego"]:
            return f"no hay marcador encima del juego ({self.SE_CAYO})"
        return "no hay marcador encima del juego («Encima del juego» está apagado)"

    def al_cambiar_algo_en_el_escritorio(self):
        if self.capa:
            self.capa.actualizar()


def main():
    # Con un id de aplicación, abrirla dos veces no crea dos copias: la segunda le pasa
    # sus opciones a la primera (por ejemplo --alternar) y se cierra.
    app = Adw.Application(application_id=os.environ.get("OSU_MOD_ID_APLICACION") or "local.osu_mod.marcador",
                          flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
    app.configuracion = None

    def al_ejecutar(app, linea):
        opciones = linea.get_arguments()[1:]
        configuracion = app.configuracion
        if configuracion is None:
            if "--alternar" in opciones or "--salir" in opciones:
                linea.print_literal("[osu_mod] no está abierto\n")
                return 1
            app.configuracion = Configuracion(app, demo="--demo" in opciones, prueba="--prueba" in opciones)
        elif "--salir" in opciones:
            linea.print_literal("[osu_mod] cerrado\n")
            app.quit()
        elif "--alternar" in opciones:
            linea.print_literal(f"[osu_mod] marcador {configuracion.alternar()}\n")
        else:
            configuracion.ventana.present()  # ya estaba abierto: traerlo al frente
        return 0

    def al_terminar(app):
        if app.configuracion:
            app.configuracion.cerrar_todo()

    app.connect("command-line", al_ejecutar)
    app.connect("shutdown", al_terminar)
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, signal.SIGINT, lambda: (app.quit(), GLib.SOURCE_REMOVE)[1])
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, signal.SIGTERM, lambda: (app.quit(), GLib.SOURCE_REMOVE)[1])
    return app.run(sys.argv)


if __name__ == "__main__":
    sys.exit(main())
