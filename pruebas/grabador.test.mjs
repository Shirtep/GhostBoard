// El grabador (servicios/grabador.mjs) en un puerto libre, con partidas de ejemplo en una carpeta
// temporal: qué partidas entrega, los ajustes y que nada se pueda cambiar desde otra página.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import {
  RAIZ, arrancarGrabador, carpetaTemporal, esperar, esperarA, guardarPartidas, partida, partidaEnVivo, tosuDeMentira,
} from './ayuda.mjs';

const MAPA = 'a'.repeat(32);
const tmp = carpetaTemporal();
let g;

before(async () => {
  g = await arrancarGrabador({ carpeta: tmp.carpeta, ajustes: { estiloEnStable: 'stable' } });
  guardarPartidas(g.datos, [
    // stable, mania: tuyas (solo con nombre, como los replays de stable) y de otros
    partida({ id: 'yo-1', checksum: MAPA, nombre: 'Yo', porNota: 900 }),
    partida({ id: 'yo-2', checksum: MAPA, nombre: 'Yo', porNota: 950 }),
    partida({ id: 'viejo', checksum: MAPA, nombre: 'MiNombreViejo', porNota: 800 }),
    partida({ id: 'dev', checksum: MAPA, nombre: '_dev_', porNota: 990 }),
    partida({ id: 'pavin', checksum: MAPA, nombre: '--Pavin--', porNota: 980 }),
    // la misma jugada de _dev_, descargada de internet (lazer): con su número de usuario
    partida({ id: 'dev-lazer', checksum: MAPA, nombre: '_dev_', idJugador: 16407268, cliente: 'lazer', origen: 'replay-en-linea', porNota: 990 }),
    // stable, catch
    partida({ id: 'catch', checksum: MAPA, nombre: 'Yo', modo: 'fruits', porNota: 500 }),
    // una repetida: la misma jugada importada y grabada (se queda la importada)
    partida({ id: 'yo-2-grabada', checksum: MAPA, nombre: 'Yo', porNota: 950, origen: null }),
  ]);
});

after(() => {
  g?.cerrar();
  tmp.borrar();
});

const fantasmas = async (parametros) => (await fetch(`${g.url}/fantasmas/${MAPA}?${new URLSearchParams(parametros)}`)).json();
const ids = (r) => r.partidas.map((p) => p.id).sort();

test('/fantasmas: solo el cliente y el modo pedidos', async () => {
  const r = await fantasmas({ cliente: 'stable', modo: 'mania', quien: 'todas' });
  assert.deepEqual(ids(r), ['dev', 'pavin', 'viejo', 'yo-1', 'yo-2']);
  assert.deepEqual(ids(await fantasmas({ cliente: 'stable', modo: 'fruits', quien: 'todas' })), ['catch']);
  assert.deepEqual(ids(await fantasmas({ cliente: 'lazer', modo: 'mania', quien: 'todas' })), ['dev-lazer']);
});

test('/fantasmas: tuyas (con tus nombres anteriores) y de otros, con su límite', async () => {
  const base = { cliente: 'stable', modo: 'mania', nombres: 'Yo,MiNombreViejo' };
  assert.deepEqual(ids(await fantasmas({ ...base, quien: 'mias' })), ['viejo', 'yo-1', 'yo-2']);
  assert.deepEqual(ids(await fantasmas({ ...base, quien: 'otros' })), ['dev', 'pavin']);
  // Las mejores primero: con max=1, la tuya de más puntaje.
  assert.deepEqual(ids(await fantasmas({ ...base, quien: 'mias', max: 1 })), ['yo-2']);
  assert.deepEqual(ids(await fantasmas({ ...base, quien: 'otros', maxOtros: 1 })), ['dev']);
});

test('/fantasmas: los números de usuario por nombre (fotos de las partidas de stable)', async () => {
  const r = await fantasmas({ cliente: 'stable', modo: 'mania', quien: 'todas' });
  // La de stable de _dev_ no trae número, pero otra partida de ese mapa sí: la página lo usa.
  assert.equal(r.partidas.find((p) => p.id === 'dev').jugador.id, 0);
  assert.equal(r.ids._dev_, 16407268);
});

test('/ajustes: los guardados, y completos con los valores por defecto', async () => {
  assert.equal((await (await fetch(`${g.url}/ajustes`)).json()).estiloEnStable, 'stable');
  const completos = await (await fetch(`${g.url}/ajustes?completos=1`)).json();
  assert.equal(completos.fotosEnStable, false, 'el ajuste nuevo tiene valor por defecto');
  assert.equal(completos.posicion, 'lazer');
});

