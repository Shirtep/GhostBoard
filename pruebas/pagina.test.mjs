// La página del marcador de verdad, en un navegador sin ventana, con el grabador y un tosu de
// mentira: se le manda una "partida" y se lee lo que dibuja. (Necesita Edge en Windows o Brave
// en Linux; si no está, estas pruebas se saltan.)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  COMO_EL_PROGRAMA, LEER_MARCADOR, abrirNavegador, arrancarGrabador, carpetaTemporal, esperar, esperarA, guardarPartidas,
  partida, partidaEnVivo, rutaNavegador, tosuDeMentira,
} from './ayuda.mjs';

const sinNavegador = !rutaNavegador() && 'no hay navegador (Edge / Brave) para probar la página';
const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const C = 'c'.repeat(32);
const tmp = carpetaTemporal();
let g;
let tosu;
let nav;

before(async () => {
  if (sinNavegador) return;
  g = await arrancarGrabador({
    carpeta: tmp.carpeta,
    ajustes: { estiloEnStable: 'stable', fotosEnStable: true, partidasQueMostrar: 'lazer' },
  });
  guardarPartidas(g.datos, [
    // Mapa A (stable): dos tuyas y dos de otros (solo con nombre, como los replays de stable)
    partida({ id: 'yo-1', checksum: A, nombre: 'Yo', porNota: 900 }),
    partida({ id: 'yo-2', checksum: A, nombre: 'Yo', porNota: 950 }),
    partida({ id: 'dev', checksum: A, nombre: '_dev_', porNota: 990, guardado: 99000 }),
    partida({ id: 'pavin', checksum: A, nombre: '--Pavin--', porNota: 980 }),
    // el número de _dev_ lo trae otra partida suya (de lazer) en el mismo mapa
    partida({ id: 'dev-lazer', checksum: A, nombre: '_dev_', idJugador: 16407268, cliente: 'lazer', origen: 'replay-en-linea', porNota: 991 }),
    // Mapa D (stable, de catch): una de otro jugador
    partida({ id: 'catch-otro', checksum: 'd'.repeat(32), nombre: 'Vito79', modo: 'fruits', porNota: 600 }),
    // Mapa B (stable): una de otro
    partida({ id: 'bravo', checksum: B, nombre: 'Bravo', porNota: 700 }),
    // Mapa C (lazer, como en Linux): tuyas con tu número
    partida({ id: 'lazer-1', checksum: C, nombre: 'Yo', idJugador: 77, cliente: 'lazer', origen: 'replay-local', porNota: 800 }),
    partida({ id: 'lazer-otro', checksum: C, nombre: 'Otro', idJugador: 88, cliente: 'lazer', origen: 'replay-local', porNota: 850 }),
  ]);
  tosu = await tosuDeMentira(partidaEnVivo({ checksum: A, estado: 'selectPlay' }));
  nav = await abrirNavegador(tmp.carpeta);
});

after(() => {
  nav?.cerrar();
  tosu?.cerrar();
  g?.cerrar();
  tmp.borrar();
});

const pagina = (extra = '') =>
  `${g.url}/marcador-fantasma/?grabador=${encodeURIComponent(g.url)}&tosu=${encodeURIComponent(tosu.direccion)}${extra}`;
const leer = () => nav.evaluar(LEER_MARCADOR);
const nombres = (entradas) => (entradas || []).map((e) => e.nombre);
// Espera a que el marcador muestre algo que cumpla `condicion` y lo devuelve (o lo último que vio).
const verHasta = (condicion, ms = 10000) => esperarA(async () => {
  const e = await leer();
  return condicion(e || []) ? e : null;
}, ms).then(async (r) => r || leer());
const cambiarAjustes = (cambios) => fetch(`${g.url}/ajustes`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: g.url }, body: JSON.stringify(cambios),
});

test('stable, tabla Local: solo tus partidas', { skip: sinNavegador }, async () => {
  await nav.abrir(pagina());
  await esperar(1500);
  tosu.poner(partidaEnVivo({ checksum: A, notas: 50, tabla: 'local' }));
  const e = await verHasta((x) => x.length >= 3);
  assert.equal(e.length, 3, `entradas: ${JSON.stringify(nombres(e))}`);
  assert.ok(!nombres(e).includes('_dev_') && !nombres(e).includes('--Pavin--'));
  // Puntaje de cada fantasma después de 50 notas (950 y 900 por nota) y el tuyo (1000 por nota).
  assert.deepEqual(e.map((x) => x.puntaje), [50000, 47500, 45000]);
  assert.ok(e[0].tu);
});

