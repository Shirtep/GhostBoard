// El aviso de versiones nuevas (servicios/actualizacion.mjs): cuándo avisar. La página se prueba en
// configuracion.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from './ayuda.mjs';
import { ENLACE_DONACIONES, VERSION, esMasNueva, hayQueAvisar } from '../servicios/actualizacion.mjs';

test('versiones: se comparan como números, con o sin «v»', () => {
  assert.equal(esMasNueva('0.10.0', '0.9.9'), true); // (como texto, "0.10" iría antes)
  assert.equal(esMasNueva('v1.0.0', '0.9.0'), true);
  assert.equal(esMasNueva('0.1.1', '0.1.0'), true);
  assert.equal(esMasNueva('0.1.0', '0.1.0'), false);
  assert.equal(esMasNueva('0.1.0', '0.2.0'), false);
  for (const rara of [null, '', 'beta', '1.0', '1.0.0-beta', '<b>9.9.9</b>']) assert.equal(esMasNueva(rara, '0.1.0'), false, String(rara));
});

test('avisar: más tarde, saltar una versión (la siguiente sí avisa) y nunca', () => {
  const ajustes = (cambios) => ({ avisarVersionNueva: true, versionSaltada: '', recordarVersion: 0, ...cambios });
  assert.equal(hayQueAvisar(ajustes(), '0.2.0', '0.1.0', 1000), true);
  assert.equal(hayQueAvisar(ajustes(), '0.1.0', '0.1.0', 1000), false);
  assert.equal(hayQueAvisar(ajustes({ recordarVersion: 5000 }), '0.2.0', '0.1.0', 1000), false);
  assert.equal(hayQueAvisar(ajustes({ recordarVersion: 5000 }), '0.2.0', '0.1.0', 5000), true);
  assert.equal(hayQueAvisar(ajustes({ versionSaltada: '0.2.0' }), '0.2.0', '0.1.0', 1000), false);
  assert.equal(hayQueAvisar(ajustes({ versionSaltada: '0.2.0' }), '0.3.0', '0.1.0', 1000), true);
  assert.equal(hayQueAvisar(ajustes({ avisarVersionNueva: false }), '0.3.0', '0.1.0', 1000), false);
});

test('el paquete lleva todo lo que usa el grabador, y la versión es la de version.txt', () => {
  assert.equal(VERSION, readFileSync(join(RAIZ, 'version.txt'), 'utf8').trim());
  const empaquetar = readFileSync(join(RAIZ, 'herramientas', 'empaquetar.mjs'), 'utf8');
  const lista = /for \(const archivo of \[([^\]]+)\]\) cpSync\(join\(RAIZ, 'servicios'/.exec(empaquetar)[1];
  const visto = new Set();
  const revisar = (archivo) => {
    if (visto.has(archivo)) return;
    visto.add(archivo);
    assert.ok(lista.includes(`'${archivo}'`), `empaquetar.mjs no copia servicios/${archivo}`);
    if (!archivo.endsWith('.mjs')) return;
    const codigo = readFileSync(join(RAIZ, 'servicios', archivo), 'utf8');
    for (const [, otro] of codigo.matchAll(/(?:from |new URL\()'\.\/([\w.]+)'/g)) revisar(otro);
  };
  revisar('grabador.mjs');
  assert.ok(visto.has('proyecto.json') && visto.has('textos.json'));
});

test('proyecto.json: un repositorio «cuenta/nombre» y un enlace de donaciones https', () => {
  const { repositorio, donaciones } = JSON.parse(readFileSync(join(RAIZ, 'servicios', 'proyecto.json'), 'utf8'));
  assert.match(repositorio, /^[\w-]+\/[\w.-]+$/);
  assert.equal(ENLACE_DONACIONES, donaciones || null); // (mal escrito, el botón no saldría)
});