test('valores por defecto: los mismos en el grabador, en el marcador y en la ventana de Linux', async () => {
  const deFabrica = await (await fetch(`${g.url}/ajustes?porDefecto=1`)).json();
  assert.equal(deFabrica.cantidadMias, 20);
  assert.equal(deFabrica.cantidadOtros, 10);
  assert.deepEqual(deFabrica.entradasPorModo, { osu: 'lazer', taiko: 'lazer', fruits: 'lazer', mania: 'lazer' });
  assert.deepEqual(deFabrica.misNombres, []);
  // El marcador (config.js): los que comparte.
  const contexto = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(join(RAIZ, 'overlays', 'marcador-fantasma', 'config.js'), 'utf8'), contexto);
  const delMarcador = JSON.parse(JSON.stringify(contexto.window.CONFIG_MARCADOR));
  for (const clave of Object.keys(delMarcador).filter((c) => c in deFabrica)) {
    assert.deepEqual(delMarcador[clave], deFabrica[clave], `config.js: ${clave}`);
  }
  // La ventana de Linux (ajustes.py): todos los suyos. (atajoOcultar es solo de Windows.)
  const python = readFileSync(join(RAIZ, 'ventana', 'ajustes.py'), 'utf8');
  const bloque = /^POR_DEFECTO = (\{[\s\S]*?^\})/m.exec(python)[1]
    .replace(/#.*$/gm, '').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/,(\s*\})/g, '$1');
  const { atajoOcultar, ...sinLoDeWindows } = deFabrica;
  assert.deepEqual(JSON.parse(bloque), sinLoDeWindows, 'ventana/ajustes.py');
});

test('POST /ajustes: solo desde esta computadora y con JSON', async () => {
  const cambiar = (cabeceras, cuerpo = { fotosEnStable: true }) =>
    fetch(`${g.url}/ajustes`, { method: 'POST', headers: cabeceras, body: JSON.stringify(cuerpo) });
  assert.equal((await cambiar({ 'Content-Type': 'application/json', Origin: 'https://otro-sitio.com' })).status, 403);
  assert.equal((await cambiar({ 'Content-Type': 'text/plain' })).status, 403);
  assert.equal((await cambiar({ 'Content-Type': 'application/json', Origin: g.url })).status, 200);
  assert.equal((await (await fetch(`${g.url}/ajustes`)).json()).fotosEnStable, true);
});

test('juegos instalados: stable (por su carpeta) y lazer, sin abrir sus archivos', async () => {
  const carpeta = join(tmp.carpeta, 'mi osu!');
  mkdirSync(join(carpeta, 'Data', 'r'), { recursive: true });
  for (const n of ['osu!.db', 'osu!.yo.cfg', 'Data/r/a-1.osr', 'Data/r/b-2.osr']) writeFileSync(join(carpeta, n), '');
  const otro = await arrancarGrabador({ carpeta: join(tmp.carpeta, 'otro'), entorno: { OSU_MOD_STABLE: carpeta } });
  try {
    const { juegos, juego } = await (await fetch(`${otro.url}/estado`)).json();
    assert.deepEqual(juegos.stable, { encontrado: true, carpeta, datos: true, configuracion: true, replays: 2 });
    assert.equal(juegos.lazer.encontrado, false);
    assert.equal(juego, null);
  } finally {
    otro.cerrar();
  }
});

test('idioma: el elegido; con «auto», el de la computadora y, si no está, inglés', async () => {
  const textos = async (url) => (await fetch(`${url}/textos`)).json();
  assert.equal((await textos(g.url)).idioma, 'es'); // (las pruebas arrancan con OSU_MOD_IDIOMA=es)
  for (const [delSistema, idiomaPrograma, esperado] of [['ja-JP', 'auto', 'ja'], ['fr-FR', 'auto', 'en'], ['ja-JP', 'zh', 'zh']]) {
    const otro = await arrancarGrabador({ carpeta: join(tmp.carpeta, `idioma-${delSistema}-${idiomaPrograma}`),
      ajustes: { idiomaPrograma }, entorno: { OSU_MOD_IDIOMA: delSistema } });
    try {
      const { idioma, textos: traducidos } = await textos(otro.url);
      assert.equal(idioma, esperado);
      assert.ok(Object.keys(traducidos).length > 150);
    } finally {
      otro.cerrar();
    }
  }
});

