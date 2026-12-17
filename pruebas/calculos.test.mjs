// Los cálculos de la página del marcador (fantasmas.js y posicion.js), sin navegador.
//   node --test pruebas/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargarScripts, partida } from './ayuda.mjs';

const pagina = cargarScripts('js/textos.js', 'js/fantasmas.js', 'js/posicion.js');
const cerca = (a, b, margen = 1e-9) => assert.ok(Math.abs(a - b) <= margen, `${a} ≠ ${b}`);

// ------------------------ el puntaje de un fantasma ------------------------

test('fantasma: el puntaje después de N notas (cálculo por notas juzgadas)', () => {
  const p = partida({ id: 'a', checksum: 'a'.repeat(32), nombre: 'X', notas: 100, porNota: 1000 });
  assert.equal(pagina.valoresEn(p, 5000, 0).puntaje, 0, 'antes de la primera nota: 0');
  assert.equal(pagina.valoresEn(p, -Infinity, 10).puntaje, 0, 'antes de empezar: 0');
  assert.equal(pagina.valoresEn(p, 0, 1).puntaje, 1000);
  assert.equal(pagina.valoresEn(p, 0, 37).puntaje, 37000);
  assert.equal(pagina.valoresEn(p, 0, 37).combo, 37);
  // Sin juicios (partidas viejas o la demo): por tiempo de la canción.
  assert.equal(pagina.valoresEn(p, 1000 + 20 * 100, null).puntaje, 20000);
});

test('fantasma: termina en el puntaje que guardó el juego y se corrige de a poco', () => {
  // Simulado 100 000, guardado por el juego 110 000 (+10 %).
  const p = partida({ id: 'a', checksum: 'a'.repeat(32), nombre: 'X', notas: 100, porNota: 1000, guardado: 110000 });
  assert.equal(pagina.valoresEn(p, 0, 100).puntaje, 110000, 'al final, el guardado');
  // A la mitad, la mitad de la corrección: 50 000 × (1 + 0.1 × 0.5).
  assert.equal(pagina.valoresEn(p, 0, 50).puntaje, 52500);
  // Al principio casi nada: 1000 × (1 + 0.1 × 0.01).
  assert.equal(pagina.valoresEn(p, 0, 1).puntaje, 1001);
});

test('replay: la entrada naranja se corrige como su fantasma y termina en el puntaje guardado', () => {
  // El replay que ves: simulado (= lo que calcula el juego al verlo) 100 000, guardado 110 000.
  const suya = partida({ id: 'a', checksum: 'a'.repeat(32), nombre: 'X', notas: 100, porNota: 1000, guardado: 110000 });
  const vivo = (n) => ({ puntaje: n * 1000, precision: 100, combo: n });
  // A la mitad, la misma corrección que su fantasma: 50 000 × (1 + 0.1 × 0.5).
  assert.equal(pagina.corregirReplay(vivo(50), suya, 50, 110000, false).puntaje, 52500);
  assert.equal(pagina.corregirReplay(vivo(50), suya, 50, 110000, false).puntaje, pagina.valoresEn(suya, 0, 50).puntaje);
  // Al final, el guardado (el número de la lista del juego), con su precisión y combo.
  assert.equal(pagina.corregirReplay(vivo(100), suya, 100, 110000, false).puntaje, 110000);
  // Sin fantasma del replay: igual que en vivo hasta pasar la última nota; ahí, el guardado.
  assert.equal(pagina.corregirReplay(vivo(50), null, 50, 110000, false).puntaje, 50000);
  assert.equal(pagina.corregirReplay(vivo(100), null, 100, 110000, true).puntaje, 110000);
  // Sin puntaje guardado (tosu no lo mandó) ni fantasma: sin cambios.
  assert.equal(pagina.corregirReplay(vivo(100), null, 100, 0, true).puntaje, 100000);
  // Un fantasma grabado aquí (sin el puntaje de lazer): sin corrección.
  const grabada = partida({ id: 'b', checksum: 'a'.repeat(32), nombre: 'X', notas: 100, porNota: 1000 });
  assert.equal(pagina.corregirReplay(vivo(50), grabada, 50, 0, false).puntaje, 50000);
});

test('notas juzgadas de tosu: suma todos los juicios', () => {
  assert.equal(pagina.juiciosHechos({ geki: 1, 300: 2, katu: 3, 100: 4, 50: 5, 0: 6 }), 21);
  assert.equal(pagina.juiciosHechos(null), null);
});

