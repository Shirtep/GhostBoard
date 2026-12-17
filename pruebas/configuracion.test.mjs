// La página de configuración (servicios/configuracion/), como dentro del programa de Windows:
// el resumen de arriba (¿está todo listo?) y las cuatro páginas (General, En el juego, Stream, Avanzado).
// (Necesita Edge en Windows o Brave en Linux; si no está, las pruebas de la página se saltan.)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import {
  COMO_EL_PROGRAMA, COMO_EL_PROGRAMA_DE_LINUX, abrirNavegador, arrancarGrabador, carpetaTemporal, esperarA, partidaEnVivo, rutaNavegador,
  tosuDeMentira,
} from './ayuda.mjs';

const sinNavegador = !rutaNavegador() && 'no hay navegador (Edge / Brave) para probar la página';
const tmp = carpetaTemporal();
let tosu;
let g; // con tosu
let sinTosu; // un grabador que no encuentra tosu
let nav;
let osu; // el servidor de osu! de mentira: solo acepta el secreto "buena"

before(async () => {
  osu = createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (t) => (cuerpo += t)).on('end', () => {
      if (req.url === '/versiones') return res.end(JSON.stringify({ tag_name: 'v99.1.0' })); // GitHub de mentira
      const buena = req.url === '/oauth/token' && JSON.parse(cuerpo).client_secret === 'buena';
      res.writeHead(buena ? 200 : 401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(buena ? { access_token: 'x', expires_in: 86400 } : { error: 'invalid_client' }));
    });
  });
  await new Promise((r) => osu.listen(0, '127.0.0.1', r));
  tosu = await tosuDeMentira({});
  tosu.callar(true); // osu! cerrado: tosu no manda nada
  g = await arrancarGrabador({ carpeta: `${tmp.carpeta}/con-tosu`,
    proyecto: { versiones: `http://127.0.0.1:${osu.address().port}/versiones`, donaciones: 'https://example.com/donar' }, entorno: { OSU_MOD_TOSU: tosu.direccion, OSU_MOD_API: `http://127.0.0.1:${osu.address().port}` } });
  sinTosu = await arrancarGrabador({ carpeta: `${tmp.carpeta}/sin-tosu` });
  if (sinNavegador) return;
  nav = await abrirNavegador(tmp.carpeta, '680,860');
  await nav.antesDeCadaPagina(COMO_EL_PROGRAMA);
});

after(() => {
  nav?.cerrar();
  g?.cerrar();
  sinTosu?.cerrar();
  tosu?.cerrar();
  osu?.close();
  osu?.closeAllConnections();
  tmp.borrar();
});

const estado = async (grabador) => (await fetch(`${grabador.url}/estado`)).json();
const resumen = () => nav.evaluar(`document.getElementById('resumen-titulo').textContent`);
const visible = (selector) => nav.evaluar(`(() => { const e = document.querySelector(${JSON.stringify(selector)});
  return Boolean(e && e.offsetParent !== null); })()`);
const filaVisible = (titulo) => nav.evaluar(`[...document.querySelectorAll('.fila')]
  .some((f) => f.offsetParent !== null && f.querySelector('.titulo')?.textContent === ${JSON.stringify(titulo)})`);

test('/estado: qué juego está abierto (null si tosu no manda nada)', async () => {
  assert.ok(await esperarA(async () => (await estado(g)).tosu));
  assert.equal((await estado(g)).juego, null);
  tosu.poner({ ...partidaEnVivo({ cliente: 'stable' }), state: { name: 'selectPlay' } });
  tosu.callar(false);
  assert.ok(await esperarA(async () => (await estado(g)).juego === 'stable'));
  // Al cerrar osu!, tosu deja de mandar: a los 5 s vuelve a "sin juego".
  tosu.callar(true);
  assert.ok(await esperarA(async () => (await estado(g)).juego === null, 8000, 250));
});

// Lo que manda el programa de Windows cada segundo (Configuracion.cs: EnviarEstado).
const delPrograma = (cambios = {}) => nav.evaluar(`delPrograma(${JSON.stringify({ tipo: 'estado', marcador: '—', demo: false,
  tosu: { estado: 'abierto', detalle: '', version: '4.27.0', carpeta: 'C:\\\\GhostBoard\\\\tosu' }, ...cambios })})`);
const detalle = () => nav.evaluar(`document.getElementById('resumen-detalle').textContent`);
const textoDe = (titulo) => nav.evaluar(`[...document.querySelectorAll('.fila')]
  .find((f) => f.querySelector('.titulo').textContent === ${JSON.stringify(titulo)})?.querySelector('.sub').textContent`);

