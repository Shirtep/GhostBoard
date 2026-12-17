// =====================================================================
//  TEXTOS EN OTROS IDIOMAS
//
//  El programa está escrito en español. La tabla textos.json dice cómo es cada texto en los demás
//  idiomas, una línea por texto:
//
//    "Cuántas tuyas": { "en": "How many of yours", "ja": "自分のプレイ数", "zh": "自己的成绩数量" }
//
//  Para cambiar una traducción, se edita esa línea. Para un texto nuevo: en el código va dentro de
//  T('…') y se agrega su línea a la tabla (la prueba pruebas/textos.test.mjs avisa si falta).
//  Los datos van entre llaves: T('Detectado en {carpeta}', { carpeta }).
//
//  La misma tabla la usan la página de configuración (GET /textos.js), el marcador (GET /textos) y el
//  programa de Windows (ventana-windows/Textos.cs).
// =====================================================================
import { readFileSync } from 'node:fs';
import { ajustesCompletos } from './ajustes.mjs';

/** Los idiomas que hay, con su nombre en ese mismo idioma. */
export const IDIOMAS = { en: 'English', ja: '日本語', zh: '简体中文', es: 'Español' };

/** La tabla, sin los grupos (solo sirven para ordenarla): { texto: { en, ja, zh } }. */
export const TABLA = Object.assign({}, ...Object.values(JSON.parse(readFileSync(new URL('./textos.json', import.meta.url), 'utf8'))));

/**
 * El idioma elegido en la configuración o, con "auto", el de la computadora (si no está entre los
 * que hay, inglés). El programa de Windows lo dice en OSU_MOD_IDIOMA. En Linux, "auto" es español:
 * su ventana de configuración (ventana/osu-mod.py) todavía no está traducida.
 */
export function idiomaActual() {
  const { idiomaPrograma } = ajustesCompletos();
  if (idiomaPrograma in IDIOMAS) return idiomaPrograma;
  const delSistema = process.env.OSU_MOD_IDIOMA ||
    (process.platform === 'win32' ? Intl.DateTimeFormat().resolvedOptions().locale : 'es');
  const corto = delSistema.slice(0, 2).toLowerCase();
  return corto in IDIOMAS ? corto : 'en';
}

/** Lo que necesitan las páginas: el idioma, los que hay y los textos ya en ese idioma. */
export function textosParaLaPagina() {
  const idioma = idiomaActual();
  const textos = {};
  if (idioma !== 'es') for (const [texto, traducido] of Object.entries(TABLA)) textos[texto] = traducido[idioma];
  return { idioma, idiomas: IDIOMAS, textos };
}

/** Un texto en el idioma actual, con sus datos: T('{n} replays', { n: 5 }). */
export function T(texto, datos = {}) {
  const traducido = TABLA[texto]?.[idiomaActual()] ?? texto;
  return traducido.replace(/\{(\w+)\}/g, (todo, clave) => (clave in datos ? datos[clave] : todo));
}