test('stable sin números en el skin: usa los de reserva (numeros/, propios) y cargan todos', { skip: sinNavegador }, async () => {
  // La tosu de mentira no sirve imágenes del skin: el marcador tiene que usar las de reserva.
  const imagenes = await esperarA(() => nav.evaluar(`(() => {
    const i = [...document.querySelectorAll('#marcador-stable .con-imagenes img')];
    return i.length && i.every((x) => x.complete) ? i.map((x) => ({ src: x.src, ancho: x.naturalWidth, alto: x.style.height })) : null;
  })()`));
  assert.ok(imagenes?.length, 'el marcador de stable dibuja los números con imágenes');
  for (const i of imagenes) {
    assert.match(i.src, /\/marcador-fantasma\/numeros\/scoreentry-[a-z0-9]+@2x\.png$/);
    assert.ok(i.ancho > 0, `no cargó ${i.src}`);
  }
  // Miden lo mismo que las clásicas: 14 de alto (la coma, 15.5).
  assert.ok(imagenes.some((i) => i.alto === 'calc(14 * var(--u))'), JSON.stringify(imagenes[0]));
});

test('stable, tabla Global: las de otros, con sus fotos', { skip: sinNavegador }, async () => {
  tosu.poner(partidaEnVivo({ checksum: A, notas: 50, tabla: 'global' }));
  const e = await verHasta((x) => nombres(x).includes('_dev_'));
  assert.deepEqual(nombres(e).filter((n) => n !== 'Yo').sort(), ['--Pavin--', '_dev_']);
  // _dev_: su partida de stable no trae número, pero el grabador lo conoce por su nombre.
  assert.match(e.find((x) => x.nombre === '_dev_').foto, /a\.ppy\.sh\/16407268$/);
  // --Pavin--: nadie sabe su número → sin foto.
  assert.equal(e.find((x) => x.nombre === '--Pavin--').foto, '');
});

test('cambiar de mapa: nunca se ven las partidas del mapa anterior', { skip: sinNavegador }, async () => {
  // Registro de lo que dibuja la página cada 15 ms.
  await nav.evaluar(`window.__registro = []; window.__leer = () => ${LEER_MARCADOR};
    setInterval(() => window.__registro.push(window.__leer().map((e) => e.nombre + ':' + e.puntaje)), 15); true`);
  tosu.poner(partidaEnVivo({ checksum: B, notas: 0, estado: 'selectPlay', tabla: 'global' }));
  await esperar(800);
  tosu.poner(partidaEnVivo({ checksum: B, notas: 10, tabla: 'global' }));
  await verHasta((x) => nombres(x).includes('Bravo'));
  const registro = await nav.evaluar('window.__registro');
  // Desde que aparece tu entrada del mapa nuevo (10 notas = 10 000), ninguna del mapa A.
  const desde = registro.findIndex((r) => r.includes('Yo:10000'));
  assert.ok(desde >= 0, 'se vio tu entrada en el mapa nuevo');
  const delAnterior = registro.slice(desde).find((r) => r.some((x) => /^(_dev_|--Pavin--|\d\d\/\d\d):/.test(x)));
  assert.equal(delAnterior, undefined, `se vieron partidas del mapa anterior: ${JSON.stringify(delAnterior)}`);
});

test('"ajustar" en stable: el puntaje pasado a tus mods con la tabla de stable (HT = 0.5)', { skip: sinNavegador }, async () => {
  await cambiarAjustes({ compararMods: 'ajustar' });
  await esperar(2500); // la página lee los ajustes cada 2 s
  tosu.poner(partidaEnVivo({ checksum: A, notas: 0, estado: 'selectPlay', tabla: 'local' }));
  await esperar(800);
  const ht = { name: 'HT', array: [{ acronym: 'HT' }], rate: 0.75 };
  tosu.poner(partidaEnVivo({ checksum: A, notas: 50, tabla: 'local', mods: ht }));
  // Sin mods, 950 por nota → 47 500; con tu HT de stable (×0.5): 23 750 (con la tabla de lazer
  // saldría ×0.3 = 14 250).
  const e = await verHasta((x) => x.some((y) => y.puntaje === 23750));
  assert.deepEqual(e.filter((x) => !x.tu).map((x) => x.puntaje).sort((a, b) => b - a), [23750, 22500]);
  await cambiarAjustes({ compararMods: 'lazer' });
  await esperar(2500);
});