test('la primera vez: «Preparando»; si la descarga de tosu falla, se dice y se puede reintentar', { skip: sinNavegador }, async () => {
  await nav.abrir(`${sinTosu.url}/configuracion/`);
  assert.ok(await esperarA(() => nav.evaluar(`typeof window.delPrograma === 'function' && Boolean(document.querySelector('.fila'))`)));
  const falta = { estado: 'falta', detalle: '', version: null, carpeta: 'C:\\\\x' };
  await delPrograma({ tosu: falta, preparando: 'Descargando tosu: 40 % de 46 MB', version: '0.1.0' });
  assert.ok(await esperarA(async () => (await resumen()) === 'Preparando (solo la primera vez)'), `dice «${await resumen()}»`);
  assert.equal(await detalle(), 'Descargando tosu: 40 % de 46 MB');
  assert.equal(await nav.evaluar(`document.getElementById('version').textContent`), 'versión 0.1.0');
  await delPrograma({ tosu: falta, fallo: 'No se pudo descargar (sin conexión).' });
  assert.ok(await esperarA(async () => (await resumen()) === 'Falta tosu'), `dice «${await resumen()}»`);
  assert.match(await detalle(), /No se pudo descargar/);
  assert.equal(await visible('#boton-tosu'), true);
  await nav.evaluar(`document.getElementById('boton-tosu').click()`);
  assert.deepEqual(await nav.evaluar(`alPrograma.filter((m) => m.tipo === 'reintentarTosu')`), [{ tipo: 'reintentarTosu' }]);
});

test('resumen: tosu descargado pero que no arranca «no funciona» (no «Conectando…»)', { skip: sinNavegador }, async () => {
  // tosu se niega a arrancar en OneDrive y se queda esperando: el programa lo dice.
  await delPrograma({ tosu: { estado: 'fallo', detalle: 'no arranca en su carpeta: está en OneDrive', version: null, carpeta: 'C:\\\\x' } });
  assert.ok(await esperarA(async () => (await resumen()) === 'tosu no funciona'), `dice «${await resumen()}»`);
  assert.match(await detalle(), /OneDrive/);
  assert.equal(await visible('#boton-tosu'), true);
});

test('resumen: «Abre osu!» y luego «Listo · osu! stable»', { skip: sinNavegador }, async () => {
  await nav.abrir(`${g.url}/configuracion/`);
  assert.ok(await esperarA(async () => (await resumen()) === 'Abre osu!'), `dice «${await resumen()}»`);
  tosu.callar(false);
  assert.ok(await esperarA(async () => (await resumen()) === 'Listo · osu! stable'), `dice «${await resumen()}»`);
  assert.equal(await visible('#boton-tosu'), false);
  // La demo: un botón en el resumen (dentro del programa).
  await nav.evaluar(`document.getElementById('boton-demo').click()`);
  assert.deepEqual(await nav.evaluar(`alPrograma.filter((m) => m.tipo === 'demo')`), [{ tipo: 'demo', activo: true }]);
});

test('resumen: tosu atascado con lazer (no dice «Listo»), y si GhostBoard lo reabre solo', { skip: sinNavegador }, async () => {
  const atascado = { ...partidaEnVivo({ cliente: 'lazer', checksum: 'a'.repeat(32), canciones: '' }), state: { name: 'selectPlay' } };
  tosu.poner(atascado);
  assert.ok(await esperarA(async () => (await resumen()) === 'tosu no terminó de leer osu!lazer', 12000), `dice «${await resumen()}»`);
  await delPrograma();
  assert.match(await detalle(), /GhostBoard lo vuelve a abrir solo/);
  await delPrograma({ tosu: { estado: 'aparte', detalle: '', version: null, carpeta: '' } });
  assert.match(await detalle(), /si lo abriste aparte/);
  await delPrograma();
  tosu.poner({ ...partidaEnVivo({ cliente: 'stable' }), state: { name: 'selectPlay' } });
  assert.ok(await esperarA(async () => (await resumen()) === 'Listo · osu! stable'), `dice «${await resumen()}»`);
});