test('modo que se juega: el del mapa, salvo los de osu! (convertidos al modo elegido)', () => {
  const d = (delMapa, elegido, estado = 'selectPlay', play) =>
    ({ beatmap: { mode: { name: delMapa } }, settings: { mode: { name: elegido } }, state: { name: estado }, play: { mode: { name: play } } });
  // stable con mania elegido y un mapa de catch (Los! Los! Los! [Major], 2026-12-01): catch.
  assert.equal(pagina.modoQueSeJuega(d('fruits', 'mania')), 'fruits');
  assert.equal(pagina.modoQueSeJuega(d('taiko', 'osu')), 'taiko');
  // un mapa de osu! se juega en el modo elegido (convertido)
  assert.equal(pagina.modoQueSeJuega(d('osu', 'mania')), 'mania');
  assert.equal(pagina.modoQueSeJuega(d('osu', 'fruits', 'play', 'osu')), 'fruits', 'play.mode dice osu en la carga');
  assert.equal(pagina.modoQueSeJuega({}, 'taiko'), 'taiko', 'sin datos: el de antes');
});

// ------------------------------- quién es quién -------------------------------

test('esMio: por número de usuario o, si no hay, por tus nombres', () => {
  const config = { misNombres: ['Viejo'] };
  const perfil = { id: 5, name: 'Yo' };
  assert.equal(pagina.esMio(config, 'Otro', 5, perfil), true, 'mismo número');
  assert.equal(pagina.esMio(config, 'Yo', 9, perfil), false, 'otro número aunque se llame igual');
  assert.equal(pagina.esMio(config, ' yo ', 0, perfil), true, 'sin número: por nombre');
  assert.equal(pagina.esMio(config, 'viejo', 0, perfil), true, 'un nombre anterior');
  assert.equal(pagina.esMio(config, 'Alguien', 0, perfil), false);
});

test('etiqueta: la fecha si es de la misma persona; si no, su nombre', () => {
  const p = { jugador: { nombre: 'bojii' }, fecha: new Date().toISOString() };
  assert.equal(pagina.etiquetaFantasma({}, p, false), 'bojii');
  assert.match(pagina.etiquetaFantasma({}, p, true), /^\d\d\/\d\d$/);
  assert.equal(pagina.etiquetaFantasma({ etiquetaFantasma: 'nombre' }, p, true), 'bojii');
  // En otro idioma, la fecha como se escribe en él.
  pagina.ponerTextos({ idioma: 'en', textos: {} });
  assert.match(pagina.etiquetaFantasma({}, p, true), /^[A-Z][a-z]{2} \d{1,2}$/);
  pagina.ponerTextos({ idioma: 'ja', textos: {} });
  assert.match(pagina.etiquetaFantasma({}, p, true), /^\d{1,2}月\d{1,2}日$/);
  pagina.ponerTextos({ idioma: 'es', textos: {} });
  assert.equal(pagina.etiquetaFantasma({}, { jugador: { nombre: 'x' }, fecha: '2020-05-01T00:00:00Z' }, true), '2020');
});

// ------------------------- mods y "ajustar" (rescalado) -------------------------

test('multiplicador de mania en lazer', () => {
  cerca(pagina.multiplicadorEnVivo({ name: 'HT', rate: 0.75 }), 0.3);
  cerca(pagina.multiplicadorEnVivo({ name: 'HT', rate: 0.8 }), 0.4);
  cerca(pagina.multiplicadorEnVivo({ name: 'DT', rate: 1.5 }), 1);
  cerca(pagina.multiplicadorEnVivo({ name: 'EZNF', rate: 1 }), 0.25);
  cerca(pagina.multiplicadorEnVivo({ array: [{ acronym: '4K' }] }), 0.9);
});

test('multiplicador de mania en stable (ScoreV1): HT 0.5 a cualquier velocidad', () => {
  cerca(pagina.multiplicadorEnVivo({ name: 'HT', rate: 0.75 }, 'stable'), 0.5);
  cerca(pagina.multiplicadorEnVivo({ name: 'HTMR', rate: 0.75 }, 'stable'), 0.5);
  cerca(pagina.multiplicadorEnVivo({ name: 'EZNF', rate: 1 }, 'stable'), 0.25);
  cerca(pagina.multiplicadorEnVivo({ name: 'DT', rate: 1.5 }, 'stable'), 1);
  // Una partida grabada en stable sin multiplicador guardado: con la tabla de stable.
  cerca(pagina.multiplicadorDePartida({ cliente: 'stable', mods: { nombre: 'HT', velocidad: 0.75 } }), 0.5);
  cerca(pagina.multiplicadorDePartida({ cliente: 'lazer', mods: { nombre: 'HT', velocidad: 0.75 } }), 0.3);
  // La que calculó el importador manda.
  cerca(pagina.multiplicadorDePartida({ cliente: 'stable', mods: { nombre: 'HT', multiplicador: 0.42 } }), 0.42);
});

