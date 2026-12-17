// =====================================================================
//  AJUSTES DEL MARCADOR FANTASMA (y la aplicación OAuth de osu!)
//
//  Un archivo JSON de cada computadora: ~/.config/osu_mod/ajustes.json en Linux,
//  %APPDATA%\GhostBoard\ajustes.json en Windows. No va en la carpeta compartida.
//
//  Lo usan el grabador (GET/POST /ajustes), la página de configuración
//  (servicios/configuracion/) y, a través del grabador, el marcador.
//  En Linux también lo escribe la ventana GTK (ventana/ajustes.py), que tiene su propia
//  copia de POR_DEFECTO: si se agrega un ajuste, agregarlo en los dos lados.
// =====================================================================
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const CARPETA_AJUSTES = process.env.APPDATA
  ? join(process.env.APPDATA, 'GhostBoard')
  : join(homedir(), '.config', 'osu_mod');
export const ARCHIVO_AJUSTES = process.env.OSU_MOD_AJUSTES || join(CARPETA_AJUSTES, 'ajustes.json');
// El ID y el secreto de tu aplicación OAuth de osu! (partidas en línea). Archivo aparte, que
// solo tu usuario puede leer. Nunca se devuelven: solo se dice si están.
export const ARCHIVO_CREDENCIALES = process.env.OSU_MOD_CREDENCIALES || join(CARPETA_AJUSTES, 'credenciales.json');

export const POR_DEFECTO = {
  // El idioma de los textos: "auto" (el de la computadora), "en", "ja", "zh" o "es" (ver textos.mjs).
  idiomaPrograma: 'auto',

  // Dónde se ve (cada uno por separado; la fuente de navegador de OBS funciona siempre):
  //   encimaDelJuego → capa invisible encima de osu! (deja pasar los clics): lo ves tú, y sale
  //                    en la grabación si grabas la pantalla entera;
  //   ventanaStream  → ventana normal para capturar en OBS (se mueve, se agranda).
  encimaDelJuego: true,
  soloSobreOsu: true, // encima del juego: ocultarlo si osu! no está a la vista o no tiene el foco
  ventanaStream: false,
  fondoStream: 'verde', // ventana para stream: "verde" (chroma key), "negro" o, en Linux, "transparente"
  // Vista previa: fuera de la partida, un marcador de ejemplo con su marco, para colocarlo en
  // OBS. El programa la apaga al abrirse y al cerrarse (que no quede puesta en el stream).
  vistaPrevia: false,

  // Lo demás lo usa el marcador (mismos nombres que overlays/marcador-fantasma/config.js).
  posicion: 'lazer', // "lazer" (como el juego: el lugar de su marcador) o "manual"
  // El aspecto del marcador con cada juego: "stable" o "lazer". De fábrica, el del juego que abras.
  // (La configuración los muestra como una sola opción: automático, siempre lazer, siempre stable.)
  estiloEnStable: 'stable',
  estiloEnLazer: 'lazer',
  fotosEnStable: false, // con el estilo de stable: la foto de cada jugador (como en su multijugador)
  // "manual": sobre una pantalla de 1920 × 1080 (en otras se adapta solo). Por defecto, donde
  // stable pone su marcador en osu! estándar: (348 − 32.2) × 1080 / 768 = 444.
  x: 10,
  y: 444,
  escala: 1.4,
  // Expandido o contraído, por modo de juego: "expandidas", "lazer" (como tu skin),
  // "jugando" (contraído al jugar) o "contraidas".
  entradasPorModo: { osu: 'lazer', taiko: 'lazer', fruits: 'lazer', mania: 'lazer' },
  // Con "lazer" o "jugando": cuándo se expanden (los tres activados = igual que lazer).
  expandirEnDescansos: true,
  expandirEnPausa: true,
  expandirFueraDeNotas: true,
  // Qué partidas anteriores: "lazer" (según la tabla elegida en lazer), "mias", "otros" o "todas".
  partidasQueMostrar: 'lazer',
  cantidadMias: 20,
  cantidadOtros: 10,
  // Partidas con otros mods: "lazer", "ajustar" o "mismaVelocidad".
  compararMods: 'lazer',
  // Partidas en línea (opcional, con tu aplicación OAuth).
  enLinea: false,
  descargarEnLinea: 5,
  cuandoDescargar: 'alJugar', // "alJugar" o "alElegir"
  etiquetaFantasma: 'fecha', // "fecha" o "nombre"
  mostrarEnResultados: false,
  misNombres: [], // tus nombres anteriores de osu! (las partidas de stable solo guardan el nombre)
  mostrarEnReplays: true,
  ocultarEnMultijugador: true,

  // El aviso de versiones nuevas (ver actualizacion.mjs): si se quiere, la que se eligió saltar y
  // hasta cuándo no recordarlo («Más tarde»; en milisegundos, como Date.now()).
  avisarVersionNueva: true,
  versionSaltada: '',
  recordarVersion: 0,

  // Solo del programa de Windows: la tecla para ocultar y mostrar el marcador encima del juego, como
  // "F9" o "Ctrl+Alt+M" (vacío = ninguna). Ver ventana-windows/Atajo.cs. (En Linux, con --alternar.)
  atajoOcultar: '',
};

