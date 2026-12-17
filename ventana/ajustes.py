# Ajustes del marcador fantasma: se guardan en un archivo JSON de cada computadora
# (~/.config/osu_mod/ajustes.json en Linux, %APPDATA%\GhostBoard\ajustes.json en Windows).
# Los lee la ventana de configuración y, a través del grabador (GET /ajustes), también
# el marcador: así la fuente de navegador de OBS usa los mismos ajustes.
import json
import os

CARPETA = os.path.join(os.environ["APPDATA"], "GhostBoard") if os.environ.get("APPDATA") \
    else os.path.join(os.path.expanduser("~"), ".config", "osu_mod")
ARCHIVO = os.environ.get("OSU_MOD_AJUSTES") or os.path.join(CARPETA, "ajustes.json")

POR_DEFECTO = {
    # El idioma de los textos: "auto", "en", "ja", "zh" o "es" (ver servicios/textos.mjs). Esta ventana
    # todavía está solo en español; en Linux, "auto" es español.
    "idiomaPrograma": "auto",

    # Dónde se ve (cada uno por separado; la fuente de navegador de OBS funciona siempre):
    #   encimaDelJuego → capa invisible encima de osu! (deja pasar los clics): lo ves tú, y sale
    #                    en la grabación si grabas la pantalla entera;
    #   ventanaStream  → ventana normal para capturar en OBS (se mueve, se agranda).
    # (Antes era una sola opción, "modo": "encima", "stream" u "obs"; ver cargar().)
    "encimaDelJuego": True,
    "soloSobreOsu": True,  # encima del juego: ocultarlo si osu! no está a la vista o no tiene el foco
    "ventanaStream": False,
    "fondoStream": "verde",  # ventana para stream: "verde" (chroma key), "transparente" o "negro" (en Windows, sin "transparente")
    # Vista previa: fuera de la partida, un marcador de ejemplo con su marco, para colocarlo en
    # OBS. La configuración la apaga al abrirse y al cerrarse (que no quede puesta en el stream).
    "vistaPrevia": False,

    # Lo demás lo usa el marcador (mismos nombres que overlays/marcador-fantasma/config.js).
    "posicion": "lazer",  # "lazer" (como tu skin) o "manual"
    "estiloEnStable": "stable",  # con osu! stable: "stable" (como su marcador) o "lazer" (ver servicios/ajustes.mjs)
    "estiloEnLazer": "lazer",  # con lazer: lo mismo
    "fotosEnStable": False,  # con el estilo de stable: la foto de cada jugador (ver servicios/ajustes.mjs)
    # "manual": sobre 1920 × 1080 (en otras pantallas se adapta). Por defecto, donde stable pone
    # su marcador en osu! estándar (ver servicios/ajustes.mjs).
    "x": 10,
    "y": 444,
    "escala": 1.4,
    # Expandido o contraído, por modo de juego: "expandidas", "lazer" (como tu skin),
    # "jugando" (contraído al jugar) o "contraidas".
    "entradasPorModo": {"osu": "lazer", "taiko": "lazer", "fruits": "lazer", "mania": "lazer"},
    # Con "lazer" o "jugando": cuándo se expanden (los tres activados = igual que lazer).
    "expandirEnDescansos": True,
    "expandirEnPausa": True,
    "expandirFueraDeNotas": True,  # antes de la primera nota y después de la última
    # Qué partidas anteriores: "lazer" (según la tabla elegida en lazer: Local → las tuyas;
    # Global… → las de otros jugadores), "mias", "otros" o "todas". Cada grupo, hasta 50.
    "partidasQueMostrar": "lazer",
    "cantidadMias": 20,
    "cantidadOtros": 10,
    # Partidas con otros mods: "lazer" (el puntaje tal cual), "ajustar" (÷ su multiplicador ×
    # el tuyo) o "mismaVelocidad" (solo las jugadas a tu velocidad).
    "compararMods": "lazer",
    # Partidas en línea (opcional, con tu aplicación OAuth: ver ventana/LEEME.md).
    "enLinea": False,
    "descargarEnLinea": 5,  # cuántas del top descargar por mapa (hasta 50)
    # Cuándo: "alJugar" (al empezar la partida: solo los mapas que juegas) o "alElegir"
    # (tras 2.5 s en un mapa de la lista: listas antes, pero gasta más peticiones).
    "cuandoDescargar": "alJugar",
    "etiquetaFantasma": "fecha",  # "fecha" o "nombre"
    "mostrarEnResultados": False,  # lazer tampoco lo muestra ahí
    "misNombres": [],  # tus nombres anteriores de osu! (las partidas de stable solo guardan el nombre)
    "mostrarEnReplays": True,  # replays de otros jugadores (la entrada naranja lleva su nombre)
    "ocultarEnMultijugador": True,  # lazer ya muestra a los demás jugadores
    # El aviso de versiones nuevas (ver servicios/actualizacion.mjs). Esta ventana todavía no lo muestra.
    "avisarVersionNueva": True,
    "versionSaltada": "",
    "recordarVersion": 0,
}