test('replay en stable de una partida guardada: no compite contra sí misma', { skip: sinNavegador }, async () => {
  tosu.poner(partidaEnVivo({ checksum: A, estado: 'selectPlay', tabla: 'global' }));
  await esperar(800);
  tosu.ponerReplay(true);
  // Al empezar, tosu manda lo guardado del replay (99 000, combo máx. 100, sin notas)…
  tosu.poner(partidaEnVivo({ checksum: A, jugador: '_dev_', tabla: 'global', notas: 0, puntaje: 99000, comboMax: 100 }));
  await esperar(1500);
  // …y después las notas.
  tosu.poner(partidaEnVivo({ checksum: A, jugador: '_dev_', tabla: 'global', notas: 40, porNota: 990 }));
  const e = await verHasta((x) => x.some((y) => y.nombre === '--Pavin--' && y.puntaje > 0));
  // La entrada naranja es _dev_ (el del replay), y su partida guardada no aparece como fantasma.
  assert.deepEqual(e.filter((x) => x.nombre === '_dev_').map((x) => x.tu), [true], JSON.stringify(e));
  // Su foto en la entrada naranja (tosu no da su número; lo sabe el grabador).
  assert.match(e.find((x) => x.tu).foto, /16407268$/);
  tosu.ponerReplay(false);
});

test('replay del #1: termina primero aunque al verlo el juego calcule menos que lo guardado', { skip: sinNavegador }, async () => {
  // El #1 guardó 110 000 (una partida vieja: al verla, el juego calcula 100 000); el #2, 104 000.
  const E = 'e'.repeat(32);
  guardarPartidas(g.datos, [
    partida({ id: 'primero', checksum: E, nombre: 'Primero', porNota: 1000, guardado: 110000 }),
    partida({ id: 'segundo', checksum: E, nombre: 'Segundo', porNota: 1040, guardado: 104000 }),
  ]);
  tosu.poner(partidaEnVivo({ checksum: E, estado: 'selectPlay', tabla: 'global' }));
  await esperar(800);
  tosu.ponerReplay(true);
  tosu.poner(partidaEnVivo({ checksum: E, jugador: 'Primero', tabla: 'global', notas: 0, puntaje: 110000, comboMax: 100 }));
  await esperar(1500);
  tosu.poner(partidaEnVivo({ checksum: E, jugador: 'Primero', tabla: 'global', notas: 100 }));
  const e = await verHasta((x) => x.some((y) => y.tu && y.puntaje === 110000));
  assert.deepEqual(e.map((x) => [x.nombre, x.puntaje]), [['Primero', 110000], ['Segundo', 104000]], JSON.stringify(e));
  tosu.ponerReplay(false);
});

test('stable: un mapa de catch con mania elegido en la selección se juega en catch', { skip: sinNavegador }, async () => {
  const D = 'd'.repeat(32);
  tosu.poner(partidaEnVivo({ checksum: D, modo: 'fruits', modoElegido: 'mania', estado: 'selectPlay', tabla: 'global' }));
  await esperar(800);
  tosu.poner(partidaEnVivo({ checksum: D, modo: 'fruits', modoElegido: 'mania', notas: 10, tabla: 'global' }));
  const e = await verHasta((x) => nombres(x).includes('Vito79'));
  assert.ok(nombres(e).includes('Vito79'), `entradas: ${JSON.stringify(e)}`);
  assert.equal(e.find((x) => x.nombre === 'Vito79').puntaje, 6000);
});

test('lazer (como en Linux): el estilo de lazer, con tus partidas de lazer', { skip: sinNavegador }, async () => {
  tosu.poner(partidaEnVivo({ cliente: 'lazer', checksum: C, notas: 0, estado: 'selectPlay', idPerfil: 77 }));
  await esperar(800);
  tosu.poner(partidaEnVivo({ cliente: 'lazer', checksum: C, notas: 20, idPerfil: 77 }));
  // Sin lazer en esta prueba, su tabla cuenta como Local: solo las tuyas.
  const e = await verHasta((x) => x.length >= 2 && !x.some((y) => y.tu));
  assert.equal(e.length, 2, `entradas: ${JSON.stringify(e)}`);
  assert.deepEqual(e.map((x) => x.puntaje), [20000, 16000]);
  assert.ok(!nombres(e).includes('Otro'));
});