function leerJson(ruta) {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    return null;
  }
}

// Escribir aparte y luego reemplazar: así nadie lee un archivo a medias.
function escribirJson(ruta, datos, modo) {
  mkdirSync(dirname(ruta), { recursive: true });
  const temporal = `${ruta}.tmp`;
  writeFileSync(temporal, JSON.stringify(datos, null, 2), modo ? { mode: modo } : undefined);
  renameSync(temporal, ruta);
}

/** Lo guardado tal cual ({} si no hay nada). El marcador completa lo que falta con config.js. */
export function ajustesGuardados() {
  const guardados = leerJson(ARCHIVO_AJUSTES);
  return guardados && typeof guardados === 'object' && !Array.isArray(guardados) ? guardados : {};
}

/** Todos los ajustes: lo guardado y, donde falte algo, el valor por defecto. */
export function ajustesCompletos() {
  const guardados = ajustesGuardados();
  // Ajustes de antes del 2026-12-01: un solo "modo" (encima, stream u obs).
  if ('modo' in guardados && !('encimaDelJuego' in guardados)) {
    guardados.encimaDelJuego = guardados.modo === 'encima';
    guardados.ventanaStream = guardados.modo === 'stream';
  }
  const ajustes = structuredClone(POR_DEFECTO);
  for (const [clave, valor] of Object.entries(guardados)) {
    if (!(clave in POR_DEFECTO) || !delMismoTipo(POR_DEFECTO[clave], valor)) continue;
    ajustes[clave] = esObjeto(POR_DEFECTO[clave]) ? { ...POR_DEFECTO[clave], ...valor } : valor;
  }
  return ajustes;
}

/**
 * Cambia algunos ajustes ({ clave: valor }) y guarda. Lo que no se nombra queda como estaba
 * (también las claves que este archivo no conoce). Las claves desconocidas o con un valor de
 * otro tipo se ignoran. Devuelve todos los ajustes.
 */
export function cambiarAjustes(cambios) {
  const guardados = ajustesGuardados();
  for (const [clave, valor] of Object.entries(cambios || {})) {
    if (!(clave in POR_DEFECTO) || !delMismoTipo(POR_DEFECTO[clave], valor)) continue;
    // Los objetos (entradasPorModo) se guardan enteros: el marcador no completa los que falten.
    guardados[clave] = esObjeto(POR_DEFECTO[clave])
      ? { ...POR_DEFECTO[clave], ...(esObjeto(guardados[clave]) ? guardados[clave] : {}), ...valor }
      : valor;
  }
  escribirJson(ARCHIVO_AJUSTES, guardados);
  return ajustesCompletos();
}

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function delMismoTipo(porDefecto, valor) {
  if (Array.isArray(porDefecto)) return Array.isArray(valor) && valor.every((v) => typeof v === 'string');
  if (esObjeto(porDefecto)) return esObjeto(valor) && Object.values(valor).every((v) => typeof v === 'string');
  if (typeof porDefecto === 'number') return typeof valor === 'number' && Number.isFinite(valor);
  return typeof valor === typeof porDefecto;
}

// ------------------------------ credenciales ------------------------------

export function leerCredenciales() {
  const datos = leerJson(ARCHIVO_CREDENCIALES) || {};
  return { clientId: String(datos.clientId || '').trim(), clientSecret: String(datos.clientSecret || '').trim() };
}

/**
 * { id, secreto }: si están guardados (nunca los valores). comprobada: true si osu! ya aceptó esta
 * clave, false si la rechazó, null si todavía no se sabe.
 */
export function hayCredenciales() {
  const { clientId, clientSecret } = leerCredenciales();
  const { comprobada } = leerJson(ARCHIVO_CREDENCIALES) || {};
  return { id: Boolean(clientId), secreto: Boolean(clientSecret), comprobada: typeof comprobada === 'boolean' ? comprobada : null };
}

/** Anota si osu! aceptó o rechazó la clave guardada (solo escribe si cambia). */
export function anotarComprobacion(comprobada) {
  const datos = leerJson(ARCHIVO_CREDENCIALES);
  if (!datos || datos.comprobada === comprobada) return;
  escribirJson(ARCHIVO_CREDENCIALES, { ...datos, comprobada }, 0o600);
}

/** Guarda el ID y/o el secreto (lo que no venga, queda como estaba). La clave nueva queda sin comprobar. */
export function guardarCredenciales({ clientId, clientSecret } = {}) {
  const antes = leerCredenciales();
  const nuevo = (valor, anterior) => (typeof valor === 'string' && valor.trim() ? valor.trim() : anterior);
  // 600: solo tu usuario puede leerlo (en Windows, %APPDATA% ya es solo tuyo).
  escribirJson(ARCHIVO_CREDENCIALES, {
    clientId: nuevo(clientId, antes.clientId),
    clientSecret: nuevo(clientSecret, antes.clientSecret),
  }, 0o600);
}

export function borrarCredenciales() {
  rmSync(ARCHIVO_CREDENCIALES, { force: true });
}