# El ID y el secreto de tu aplicación OAuth de osu! (para las partidas en línea). Van en un
# archivo aparte, que solo tu usuario puede leer, y nunca en la carpeta del proyecto.
ARCHIVO_CREDENCIALES = os.environ.get("OSU_MOD_CREDENCIALES") or os.path.join(CARPETA, "credenciales.json")


def _leer_credenciales():
    try:
        with open(ARCHIVO_CREDENCIALES, encoding="utf-8") as archivo:
            datos = json.load(archivo)
        return str(datos.get("clientId", "")), str(datos.get("clientSecret", ""))
    except (OSError, ValueError):
        return "", ""


def hay_credenciales():
    """(¿hay ID?, ¿hay secreto?). La ventana nunca muestra los valores, solo si están."""
    id_cliente, secreto = _leer_credenciales()
    return bool(id_cliente), bool(secreto)


def guardar_credenciales(id_cliente=None, secreto=None):
    """Guarda el ID y/o el secreto (lo que no se pase, queda como estaba)."""
    id_antes, secreto_antes = _leer_credenciales()
    datos = {"clientId": (id_cliente if id_cliente is not None else id_antes).strip(),
             "clientSecret": (secreto if secreto is not None else secreto_antes).strip()}
    os.makedirs(os.path.dirname(ARCHIVO_CREDENCIALES), exist_ok=True)
    temporal = ARCHIVO_CREDENCIALES + ".tmp"
    # Creado ya con permisos 600 (solo tu usuario), antes de escribir el secreto.
    descriptor = os.open(temporal, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as archivo:
        json.dump(datos, archivo)
    os.replace(temporal, ARCHIVO_CREDENCIALES)


def borrar_credenciales():
    try:
        os.remove(ARCHIVO_CREDENCIALES)
    except FileNotFoundError:
        pass


def cargar():
    ajustes = {k: (dict(v) if isinstance(v, dict) else v) for k, v in POR_DEFECTO.items()}
    try:
        with open(ARCHIVO, encoding="utf-8") as archivo:
            guardados = json.load(archivo)
        # Ajustes de antes del 2026-12-01: un solo "modo" (encima, stream u obs).
        if "modo" in guardados and "encimaDelJuego" not in guardados:
            guardados["encimaDelJuego"] = guardados["modo"] == "encima"
            guardados["ventanaStream"] = guardados["modo"] == "stream"
        for clave, valor in guardados.items():
            if clave not in POR_DEFECTO:
                continue
            if isinstance(POR_DEFECTO[clave], dict) and isinstance(valor, dict):
                ajustes[clave] = {**POR_DEFECTO[clave], **valor}  # los modos que falten, por defecto
            else:
                ajustes[clave] = valor
    except (OSError, ValueError):
        pass  # primera vez (o archivo dañado): valores por defecto
    return ajustes


def guardar(ajustes):
    os.makedirs(os.path.dirname(ARCHIVO), exist_ok=True)
    temporal = ARCHIVO + ".tmp"
    with open(temporal, "w", encoding="utf-8") as archivo:
        json.dump(ajustes, archivo, indent=2, ensure_ascii=False)
    os.replace(temporal, ARCHIVO)  # así nadie lee un archivo a medias