test('resumen: con «Encima del juego» apagado, dice que no se dibuja encima del juego', { skip: sinNavegador }, async () => {
  // (2026-12-17: lo había apagado para probar OBS y al jugar «no se ve el marcador», con un resumen que decía que todo estaba bien.)
  const cambiar = (cambios) => fetch(`${g.url}/ajustes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cambios) });
  assert.equal(await resumen(), 'Listo · osu! stable');
  assert.doesNotMatch(await detalle(), /No se dibuja encima del juego/);
  await cambiar({ encimaDelJuego: false });
  assert.ok(await esperarA(async () => /No se dibuja encima del juego/.test(await detalle()), 8000), `dice «${await detalle()}»`);
  assert.equal(await resumen(), 'Listo · osu! stable'); // (sigue «Listo»: puede que solo quiera OBS)
  await cambiar({ encimaDelJuego: true });
  assert.ok(await esperarA(async () => !/No se dibuja encima del juego/.test(await detalle()), 8000), `dice «${await detalle()}»`);
});

test('resumen: el importador no puede leer la base de lazer (lazer se actualizó)', { skip: sinNavegador || (process.platform === 'win32' && 'el importador de mentira es un script') }, async () => {
  // 2026-12-17: lazer cambió el formato de su base y el importador la leía vacía sin avisar: el
  // marcador salía sin fantasmas y en otro lugar, y la configuración decía que todo estaba bien.
  // Un importador de mentira que contesta como el de verdad en ese caso (LectorLazer.cs).
  const roto = join(tmp.carpeta, 'importador.exe');
  writeFileSync(roto, `#!${process.execPath}\nprocess.stderr.write('LAZER_ILEGIBLE nueva: la base de datos de lazer es de una versión más nueva\\n');\nprocess.exit(3);\n`);
  chmodSync(roto, 0o755);
  const lazer = join(tmp.carpeta, 'lazer-nuevo'); // (el grabador solo lo llama si hay una base de lazer)
  mkdirSync(lazer);
  writeFileSync(join(lazer, 'client.realm'), '');
  const conRoto = await arrancarGrabador({ carpeta: `${tmp.carpeta}/importador-roto`,
    entorno: { OSU_MOD_TOSU: tosu.direccion, OSU_MOD_IMPORTAR: '1', OSU_MOD_IMPORTADOR: roto, OSU_MOD_LAZER: lazer } });
  try {
    // (lo intenta al arrancar, para leer la skin)
    assert.ok(await esperarA(async () => (await estado(conRoto)).lazerIlegible === 'nueva'), JSON.stringify(await estado(conRoto)));
    tosu.poner({ ...partidaEnVivo({ cliente: 'lazer', checksum: 'b'.repeat(32) }), state: { name: 'selectPlay' } });
    tosu.callar(false);
    await nav.abrir(`${conRoto.url}/configuracion/`);
    assert.ok(await esperarA(async () => (await resumen()) === 'GhostBoard no puede leer los datos de osu!lazer', 12000), `dice «${await resumen()}»`);
    assert.match(await detalle(), /osu!lazer se actualizó.*Hace falta actualizar GhostBoard/);
    // Con stable no importa: «Listo».
    tosu.poner({ ...partidaEnVivo({ cliente: 'stable' }), state: { name: 'selectPlay' } });
    assert.ok(await esperarA(async () => (await resumen()) === 'Listo · osu! stable', 12000), `dice «${await resumen()}»`);
  } finally {
    conRoto.cerrar();
  }
});

const pagina = (nombre) => nav.evaluar(`document.querySelector('#pestanas [data-pagina="${nombre}"]').click()`);

test('cuatro páginas con pestañas; se recuerda la última', { skip: sinNavegador }, async () => {
  await nav.abrir(`${g.url}/configuracion/`);
  await nav.evaluar(`localStorage.clear()`);
  await nav.abrir(`${g.url}/configuracion/`);
  // La primera vez, General: contra quién compites y el top en línea.
  assert.ok(await esperarA(() => filaVisible('Partidas anteriores')));
  for (const titulo of ['Cuántas tuyas', 'Mostrar en la pantalla de resultados', 'Competir con el top del mapa']) {
    assert.equal(await filaVisible(titulo), true, titulo);
  }
  assert.equal(await filaVisible('Encima del juego'), false);
  assert.equal(await filaVisible('Escribe tu clave'), false); // solo al activar la descarga

  await pagina('juego');
  for (const titulo of ['Encima del juego', 'Posición', 'Aspecto del marcador', 'osu!mania']) {
    assert.equal(await filaVisible(titulo), true, titulo);
  }
  assert.equal(await filaVisible('Partidas anteriores'), false);

  await pagina('stream');
  for (const titulo of ['Agregarlo a OBS', 'Vista previa para OBS', 'Ventana para stream']) { // (la ventana: solo en el programa)
    assert.equal(await filaVisible(titulo), true, titulo);
  }

  await pagina('avanzado');
  assert.equal(await filaVisible('Marcador'), true); // Estado → Marcador (dice por qué se ve o no)
  assert.equal(await filaVisible('Partidas con otros mods'), true);
  assert.equal(await nav.evaluar(`document.querySelector('#pestanas [data-pagina="avanzado"]').getAttribute('aria-selected')`), 'true');

  // Al volver a abrir la configuración, sigue en Avanzado.
  await nav.abrir(`${g.url}/configuracion/`);
  assert.ok(await esperarA(() => filaVisible('Marcador')));
  assert.equal(await filaVisible('Partidas anteriores'), false);
});

test('las opciones aparecen recién cuando se leyeron los ajustes (aunque tarden)', { skip: sinNavegador }, async () => {
  await nav.antesDeCadaPagina(`if (location.search === '?lento') {
    const pedir = window.fetch;
    window.fetch = async (...a) => { if (String(a[0]).startsWith('/ajustes')) await new Promise((r) => setTimeout(r, 1500)); return pedir(...a); };
  }`);
  await nav.abrir(`${g.url}/configuracion/?lento`);
  assert.ok(await esperarA(() => nav.evaluar(`document.readyState === 'complete' && typeof delPrograma === 'function'`)));
  await delPrograma(); // (el programa manda su estado aunque la página no esté lista: sin errores)
  assert.equal(await nav.evaluar(`document.querySelectorAll('.fila').length`), 0);
  const hayFilas = () => esperarA(() => nav.evaluar(`document.querySelectorAll('.fila').length > 0`));
  assert.ok(await hayFilas());
  await pagina('general');
  assert.equal(await filaVisible('Partidas anteriores'), true);
  assert.equal(await filaVisible('Escribe tu clave'), false); // ya con los ajustes aplicados

  // Cambiar algo mientras la página relee los ajustes (cada 3 s; aquí tarda 1,5 s): no se pierde.
  for (const valor of ['nombre', 'fecha', 'nombre', 'fecha', 'nombre']) {
    await pagina('juego');
    await elegir('Nombre de tus partidas anteriores', valor);
    assert.ok(await esperarA(async () => (await guardados()).etiquetaFantasma === valor), valor);
    assert.equal(await nav.evaluar(`document.querySelector('[aria-label="Nombre de tus partidas anteriores"]').value`), valor);
  }
  await elegir('Nombre de tus partidas anteriores', 'fecha');
  assert.ok(await esperarA(async () => (await guardados()).etiquetaFantasma === 'fecha'));
  await nav.abrir(`${g.url}/configuracion/`);
  assert.ok(await hayFilas());
});

test('activar la descarga en línea muestra los pasos y la clave', { skip: sinNavegador }, async () => {
  await pagina('general');
  await nav.evaluar(`document.querySelector('[aria-label="Competir con el top del mapa"]').click()`);
  assert.ok(await esperarA(() => filaVisible('Escribe tu clave')));
  assert.equal(await filaVisible('Cómo sacar la clave (un minuto)'), true);
  assert.equal(await filaVisible('Cuántas descargar por mapa'), true);
  // Y quedó guardado.
  assert.ok(await esperarA(async () => (await (await fetch(`${g.url}/ajustes`)).json()).enLinea === true));
});

const elegir = (titulo, valor) => nav.evaluar(`(() => { const s = document.querySelector('[aria-label="${titulo}"]');
  s.value = ${JSON.stringify(valor)}; s.dispatchEvent(new Event('change')); })()`);
const guardados = async () => (await fetch(`${g.url}/ajustes?completos=1`)).json();

test('aspecto: una opción para los dos juegos; lo de expandir solo con el de lazer', { skip: sinNavegador }, async () => {
  await pagina('juego');
  assert.equal(await nav.evaluar(`document.querySelector('[aria-label="Aspecto del marcador"]').value`), 'automatico');
  assert.equal(await filaVisible('…en la pausa'), true); // de fábrica, los cuatro modos se contraen como la skin
  await elegir('Aspecto del marcador', 'stable');
  assert.ok(await esperarA(async () => (await guardados()).estiloEnLazer === 'stable'));
  assert.equal((await guardados()).estiloEnStable, 'stable');
  assert.equal(await filaVisible('osu!mania'), false, 'el de stable no se contrae');
  assert.equal(await filaVisible('…en la pausa'), false);
  await elegir('Aspecto del marcador', 'lazer');
  assert.ok(await esperarA(async () => (await guardados()).estiloEnStable === 'lazer'));
  assert.equal(await filaVisible('Fotos de los jugadores en el aspecto de stable'), false);
  await elegir('Aspecto del marcador', 'automatico');
  assert.ok(await esperarA(async () => (await guardados()).estiloEnStable === 'stable' && (await guardados()).estiloEnLazer === 'lazer'));
  // Los tres interruptores: dicen a qué modos afectan, y se van si ninguno se contrae.
  await elegir('osu!', 'expandidas');
  assert.match(await textoDe('Mientras juegas está contraído, y se expande…'), /ahora: osu!taiko, osu!catch, osu!mania\./);
  for (const modo of ['osu!taiko', 'osu!catch', 'osu!mania']) await elegir(modo, 'contraidas');
  assert.equal(await filaVisible('…en la pausa'), false);
  for (const modo of ['osu!', 'osu!taiko', 'osu!catch', 'osu!mania']) await elegir(modo, 'lazer');
  assert.equal(await filaVisible('…en la pausa'), true);
  assert.ok(await esperarA(async () => (await guardados()).entradasPorModo.mania === 'lazer'));
});

test('el ejemplo: el resumen lo dice, y se quita solo al jugar de verdad', { skip: sinNavegador }, async () => {
  await delPrograma({ demo: true });
  assert.equal(await resumen(), 'Mostrando un ejemplo');
  // Dice con qué aspecto se ve, y con los botones se ve el otro (sin tocar los ajustes).
  const puesto = () => nav.evaluar(`document.querySelector('#aspecto-demo [aria-pressed=true]').dataset.como`);
  assert.equal(await visible('#aspecto-demo'), true);
  assert.equal(await puesto(), 'stable');
  assert.doesNotMatch(await detalle(), /Al jugar/);
  await nav.evaluar(`alPrograma.length = 0; document.querySelector('#aspecto-demo [data-como=lazer]').click()`);
  assert.deepEqual(await nav.evaluar('alPrograma'), [{ tipo: 'demo', activo: true, como: 'lazer' }]);
  await delPrograma({ demo: true, demoComo: 'lazer' });
  assert.equal(await puesto(), 'lazer');
  assert.match(await detalle(), /aspecto de osu!lazer[^]*Al jugar en osu! stable verás el de osu! stable/);
  await nav.evaluar('alPrograma.length = 0');
  tosu.poner(partidaEnVivo({ cliente: 'stable', checksum: 'b'.repeat(32), notas: 5 }));
  assert.ok(await esperarA(() => nav.evaluar(`alPrograma.some((m) => m.tipo === 'demo' && m.activo === false)`)));
  tosu.poner({ ...partidaEnVivo({ cliente: 'stable', checksum: 'b'.repeat(32) }), state: { name: 'selectPlay' } });
  await delPrograma();
  assert.equal(await visible('#aspecto-demo'), false);
});

test('estado: tosu descargado y funcionando, y los juegos detectados', { skip: sinNavegador }, async () => {
  await pagina('avanzado');
  await delPrograma();
  assert.ok(await esperarA(async () => /^Descargado y funcionando \(versión 4\.27\.0\)/.test(await textoDe('tosu (el programa que lee osu!)'))),
    await textoDe('tosu (el programa que lee osu!)'));
  // (En las pruebas no hay ningún juego instalado; el detalle de cada uno, en grabador.test.mjs.)
  assert.match(await textoDe('osu! stable'), /No se detectó/);
  assert.match(await textoDe('osu!lazer'), /No se detectó/);
});

// Pulsar una tecla en el botón de la tecla (primero se hace clic en él).
const pulsar = (code, key, extra = {}) => nav.evaluar(`(() => {
  const b = document.querySelector('[aria-label="Tecla para ocultarlo y mostrarlo"]'); b.click();
  b.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ code, key, bubbles: true, ...extra })}));
  return b.textContent; })()`);

test('tecla para ocultar: se elige pulsándola; solo teclas que no estorban para jugar', { skip: sinNavegador }, async () => {
  await pagina('juego');
  const titulo = 'Tecla para ocultarlo y mostrarlo';
  assert.equal(await nav.evaluar(`document.querySelector('[aria-label="${titulo}"]').textContent`), 'Elegir tecla');
  await pulsar('KeyZ', 'z'); // una letra sola se usa para jugar
  assert.match(await textoDe(titulo), /agrega Ctrl o Alt/);
  await pulsar('Space', ' ');
  assert.match(await textoDe(titulo), /no se puede usar/);
  assert.equal(await pulsar('Digit5', '5', { ctrlKey: true, altKey: true }), 'Ctrl + Alt + 5');
  assert.ok(await esperarA(async () => (await guardados()).atajoOcultar === 'Ctrl+Alt+D5'));
  assert.equal(await pulsar('F9', 'F9'), 'F9');
  assert.ok(await esperarA(async () => (await guardados()).atajoOcultar === 'F9'));
  // Con el marcador oculto, el resumen dice cómo volver a mostrarlo.
  tosu.poner({ ...partidaEnVivo({ cliente: 'stable', checksum: 'b'.repeat(32) }), state: { name: 'selectPlay' } });
  await delPrograma({ ocultoConAtajo: true });
  assert.ok(await esperarA(async () => (await resumen()) === 'Marcador oculto con tu tecla'), await resumen());
  assert.match(await detalle(), /Pulsa F9 otra vez/);
  await delPrograma();
  await nav.evaluar(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Quitar').click()`);
  assert.ok(await esperarA(async () => (await guardados()).atajoOcultar === ''));
});

// La fila «Cuántas de otros jugadores»: ¿bloqueada?, y qué dice.
const otros = () => nav.evaluar(`(() => { const n = document.querySelector('[aria-label="Cuántas de otros jugadores"]');
  return { bloqueada: n.disabled, texto: n.closest('.fila').querySelector('.sub').textContent }; })()`);
const escribirClave = (id, secreto) => nav.evaluar(`(() => {
  document.querySelector('[aria-label="ID de cliente"]').value = ${JSON.stringify(id)};
  document.querySelector('[aria-label="Secreto de cliente"]').value = ${JSON.stringify(secreto)};
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Guardar y probar').click(); })()`);

test('la clave: un solo botón que guarda y prueba; sin clave, «otros jugadores» está bloqueado', { skip: sinNavegador }, async () => {
  await pagina('general');
  assert.equal((await otros()).bloqueada, true);
  assert.match((await otros()).texto, /Top en línea/);
  // Falta uno: no se guarda nada y lo dice.
  await escribirClave('12345', '');
  assert.ok(await esperarA(async () => /Faltan datos/.test(await textoDe('Tu clave'))), await textoDe('Tu clave'));
  assert.deepEqual(await (await fetch(`${g.url}/credenciales`)).json(), { id: false, secreto: false, comprobada: null });
  // Una que osu! rechaza: se dice, y sigue bloqueado.
  await escribirClave('12345', 'mala');
  assert.ok(await esperarA(async () => /no la acepta/.test(await textoDe('Tu clave'))), await textoDe('Tu clave'));
  assert.equal((await otros()).bloqueada, true);
  assert.equal(await filaVisible('Escribe tu clave'), true);
  // Una buena: se desbloquea, y el formulario (vacío) se va.
  await escribirClave('12345', 'buena');
  assert.ok(await esperarA(async () => /comprobada/.test(await textoDe('Tu clave'))), await textoDe('Tu clave'));
  assert.equal((await otros()).bloqueada, false);
  assert.equal(await filaVisible('Escribe tu clave'), false);
  assert.equal(await nav.evaluar(`document.querySelector('[aria-label="Secreto de cliente"]').value`), '');
  // Sin escribir nada más, el resultado se queda (antes a los 15 s decía «desactivado»).
  assert.match((await (await fetch(`${g.url}/estado`)).json()).enLinea, /^(Listo|Último mapa)/);
  // Borrarla: otra vez bloqueado.
  await nav.evaluar(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Borrar').click()`);
  assert.ok(await esperarA(async () => (await otros()).bloqueada));
  assert.equal(await filaVisible('Escribe tu clave'), true);
});

test('idioma: se elige arriba, la página se vuelve a cargar traducida, y vuelve al español', { skip: sinNavegador }, async () => {
  const idioma = () => nav.evaluar('document.documentElement.lang');
  const pestana = () => nav.evaluar(`document.querySelector('#pestanas [data-pagina="juego"]')?.textContent`);
  assert.equal(await nav.evaluar(`document.getElementById('idioma').value`), 'auto');
  for (const [elegido, lang, texto] of [['en', 'en', 'In game'], ['ja', 'ja', 'ゲーム内'], ['zh', 'zh-Hans', '游戏内']]) {
    await nav.evaluar(`(() => { const s = document.getElementById('idioma'); s.value = '${elegido}'; s.dispatchEvent(new Event('change')); })()`);
    assert.ok(await esperarA(async () => (await idioma()) === lang && (await pestana()) === texto), `${elegido}: «${await pestana()}»`);
    assert.equal((await guardados()).idiomaPrograma, elegido);
    assert.equal(await nav.evaluar('alPrograma.length > 0'), true); // (el programa se entera al recargar)
    // Nada quedó en español (los textos con acentos o «comillas» españolas se notan).
    await esperarA(() => nav.evaluar(`document.getElementById('idioma').value === '${elegido}'`));
    const enEspanol = await nav.evaluar(`[...document.querySelectorAll('h1, h2, p, .titulo, .sub, button, option, #resumen-detalle')]
      .map((e) => e.textContent).filter((t) => t !== 'Español' && /[áíóúñ¿«]|\\b(que|los|las|para|tus)\\b/.test(t))`);
    assert.deepEqual(enEspanol, [], elegido);
  }
  // Los textos del grabador, también.
  assert.match((await (await fetch(`${g.url}/estado`)).json()).enLinea, /[\u4e00-\u9fff]/);
  await nav.evaluar(`(() => { const s = document.getElementById('idioma'); s.value = 'auto'; s.dispatchEvent(new Event('change')); })()`);
  assert.ok(await esperarA(async () => (await pestana()) === 'En el juego'));
});

test('versión nueva: avisa; «Más tarde», «Saltar» y «No volver a avisar» la quitan, y se puede volver a activar', { skip: sinNavegador }, async () => {
  const ajustesDe = async () => (await fetch(`${g.url}/ajustes?completos=1`)).json();
  const abrirYVer = async () => {
    await nav.abrir(`${g.url}/configuracion/`);
    return esperarA(() => visible('#aviso-version'), 2500);
  };
  const volver = (cambios) => fetch(`${g.url}/ajustes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cambios) });
  const pulsar = (id) => nav.evaluar(`document.getElementById('${id}').click()`);

  assert.ok(await abrirYVer());
  assert.equal(await nav.evaluar(`document.getElementById('aviso-version-titulo').textContent`), 'Hay una versión nueva: 99.1.0');
  assert.equal(await nav.evaluar(`document.getElementById('version-descargar').href`), 'https://github.com/prueba/prueba/releases/latest');

  await pulsar('version-luego');
  assert.equal(await visible('#aviso-version'), false);
  assert.ok(await esperarA(async () => (await ajustesDe()).recordarVersion > Date.now() + 2 * 24 * 3600 * 1000));
  assert.ok(!(await abrirYVer()), 'al abrir de nuevo, sigue callado');

  await volver({ recordarVersion: 0 });
  assert.ok(await abrirYVer(), 'pasados los días, vuelve a avisar');
  await pulsar('version-saltar');
  assert.ok(await esperarA(async () => (await ajustesDe()).versionSaltada === '99.1.0'));
  assert.ok(!(await abrirYVer()));

  await volver({ versionSaltada: '' });
  assert.ok(await abrirYVer());
  await pulsar('version-nunca');
  assert.ok(await esperarA(async () => (await ajustesDe()).avisarVersionNueva === false));
  assert.ok(!(await abrirYVer()));

  // El interruptor de Avanzado lo vuelve a activar.
  await pagina('avanzado');
  await nav.evaluar(`document.querySelector('input[aria-label="Avisar cuando haya una versión nueva"]').click()`);
  assert.ok(await esperarA(() => visible('#aviso-version')));
  await pagina('general');
});

test('donar: un botón chico arriba si hay enlace; si no, nada', { skip: sinNavegador }, async () => {
  assert.equal(await visible('#donar'), true);
  assert.equal(await nav.evaluar(`document.getElementById('donar').href`), 'https://example.com/donar');
  assert.deepEqual(await (await fetch(`${sinTosu.url}/donaciones`)).json(), { enlace: null });
});

// El programa de Linux muestra la misma página (con WebKitGTK): se hablan por otro puente, sin la
// tecla de Windows (en Wayland un programa no puede mirar el teclado: se usa un atajo del escritorio)
// ni el botón de descargar tosu (en Linux el programa no lo baja).
test('dentro del programa de Linux: el puente de WebKit, la tecla y tosu', { skip: sinNavegador }, async () => {
  const linux = await abrirNavegador(`${tmp.carpeta}/linux`, '680,860');
  try {
    await linux.antesDeCadaPagina(COMO_EL_PROGRAMA_DE_LINUX);
    await linux.abrir(`${sinTosu.url}/configuracion/`); // (sin tosu: así el resumen habla de tosu)
    // La página avisa que terminó de cargar, por el puente de Linux.
    assert.ok(await esperarA(() => linux.evaluar(`window.alPrograma.some((m) => m.tipo === 'lista')`)));
    assert.equal(await linux.evaluar(`Boolean(window.chrome?.webview)`), false);
    // Lo que manda el programa llega: tosu que no está en su carpeta, sin el botón de descargarlo.
    await linux.evaluar(`delPrograma(${JSON.stringify({ tipo: 'estado', marcador: 'Encima del juego: prueba', demo: false,
      tosu: { estado: 'fallo', detalle: 'no está en /no/existe/tosu', version: null, carpeta: null } })})`);
    assert.ok(await esperarA(async () => (await linux.evaluar(`document.getElementById('resumen-titulo').textContent`)) === 'tosu no funciona'));
    assert.equal(await linux.evaluar(`document.getElementById('boton-tosu').hidden`), true);
    // En el juego: las opciones del programa (encima del juego) sí; la tecla, como atajo del escritorio.
    await linux.evaluar(`document.querySelector('#pestanas [data-pagina="juego"]').click()`);
    const filas = await linux.evaluar(`[...document.querySelectorAll('.fila')].filter((f) => f.offsetParent !== null)
      .map((f) => [f.querySelector('.titulo')?.textContent, f.querySelector('.sub')?.textContent || ''])`);
    assert.ok(filas.some(([t]) => t === 'Encima del juego'), JSON.stringify(filas));
    const tecla = filas.filter(([t]) => t === 'Tecla para ocultarlo y mostrarlo');
    assert.equal(tecla.length, 1);
    assert.match(tecla[0][1], /--alternar/);
    assert.equal(await linux.evaluar(`Boolean(document.querySelector('[aria-label="Tecla para ocultarlo y mostrarlo"]')?.offsetParent)`), false);
    // Un pedido al programa: el ejemplo.
    await linux.evaluar(`document.getElementById('boton-demo').click()`);
    assert.ok(await esperarA(() => linux.evaluar(`window.alPrograma.some((m) => m.tipo === 'demo' && m.activo === true)`)));
  } finally {
    linux.cerrar();
  }
});

test('Linux: lo que deja hacer cada escritorio (GNOME sin capa, uno que no dice dónde está osu!, Hyprland)', { skip: sinNavegador }, async () => {
  // (2026-12-17: que funcione en cualquier escritorio, no solo en Hyprland. Ver ventana/escritorio.py.)
  const linux = await abrirNavegador(`${tmp.carpeta}/linux-escritorios`, '680,860');
  try {
    tosu.callar(false);
    tosu.poner({ ...partidaEnVivo({ cliente: 'stable' }), state: { name: 'selectPlay' } });
    await linux.antesDeCadaPagina(COMO_EL_PROGRAMA_DE_LINUX);
    await linux.abrir(`${g.url}/configuracion/`);
    assert.ok(await esperarA(() => linux.evaluar(`window.alPrograma.some((m) => m.tipo === 'lista')`)));
    await linux.evaluar(`document.querySelector('#pestanas [data-pagina="juego"]').click()`);
    const enviar = (escritorio) => linux.evaluar(`delPrograma(${JSON.stringify({ tipo: 'estado', marcador: '—', demo: false,
      tosu: { estado: 'abierto', detalle: '', version: null, carpeta: null }, escritorio })})`);
    const filas = () => linux.evaluar(`[...document.querySelectorAll('.fila')].filter((f) => f.offsetParent !== null)
      .map((f) => [f.querySelector('.titulo')?.textContent, f.querySelector('.sub')?.textContent || '', Boolean(f.querySelector('[role="switch"], input[type="checkbox"]'))])`);
    const fila = async (titulo) => (await filas()).filter(([t]) => t === titulo);

    // GNOME: no se puede dibujar encima. Ni el interruptor ni "Solo sobre osu!" ni la tecla: un texto que lo explica.
    await enviar({ nombre: 'GNOME', capa: false, foco: false });
    assert.ok(await esperarA(async () => (await fila('Encima del juego')).some(([, sub]) => /En GNOME no se puede dibujar/.test(sub))),
      JSON.stringify(await filas()));
    assert.equal((await fila('Encima del juego')).length, 1, 'solo el texto, sin el interruptor');
    assert.equal((await fila('Solo sobre osu!')).length, 0);
    assert.equal((await fila('Tecla para ocultarlo y mostrarlo')).length, 0);
    assert.ok(await esperarA(async () => /En GNOME no se puede dibujar encima del juego/.test(
      await linux.evaluar(`document.getElementById('resumen-detalle').textContent`))), 'el resumen también lo dice');

    // Un escritorio con capa que no dice dónde está osu! (y sin nombre): "Solo sobre osu!" se explica.
    await enviar({ nombre: '', capa: true, foco: false });
    assert.ok(await esperarA(async () => (await fila('Solo sobre osu!')).some(([, sub]) => /En tu escritorio, GhostBoard no puede saber/.test(sub))),
      JSON.stringify(await filas()));
    assert.equal((await fila('Solo sobre osu!')).length, 1, 'solo el texto, sin el interruptor');
    assert.equal((await fila('Encima del juego')).length, 1);
    assert.doesNotMatch((await fila('Encima del juego'))[0][1], /no se puede/);

    // Hyprland (o KDE, o Sway): todo, como antes.
    await enviar({ nombre: 'Hyprland', capa: true, foco: true });
    assert.ok(await esperarA(async () => /Se oculta si osu! está minimizado/.test((await fila('Solo sobre osu!'))[0]?.[1] || '')));
    assert.equal((await fila('Tecla para ocultarlo y mostrarlo')).length, 1);
    assert.doesNotMatch(await linux.evaluar(`document.getElementById('resumen-detalle').textContent`), /no se puede dibujar/);
  } finally {
    linux.cerrar();
  }
});

test('la página no tuvo errores', { skip: sinNavegador }, () => {
  assert.deepEqual(nav.errores, []);
});