test('mods: siglas, firma y cómo se muestran', () => {
  assert.deepEqual([...pagina.siglasDeMods(null, '4KHTCL')], ['4K', 'HT', 'CL']);
  assert.equal(pagina.firmaDeMods(['CL'], 1), pagina.firmaDeMods([], 1), 'CL no cuenta');
  assert.notEqual(pagina.firmaDeMods(['HT'], 0.75), pagina.firmaDeMods(['HT'], 0.8));
  const lista = pagina.modsParaMostrar(['HT', 'HD'], 0.8, 'es');
  assert.equal(lista.at(-1).sigla, 'HT', 'el de velocidad, arriba de la pila');
  assert.equal(lista.at(-1).extra, '0,8x');
  assert.equal(pagina.modsParaMostrar([], 1)[0].sigla, 'NM');
});

// ------------------------------- posición -------------------------------

test('posición en stable: la primera entrada fija, a la altura de cada modo', () => {
  const area = { x: 10, y: 20, ancho: 1366, alto: 768 };
  const config = { posicion: 'lazer' };
  const arriba = (modo) => pagina.calcularPosicionStable(config, area, modo).arriba;
  // Medido en capturas de stable (2026-12-01; ver docs/progreso.md).
  assert.equal(arriba('osu'), 348);
  assert.equal(arriba('taiko'), 442);
  assert.equal(arriba('fruits'), 180);
  assert.equal(arriba('mania'), 236);
  const p = pagina.calcularPosicionStable(config, { x: 0, y: 0, ancho: 1920, alto: 1080 }, 'mania');
  cerca(p.u, 1080 / 768);
  const manual = pagina.calcularPosicionStable({ posicion: 'manual', x: 20, y: 300, escala: 1.4 }, { x: 0, y: 0, ancho: 1920, alto: 1080 }, 'osu');
  assert.deepEqual({ x: manual.x, y: manual.y, u: manual.u }, { x: 20, y: 300, u: 1.4 });
});

test('posición estilo lazer: manual sobre una pantalla de 1920 × 1080', () => {
  const p = pagina.calcularPosicion({ posicion: 'manual', x: 20, y: 300, escala: 1.4, ancho: 300 }, null, 'mania',
    { x: 0, y: 0, ancho: 960, alto: 540 });
  assert.equal(p.x, 10);
  assert.equal(p.y, 150);
  cerca(p.escalaX, 0.7);
  // Hasta el borde de abajo: (540 − 150) / 0.7 − 6. Con 21 entradas, la lista se desplaza.
  cerca(p.altoCaja, 390 / 0.7 - 6);
  // Muy abajo: al menos 4 entradas.
  assert.equal(pagina.calcularPosicion({ posicion: 'manual', x: 0, y: 1060, escala: 1.4, ancho: 300 }, null, 'osu',
    { x: 0, y: 0, ancho: 1920, alto: 1080 }).altoCaja, 162);
});

test('posición estilo lazer: taiko con un skin al estilo de stable, donde lo pone lazer', () => {
  // Captura del usuario del 2026-12-17: taiko en lazer 2026.1117, skin YUGEN (combo de 46 de alto),
  // pantalla de 2560 × 1440 y escala de interfaz 0.8. El marcador de lazer termina a ~1261 px de alto.
  // Lo que da el importador (DisenoHud.cs) para ese skin: abajo a la izquierda, encima del combo, 170 de alto.
  const pieza = { anclaje: 'BottomLeft', punto: 'BottomLeft', x: 10, y: -117.45, escalaX: 1, escalaY: 1, ancho: 277.6, alto: 170, contraer: true };
  const hud = { escalaInterfaz: 0.8, escalado: { modo: 'Off' }, marcador: { taiko: pieza } };
  const p = pagina.calcularPosicion({ posicion: 'lazer' }, hud, 'taiko', { x: 0, y: 0, ancho: 2560, alto: 1440 });
  cerca(p.escalaY, 1.5); // 1440 / 768 × 0.8
  cerca(p.y + p.altoCaja * p.escalaY, 1263.8, 0.1); // el borde de abajo
  cerca(p.y + p.altoCaja * p.escalaY, 1261, 5); // … donde está en la captura
  cerca(p.x, 15);
  assert.equal(p.altoCaja, 170);
});
