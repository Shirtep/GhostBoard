// La página de GhostBoard (pagina/, en GitHub Pages): los textos de los cuatro idiomas y que la página
// armada (herramientas/pagina.mjs) tenga todo lo que usa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { RAIZ, carpetaTemporal } from './ayuda.mjs';
import { armarPagina } from '../herramientas/pagina.mjs';

const html = readFileSync(join(RAIZ, 'pagina', 'index.html'), 'utf8');
const contexto = { window: {} };
vm.runInNewContext(readFileSync(join(RAIZ, 'pagina', 'textos.js'), 'utf8'), contexto);
const TEXTOS = contexto.window.TEXTOS_PAGINA;

test('página web: los cuatro idiomas tienen los mismos textos', () => {
  const claves = Object.keys(TEXTOS.en).sort();
  assert.deepEqual(Object.keys(TEXTOS).sort(), ['en', 'es', 'ja', 'zh']);
  for (const idioma of ['es', 'ja', 'zh']) {
    assert.deepEqual(Object.keys(TEXTOS[idioma]).sort(), claves, `faltan o sobran textos en ${idioma}`);
    for (const clave of claves) assert.ok(TEXTOS[idioma][clave].trim(), `${idioma}.${clave} está vacío`);
    assert.match(TEXTOS[idioma].descargarVersion, /\{version\}/, `${idioma}.descargarVersion sin {version}`);
  }
});

test('página web: cada texto del HTML existe, y el inglés escrito es el mismo que el de textos.js', () => {
  const usadas = [...html.matchAll(/<(\w+)[^>]*\sdata-t="([^"]+)"[^>]*>([^<]*)</g)];
  assert.ok(usadas.length > 30);
  const espacios = (t) => t.replace(/\s+/g, ' ').trim();
  for (const [, , clave, texto] of usadas) {
    assert.ok(clave in TEXTOS.en, `data-t="${clave}" no está en textos.js`);
    assert.equal(espacios(texto), espacios(TEXTOS.en[clave]), `el inglés de "${clave}" no coincide`);
  }
});

test('página web: la página armada tiene todo lo que usa', () => {
  const { carpeta, borrar } = carpetaTemporal();
  try {
    armarPagina(carpeta);
    const locales = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
    const css = readFileSync(join(RAIZ, 'pagina', 'estilo.css'), 'utf8');
    locales.push(...[...css.matchAll(/url\(([^)'"]+)\)/g)].map((m) => m[1]));
    assert.ok(locales.includes('icono.svg') && locales.includes('marcador-osu.jpg') && locales.includes('Figtree.ttf'));
    for (const archivo of locales) assert.ok(existsSync(join(carpeta, archivo)), `falta ${archivo} en la página armada`);
  } finally {
    borrar();
  }
});