test('las carpetas de datos: GhostBoard en Windows, en todas partes; osu_mod en Linux, como siempre', () => {
  const leer = (ruta) => readFileSync(join(RAIZ, ruta), 'utf8');
  // Sin esto, por ejemplo, el desinstalador no borraría lo que el programa guarda.
  for (const ruta of ['servicios/ajustes.mjs', 'servicios/grabador.mjs', 'ventana/ajustes.py', 'herramientas/empaquetar.mjs', 'herramientas/importador/Stable.cs',
    'ventana-windows/Ajustes.cs', 'ventana-windows/Programa.cs', 'ventana-windows/Paquete.cs', 'ventana-windows/Servicios.cs',
    'ventana-windows/instalador.iss', 'ventana-windows/compilar.cmd']) {
    assert.doesNotMatch(leer(ruta), /(APPDATA|appdata|ApplicationData)[^\n]*osu_mod/, ruta);
  }
  assert.match(leer('ventana-windows/Programa.cs'), /Nombre = "GhostBoard"/);
  assert.match(leer('ventana-windows/instalador.iss'), /\{localappdata\}\\GhostBoard'[^]*\{userappdata\}\\GhostBoard'/);
  assert.match(leer('servicios/ajustes.mjs'), /homedir\(\), '\.config', 'osu_mod'/);
  assert.match(leer('ventana/ajustes.py'), /"\.config", "osu_mod"/);
  assert.match(leer('herramientas/importador/SinVentana.cs'), /IsWindows\(\) \? "GhostBoard" : "osu_mod"/);
});

// Pasó el 2026-12-16: lazer tardó en arrancar y tosu se quedó sin la carpeta de canciones; en las
// partidas mandaba 0 puntos y 0 notas, y todos los fantasmas salían con 0.
test('tosu atascado con lazer: /estado lo dice, y esas partidas sin notas no se guardan', async () => {
  const suya = carpetaTemporal();
  const enVivo = (extra) => partidaEnVivo({ cliente: 'lazer', checksum: MAPA, ...extra });
  const tosu = await tosuDeMentira(enVivo({ estado: 'selectPlay', canciones: '' }));
  const otro = await arrancarGrabador({ carpeta: suya.carpeta, entorno: { OSU_MOD_TOSU: tosu.direccion } });
  try {
    const estado = async () => (await fetch(`${otro.url}/estado`)).json();
    assert.ok(await esperarA(async () => (await estado()).juego === 'lazer'));
    assert.equal((await estado()).tosuAtascado, false, 'los primeros segundos puede ser que todavía esté leyendo');
    assert.ok(await esperarA(async () => (await estado()).tosuAtascado, 9000));
    // La partida entera sin notas (solo avanza el tiempo), con el resultado al final.
    for (let i = 0; i < 12; i++) {
      const d = enVivo({ notas: 0, canciones: '' });
      d.beatmap.time.live = 2000 + i * 1500;
      tosu.poner(d);
      await esperar(130);
    }
    tosu.poner({ ...enVivo({ estado: 'resultScreen', canciones: '' }), resultsScreen: { score: 274410, accuracy: 98.27, maxCombo: 559 } });
    assert.ok(await esperarA(() => /tosu no leyó las notas/.test(otro.salida())), otro.salida());
    // tosu reabierto: ya tiene la carpeta.
    tosu.poner(enVivo({ estado: 'selectPlay' }));
    assert.ok(await esperarA(async () => (await estado()).tosuAtascado === false));
    // Con stable no cuenta, aunque faltara la carpeta.
    tosu.poner(partidaEnVivo({ checksum: MAPA, estado: 'selectPlay', canciones: '' }));
    await esperar(6000);
    assert.equal((await estado()).tosuAtascado, false);
  } finally {
    otro.cerrar();
    tosu.cerrar();
    suya.borrar();
  }
});

test('/fantasmas: una partida guardada sin notas (de antes del arreglo) no se muestra', async () => {
  const mapa = 'e'.repeat(32);
  const vacia = { ...partida({ id: 'vacia', checksum: mapa, nombre: 'Guest', cliente: 'lazer', origen: null }),
    muestras: [[-7, 0, 100, 0, 0, 0], [90489, 0, 100, 0, 0, 0]] };
  guardarPartidas(g.datos, [vacia, partida({ id: 'buena', checksum: mapa, nombre: 'Yo', cliente: 'lazer' })]);
  const r = await (await fetch(`${g.url}/fantasmas/${mapa}?cliente=lazer&quien=todas`)).json();
  assert.deepEqual(ids(r), ['buena']);
});

test('páginas: el marcador y la configuración, sin salir de su carpeta', async () => {
  assert.equal((await fetch(`${g.url}/marcador-fantasma/`)).status, 200);
  assert.equal((await fetch(`${g.url}/marcador-fantasma/js/principal.js`)).status, 200);
  assert.equal((await fetch(`${g.url}/configuracion/`)).status, 200);
  assert.equal((await fetch(`${g.url}/marcador-fantasma/..%2F..%2Fservicios%2Fajustes.mjs`)).status, 404);
  assert.equal((await fetch(`${g.url}/marcador-fantasma/%2e%2e/%2e%2e/package.json`)).status, 404);
});