test('lazer sin sesión: tus partidas llevan tu foto igual (por el número de tu nombre)', { skip: sinNavegador }, async () => {
  const mapa = 'f'.repeat(32);
  mkdirSync(join(tmp.carpeta, 'en-linea'), { recursive: true });
  writeFileSync(join(tmp.carpeta, 'en-linea', 'jugadores.json'), JSON.stringify({ yo: 77 })); // (ya averiguado)
  guardarPartidas(g.datos, [partida({ id: 'sin-numero', checksum: mapa, nombre: 'Yo', cliente: 'lazer', origen: 'replay-local', porNota: 800 })]);
  await cambiarAjustes({ misNombres: ['Yo'] });
  const enVivo = (extra) => partidaEnVivo({ cliente: 'lazer', checksum: mapa, nombre: 'Guest', ...extra });
  tosu.poner(enVivo({ estado: 'selectPlay' }));
  await esperar(2500); // (la página vuelve a leer los ajustes cada 2 s)
  tosu.poner(enVivo({ notas: 20 }));
  const e = await verHasta((x) => x.some((y) => y.puntaje === 16000 && /\/77$/.test(y.foto)));
  assert.ok(e.some((y) => y.puntaje === 16000 && /\/77$/.test(y.foto)), JSON.stringify(e));
  await cambiarAjustes({ misNombres: [] });
});

test('tosu atascado con lazer: no se muestran ceros falsos; se dice por qué', { skip: sinNavegador }, async () => {
  const visible = () => nav.evaluar(`!document.querySelector('#marcador').classList.contains('oculto')`);
  tosu.poner(partidaEnVivo({ cliente: 'lazer', checksum: C, estado: 'selectPlay', idPerfil: 77 }));
  await esperar(800);
  tosu.poner(partidaEnVivo({ cliente: 'lazer', checksum: C, notas: 20, idPerfil: 77 }));
  assert.ok(await esperarA(visible), 'con tosu bien, se ve');
  tosu.poner(partidaEnVivo({ cliente: 'lazer', checksum: C, notas: 0, idPerfil: 77, canciones: '' }));
  assert.ok(await esperarA(async () => !(await visible())), 'atascado, se oculta');
});

// La entrada de más arriba del marcador de stable (en píxeles de la página) y el ancho de la página.
const PRIMERA_ENTRADA = `(() => {
  const r = [...document.querySelectorAll('#marcador-stable .entrada-stable')]
    .filter((e) => Number(e.style.opacity) > 0).map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top);
  return r[0] ? { arriba: Math.round(r[0].top), izquierda: Math.round(r[0].left), ancho: Math.round(r[0].width), pagina: innerWidth, alto: innerHeight } : null;
})()`;
async function primeraEntradaEn(modo) {
  tosu.poner(partidaEnVivo({ checksum: A, modo, notas: 0, estado: 'selectPlay', tabla: 'local' }));
  await esperar(900);
  tosu.poner(partidaEnVivo({ checksum: A, modo, notas: 20, tabla: 'local' }));
  await verHasta((x) => x.length >= 1);
  await esperar(900); // (las entradas se mueven en 600 ms)
  return nav.evaluar(PRIMERA_ENTRADA);
}

test('stream (fuente de navegador): arriba, a todo el ancho, igual en todos los modos', { skip: sinNavegador }, async () => {
  await nav.abrir(pagina());
  await esperar(1500);
  const mania = await primeraEntradaEn('mania');
  const taiko = await primeraEntradaEn('taiko');
  assert.ok(mania && taiko, 'se ve el marcador');
  assert.equal(mania.arriba, 6, JSON.stringify(mania));
  assert.equal(taiko.arriba, mania.arriba, 'no se mueve con el modo');
  assert.ok(Math.abs(mania.ancho - (mania.pagina - 12)) <= 1, `llena el ancho: ${JSON.stringify(mania)}`);
});

