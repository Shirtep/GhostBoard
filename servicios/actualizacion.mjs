// =====================================================================
//  VERSIONES NUEVAS Y DONACIONES
//
//  Avisa (en la configuración, nunca encima del juego) si en GitHub hay una versión más nueva. No
//  descarga ni cambia nada solo: el botón abre la página de la descarga en tu navegador.
//  A GitHub solo se le pide la última versión publicada; no se le manda ningún dato tuyo.
//
//  proyecto.json dice dónde está el proyecto:
//    repositorio: "cuenta/nombre" en GitHub
//    donaciones:  el enlace del botón «Donar» (vacío = sin botón)
// =====================================================================
import { readFileSync } from 'node:fs';
import { ajustesCompletos } from './ajustes.mjs';

function leer(archivo) {
  try {
    return readFileSync(archivo, 'utf8');
  } catch {
    return '';
  }
}

// (OSU_MOD_PROYECTO: otro proyecto.json, para las pruebas; puede traer "versiones", a quién preguntar.)
const PROYECTO = JSON.parse(leer(process.env.OSU_MOD_PROYECTO || new URL('./proyecto.json', import.meta.url)));
const PREGUNTAR = PROYECTO.versiones || `https://api.github.com/repos/${PROYECTO.repositorio}/releases/latest`;

// La versión de este programa: la del paquete o, en la de desarrollo, version.txt.
const paquete = leer(new URL('../paquete.json', import.meta.url));
export const VERSION = paquete ? JSON.parse(paquete).version : leer(new URL('../version.txt', import.meta.url)).trim();

const HORA = 3600 * 1000;

// "v1.2.3" o "1.2.3" → [1, 2, 3]; otra cosa → null.
const numeros = (version) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version || '').trim())?.slice(1).map(Number) || null;

/** ¿Es `una` más nueva que `otra`? (Si alguna no es una versión, no.) */
export function esMasNueva(una, otra) {
  const [a, b] = [numeros(una), numeros(otra)];
  if (!a || !b) return false;
  const distinto = [0, 1, 2].find((i) => a[i] !== b[i]);
  return distinto !== undefined && a[distinto] > b[distinto];
}

/** ¿Hay que avisar de `nueva`? Según lo que elegiste en el aviso (más tarde, saltarla o nunca). */
export function hayQueAvisar(ajustes, nueva, actual, ahora) {
  if (!ajustes.avisarVersionNueva || !esMasNueva(nueva, actual)) return false;
  if (ajustes.versionSaltada && !esMasNueva(nueva, ajustes.versionSaltada)) return false;
  return ahora >= ajustes.recordarVersion;
}

// La última publicada, preguntando como mucho cada 12 h (si falla, 1 h después).
let ultima = null;
let volverAPreguntar = 0;
async function ultimaPublicada() {
  if (Date.now() < volverAPreguntar) return ultima;
  volverAPreguntar = Date.now() + HORA;
  try {
    const respuesta = await fetch(PREGUNTAR, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'GhostBoard' },
      signal: AbortSignal.timeout(8000),
    });
    if (respuesta.ok) {
      const etiqueta = (await respuesta.json()).tag_name;
      ultima = numeros(etiqueta)?.join('.') || null;
      volverAPreguntar = Date.now() + 12 * HORA;
    }
  } catch {} // sin internet: en la próxima
  return ultima;
}

/** { actual, nueva, enlace }: la versión de la que hay que avisar ahora (null si no hay que avisar). */
export async function versionNueva() {
  if (!ajustesCompletos().avisarVersionNueva) return { actual: VERSION, nueva: null }; // (ni se pregunta)
  const version = await ultimaPublicada();
  const nueva = hayQueAvisar(ajustesCompletos(), version, VERSION, Date.now()) ? version : null;
  return { actual: VERSION, nueva, enlace: `https://github.com/${PROYECTO.repositorio}/releases/latest` };
}

/** El enlace del botón «Donar», o null. */
export const ENLACE_DONACIONES = /^https:\/\//.test(PROYECTO.donaciones || '') ? PROYECTO.donaciones : null;
