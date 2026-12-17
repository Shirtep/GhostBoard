// Las traducciones (servicios/textos.json): que no falte ningún texto ni ningún idioma. Si se agrega
// un texto al código (dentro de T('…'), o con data-t en el HTML), tiene que tener su línea en la tabla.
// Para ver los que faltan: node pruebas/textos.test.mjs --faltan
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from './ayuda.mjs';

const grupos = JSON.parse(readFileSync(join(RAIZ, 'servicios', 'textos.json'), 'utf8'));
const entradas = Object.values(grupos).flatMap((g) => Object.entries(g));
const tabla = Object.fromEntries(entradas);

// Los textos del código: T('…'), T("…") (también partidos: 'uno ' + 'dos') y data-t.
function textosDelCodigo() {
  const textos = new Map(); // texto → archivo
  const leer = (ruta) => readFileSync(join(RAIZ, ruta), 'utf8');
  const enCarpeta = (carpeta, final) => readdirSync(join(RAIZ, carpeta)).filter((n) => n.endsWith(final)).map((n) => `${carpeta}/${n}`);
  const literal = String.raw`(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")`;
  const llamada = new RegExp(String.raw`\bT\(\s*(${literal}(?:\s*\+\s*${literal})*)`, 'g');
  for (const archivo of ['servicios/grabador.mjs', 'servicios/configuracion/configuracion.js',
    ...enCarpeta('overlays/marcador-fantasma/js', '.js'), ...enCarpeta('ventana-windows', '.cs')]) {
    // (Sin los comentarios de línea, que pueden traer ejemplos.)
    const codigo = leer(archivo).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    for (const [, texto] of codigo.matchAll(llamada)) textos.set((0, eval)(texto), archivo);
  }
  for (const [, texto] of leer('servicios/configuracion/index.html').replace(/<!--[\s\S]*?-->/g, '').matchAll(/<[^>]* data-t\b[^>]*>([^<]*)</g)) {
    textos.set(texto.trim().replace(/\s+/g, ' '), 'index.html');
  }
  return textos;
}

if (process.argv.includes('--faltan')) {
  for (const [texto, archivo] of textosDelCodigo()) if (!tabla[texto]) console.log(JSON.stringify(texto), archivo);
  process.exit(0);
}

test('cada texto del código tiene su traducción, y no sobra ninguna', () => {
  const codigo = textosDelCodigo();
  assert.ok(codigo.size > 150, `solo ${codigo.size} textos: ¿se dejó de usar T('…')?`);
  assert.deepEqual([...codigo].filter(([t]) => !tabla[t]), [], 'sin traducir');
  assert.deepEqual(Object.keys(tabla).filter((t) => !codigo.has(t)), [], 'en la tabla, pero ya no se usan');
  assert.equal(entradas.length, Object.keys(tabla).length, 'hay textos repetidos en dos grupos');
});

test('cada traducción está en los tres idiomas, con los mismos datos y renglones', () => {
  const datos = (texto) => (texto.match(/\{\w+\}/g) || []).sort().join();
  for (const [texto, traducido] of entradas) {
    assert.deepEqual(Object.keys(traducido), ['en', 'ja', 'zh'], texto);
    for (const [idioma, t] of Object.entries(traducido)) {
      assert.ok(t.trim(), `${idioma}: «${texto}» está vacío`);
      assert.equal(datos(t), datos(texto), `${idioma}: «${texto}»`);
      assert.equal(t.split('\n').length, texto.split('\n').length, `${idioma}: renglones de «${texto}»`);
    }
  }
});