test('encima del juego: a la altura de stable en cada modo (mania y taiko distintas)', { skip: sinNavegador }, async () => {
  await nav.abrir(pagina('&ventana=1'));
  await esperar(1500);
  const mania = await primeraEntradaEn('mania');
  const taiko = await primeraEntradaEn('taiko');
  // En unidades de stable (768 de alto): mania 236 − 32.2, taiko 442 − 32.2 (ver posicion.js).
  const u = mania.alto / 768;
  assert.ok(Math.abs(mania.arriba - (236 - 32.2) * u) <= 1, JSON.stringify(mania));
  assert.ok(Math.abs(taiko.arriba - (442 - 32.2) * u) <= 1, JSON.stringify(taiko));
});

test('vista previa en el stream: marcador de ejemplo y el recuadro que ocupa', { skip: sinNavegador }, async () => {
  await cambiarAjustes({ vistaPrevia: true });
  await nav.abrir(pagina());
  tosu.poner(partidaEnVivo({ checksum: A, estado: 'selectPlay', tabla: 'local' }));
  // (Espera a que se vea el de stable: el primer instante, antes de saber el cliente, es el de lazer.)
  await esperar(1000);
  const marco = await esperarA(() => nav.evaluar(`(() => { const m = document.getElementById('marco-vista-previa');
    if (!m || m.hidden || document.getElementById('marcador-stable').classList.contains('oculto')) return null;
    const r = m.getBoundingClientRect();
    return { arriba: Math.round(r.top), ancho: Math.round(r.width), alto: Math.round(r.height), pagina: innerWidth, texto: m.textContent }; })()`), 8000);
  await cambiarAjustes({ vistaPrevia: false });
  assert.ok(marco, 'se ve el marco');
  assert.equal(marco.arriba, 6);
  assert.ok(Math.abs(marco.ancho - (marco.pagina - 12)) <= 1, JSON.stringify(marco));
  // 6 entradas de stable: 5 × 57.6 + 64.4 = 352.4 unidades de alto; de ancho, 143.1 + 52 (con
  // fotos, que en estas pruebas están activadas).
  assert.ok(Math.abs(marco.alto - marco.ancho * 352.4 / 195.1) <= 2, JSON.stringify(marco));
  assert.match(marco.texto, /recuadro/);
});

test('ventana para stream: fondo verde para chroma key, barras opacas, a todo el ancho', { skip: sinNavegador }, async () => {
  tosu.poner(partidaEnVivo({ checksum: A, notas: 0, estado: 'selectPlay', tabla: 'local' }));
  await nav.abrir(pagina('&ventana=stream'));
  await esperar(1500);
  tosu.poner(partidaEnVivo({ checksum: A, notas: 30, tabla: 'local' }));
  const e = await verHasta((x) => x.length >= 3);
  assert.equal(e.length, 3);
  assert.equal(await nav.evaluar('getComputedStyle(document.body).backgroundColor'), 'rgb(0, 255, 0)');
  // Con el verde, las visibles opacas (semitransparentes, el chroma key las recortaba mal).
  const opacidades = await nav.evaluar(`[...document.querySelectorAll('#marcador-stable .entrada-stable')]
    .map((e) => e.style.opacity).filter((o) => Number(o) > 0)`);
  assert.deepEqual([...new Set(opacidades)], ['1']);
  const primera = await nav.evaluar(PRIMERA_ENTRADA);
  assert.ok(Math.abs(primera.ancho - (primera.pagina - 12)) <= 1, JSON.stringify(primera));
});

// El ejemplo (demo): qué estilo se ve y sus entradas.
const ESTILO = `(() => { const oculto = (id) => document.getElementById(id).classList.contains('oculto');
  return oculto('marcador') === oculto('marcador-stable') ? null : oculto('marcador') ? 'stable' : 'lazer'; })()`;
const ejemplo = (extra) => `${g.url}/marcador-fantasma/?grabador=${encodeURIComponent(g.url)}&ventana=1&fuente=demo${extra}`;

test('ejemplo: con el aspecto del juego (stable y lazer), sin nombres de nadie', { skip: sinNavegador }, async () => {
  for (const cliente of ['stable', 'lazer']) {
    await nav.abrir(ejemplo(`&cliente=${cliente}`));
    assert.ok(await esperarA(async () => (await nav.evaluar(ESTILO)) === cliente), `${cliente}: ${await nav.evaluar(ESTILO)}`);
    const e = await verHasta((x) => x.length === 5 && x.every((y) => y.puntaje > 0));
    assert.deepEqual(nombres(e).filter((n) => !/^\d\d\/\d\d$/.test(n)).sort(), ['Jugador 1', 'Jugador 2', 'Tú'], cliente);
  }
});

test('aspecto «siempre stable» jugando lazer (y sin la skin de stable: números propios)', { skip: sinNavegador }, async () => {
  await cambiarAjustes({ estiloEnLazer: 'stable' });
  await nav.abrir(ejemplo('&cliente=lazer'));
  assert.ok(await esperarA(async () => (await nav.evaluar(ESTILO)) === 'stable'));
  await verHasta((x) => x.length === 5 && x.every((y) => y.puntaje > 0));
  assert.ok(await esperarA(() => nav.evaluar(`Boolean(document.querySelector('#marcador-stable .con-imagenes img')?.naturalWidth)`)));
  await cambiarAjustes({ estiloEnLazer: 'lazer' });
});

test('ejemplo con el aspecto elegido en los botones, aunque en los ajustes esté el otro', { skip: sinNavegador }, async () => {
  await cambiarAjustes({ estiloEnStable: 'lazer' }); // «siempre como el de lazer»
  await nav.abrir(ejemplo('&cliente=stable'));
  assert.ok(await esperarA(async () => (await nav.evaluar(ESTILO)) === 'lazer'), 'sin elegir, como en los ajustes');
  for (const aspecto of ['stable', 'lazer']) {
    await nav.abrir(ejemplo(`&aspecto=${aspecto}`));
    assert.ok(await esperarA(async () => (await nav.evaluar(ESTILO)) === aspecto), `${aspecto}: ${await nav.evaluar(ESTILO)}`);
    await verHasta((x) => x.length === 5 && x.every((y) => y.puntaje > 0));
  }
  await cambiarAjustes({ estiloEnStable: 'stable' });
});

test('manual con 20 partidas: la lista no se sale de la pantalla y te deja a la vista', { skip: sinNavegador }, async () => {
  await cambiarAjustes({ posicion: 'manual', x: 10, y: 444, escala: 1.4 });
  await nav.abrir(ejemplo('&cliente=lazer&fantasmas=20&habilidad=0.9'));
  await verHasta((x) => x.length === 21 && x.every((y) => y.puntaje > 0));
  await esperar(900);
  const tuya = await nav.evaluar(`(() => { const e = [...document.querySelectorAll('#marcador .entrada')]
    .find((x) => x.querySelector('.nombre').textContent === 'Tú'); const r = e.getBoundingClientRect();
    return { arriba: r.top, abajo: r.bottom, alto: innerHeight }; })()`);
  assert.ok(tuya.arriba > 0 && tuya.abajo <= tuya.alto + 1, JSON.stringify(tuya));
  await cambiarAjustes({ posicion: 'lazer' });
});

test('ventana para stream en Windows: «transparente» (de antes) es negro, con barras opacas', { skip: sinNavegador }, async () => {
  await cambiarAjustes({ fondoStream: 'transparente' });
  await nav.antesDeCadaPagina(COMO_EL_PROGRAMA);
  await nav.abrir(pagina('&ventana=stream'));
  assert.ok(await esperarA(async () => (await nav.evaluar('getComputedStyle(document.body).backgroundColor')) === 'rgb(0, 0, 0)'));
  assert.equal(await nav.evaluar(`document.body.classList.contains('fondo-solido')`), true);
  await cambiarAjustes({ fondoStream: 'verde' });
});

test('con osu! cerrado la página le dice al programa por qué no se ve (tosu no manda nada)', { skip: sinNavegador }, async () => {
  await nav.antesDeCadaPagina(COMO_EL_PROGRAMA);
  tosu.callar(true);
  await nav.abrir(pagina('&ventana=1'));
  const avisos = await esperarA(async () => {
    const lista = (await nav.evaluar('window.alPrograma')).filter((m) => m.startsWith('motivo:'));
    return lista.length ? lista : null;
  });
  tosu.callar(false);
  assert.deepEqual(avisos, ['motivo:oculto: osu! no está abierto']);
});

test('la página no tuvo errores', { skip: sinNavegador }, () => {
  assert.deepEqual(nav.errores, []);
});
