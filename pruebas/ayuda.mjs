// Ayudas para las pruebas (pruebas/*.test.mjs). Nada de esto toca el juego, los ajustes de
// verdad ni las partidas guardadas: todo va a una carpeta temporal y a puertos libres.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Espera hasta que condicion() devuelva algo (o hasta el tiempo límite: devuelve lo último).
export async function esperarA(condicion, ms = 8000, cada = 100) {
  const fin = Date.now() + ms;
  let ultimo;
  while (Date.now() < fin) {
    ultimo = await condicion();
    if (ultimo) return ultimo;
    await esperar(cada);
  }
  return ultimo;
}

export function carpetaTemporal() {
  const carpeta = mkdtempSync(join(tmpdir(), 'osu_mod-prueba-'));
  // (En Windows el navegador suelta su perfil un momento después de cerrarse: reintenta, y si
  // aun así no se puede, la deja; es la carpeta temporal del sistema.)
  const borrar = () => {
    try {
      rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {}
  };
  return { carpeta, borrar };
}

export function puertoLibre() {
  return new Promise((resolver) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolver(port));
    });
  });
}

// Carga scripts de la página (no son módulos: dejan funciones globales) en un contexto aparte.
export function cargarScripts(...archivos) {
  const contexto = vm.createContext({ console, URLSearchParams, Intl, Date, Math, setTimeout, clearTimeout });
  for (const archivo of archivos) {
    vm.runInContext(readFileSync(join(RAIZ, 'overlays', 'marcador-fantasma', archivo), 'utf8'), contexto, { filename: archivo });
  }
  return contexto;
}

// ------------------------- partidas de ejemplo -------------------------

// Una partida guardada con `notas` notas; cada nota suma `porNota` puntos. Muestras v3 (como
// las del importador): [t, puntaje, precisión, combo, comboMáx, notas, puntaje, combo, comboMáx].
export function partida({ id, checksum, nombre, idJugador = 0, cliente = 'stable', modo = 'mania', notas = 100,
  porNota = 1000, mods = '', multiplicador, velocidad = 1, guardado, fecha = '2026-11-20T12:00:00Z', origen = 'replay-stable' }) {
  const muestras = [];
  for (let i = 1; i <= notas; i++) muestras.push([1000 + i * 100, i * porNota, 100, i, i, i, i * porNota, i, i]);
  const total = notas * porNota;
  return {
    version: 3, id, origen, cliente, modo, checksum, fecha,
    mapa: { id: 1, artista: 'Artista', titulo: `Mapa ${checksum.slice(0, 4)}`, dificultad: 'Normal' },
    jugador: { id: idJugador, nombre },
    mods: { nombre: mods, velocidad, ...(multiplicador ? { multiplicador } : {}) },
    fallo: false,
    final: { puntaje: total, precision: 100, comboMaximo: notas },
    lazer: guardado ? { puntaje: guardado, precision: 100, comboMaximo: notas, deStable: cliente === 'stable' } : null,
    muestras,
  };
}

export function guardarPartidas(carpetaDatos, partidas) {
  for (const p of partidas) {
    const carpeta = join(carpetaDatos, p.checksum);
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(join(carpeta, `${p.id}.json`), JSON.stringify(p));
  }
}

// ------------------------------ grabador ------------------------------

// Arranca servicios/grabador.mjs en un puerto libre, con carpetas y ajustes de prueba, sin
// importador y sin tosu (apunta a un puerto donde no hay nada).
export async function arrancarGrabador({ carpeta, ajustes = {}, entorno = {}, proyecto = {} }) {
  const puerto = await puertoLibre();
  const datos = join(carpeta, 'partidas');
  mkdirSync(datos, { recursive: true });
  const archivoAjustes = join(carpeta, 'ajustes.json');
  writeFileSync(archivoAjustes, JSON.stringify(ajustes));
  // Sin preguntarle a GitHub por versiones nuevas (servicios/actualizacion.mjs), salvo a uno de mentira.
  const archivoProyecto = join(carpeta, 'proyecto.json');
  writeFileSync(archivoProyecto, JSON.stringify({ repositorio: 'prueba/prueba', donaciones: '',
    versiones: `http://127.0.0.1:${await puertoLibre()}/`, ...proyecto }));
  const proceso = spawn(process.execPath, [join(RAIZ, 'servicios', 'grabador.mjs')], {
    cwd: RAIZ,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      OSU_MOD_PUERTO: String(puerto),
      OSU_MOD_DATOS: datos,
      OSU_MOD_EN_LINEA: join(carpeta, 'en-linea'),
      OSU_MOD_AJUSTES: archivoAjustes,
      OSU_MOD_CREDENCIALES: join(carpeta, 'credenciales.json'),
      OSU_MOD_PROYECTO: archivoProyecto,
      OSU_MOD_IMPORTAR: '0',
      OSU_MOD_LAZER: join(carpeta, 'sin-lazer'),
      OSU_MOD_STABLE: '', // sin stable instalado
      OSU_MOD_IDIOMA: 'es', // (no el de esta computadora; otro, con el ajuste idiomaPrograma)
      OSU_MOD_TOSU: `ws://127.0.0.1:${await puertoLibre()}/websocket/v2`,
      ...entorno,
    },
  });
  let salida = '';
  proceso.stdout.on('data', (t) => (salida += t));
  proceso.stderr.on('data', (t) => (salida += t));
  const url = `http://127.0.0.1:${puerto}`;
  const listo = await esperarA(async () => {
    try {
      return (await fetch(`${url}/estado`)).ok;
    } catch {
      return false;
    }
  }, 10000);
  if (!listo) {
    proceso.kill();
    throw new Error(`el grabador no arrancó:\n${salida}`);
  }
  return { url, puerto, datos, archivoAjustes, salida: () => salida, cerrar: () => proceso.kill() };
}

// ---------------------------- tosu de mentira ----------------------------

// Un tosu mínimo: GET /json/v2 (y /json/sc) y el WebSocket /websocket/v2, que manda `estado`
// cada 100 ms (como tosu). poner({...}) cambia lo que manda.
// /json/sc da `status` 2 (jugando) u 8 (viendo un replay): ponerReplay(true | false).
// callar(true): no manda nada, como tosu real con osu! cerrado.
export async function tosuDeMentira(inicial = {}) {
  let estado = inicial;
  let estadoSc = 2;
  let callado = false;
  const conexiones = new Set();
  const servidor = createServer((req, res) => {
    const ruta = req.url.split('?')[0];
    res.writeHead(ruta.startsWith('/json') ? 200 : 404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(ruta === '/json/v2' ? JSON.stringify(estado) : ruta === '/json/sc' ? JSON.stringify({ status: estadoSc }) : '{}');
  });
  servidor.on('upgrade', (req, socket) => {
    const clave = req.headers['sec-websocket-key'];
    const aceptar = createHash('sha1').update(clave + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${aceptar}\r\n\r\n`);
    socket.on('data', () => {}); // (applyFilters: se ignora, se manda todo)
    socket.on('error', () => {});
    socket.on('close', () => conexiones.delete(socket));
    conexiones.add(socket);
  });
  const marco = (texto) => {
    const datos = Buffer.from(texto);
    const largo = datos.length;
    const cabecera = largo < 126 ? Buffer.from([0x81, largo])
      : largo < 65536 ? Buffer.from([0x81, 126, largo >> 8, largo & 255])
        : Buffer.concat([Buffer.from([0x81, 127, 0, 0, 0, 0]), Buffer.from([largo >>> 24, (largo >> 16) & 255, (largo >> 8) & 255, largo & 255])]);
    return Buffer.concat([cabecera, datos]);
  };
  const temporizador = setInterval(() => {
    if (callado) return;
    const texto = marco(JSON.stringify(estado));
    for (const s of conexiones) s.write(texto);
  }, 100);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const { port } = servidor.address();
  return {
    direccion: `ws://127.0.0.1:${port}/websocket/v2`,
    poner: (nuevo) => (estado = nuevo),
    ponerReplay: (si) => (estadoSc = si ? 8 : 2),
    callar: (si) => (callado = si),
    cerrar: () => {
      clearInterval(temporizador);
      for (const s of conexiones) s.destroy();
      servidor.close();
    },
  };
}

// Lo que manda tosu durante una partida (solo lo que usa la página).
// (Al empezar un replay, tosu manda unos segundos el resultado guardado: puntaje y combo máximo
// sin notas juzgadas → `puntaje` y `comboMax`. `jugador`: quien juega, si no eres tú.)
export function partidaEnVivo({ cliente = 'stable', checksum, modo = 'mania', notas = 0, porNota = 1000, nombre = 'Yo',
  idPerfil = 0, tabla = 'local', mods = { name: '', array: [], rate: 1 }, estado = 'play', jugador = nombre,
  puntaje = notas * porNota, comboMax = notas, modoElegido = modo, canciones = 'C:\\Songs' }) {
  return {
    state: { name: estado },
    client: cliente,
    profile: { id: idPerfil, name: nombre },
    beatmap: { checksum, mode: { name: modo }, isBreak: false, time: { live: 1000 + notas * 100 + 50, firstObject: 1100, lastObject: 1000 + 1000 * 100 } },
    play: {
      playerName: jugador, mode: { name: modo }, score: puntaje, accuracy: 100,
      combo: { current: notas, max: comboMax }, hits: { 300: notas, geki: 0, katu: 0, 100: 0, 50: 0, 0: 0 }, mods,
    },
    settings: { mode: { name: modoElegido }, leaderboard: { type: { number: tabla === 'local' ? 0 : 1, name: tabla } } },
    folders: { skin: 'prueba', songs: canciones }, // canciones: '' = tosu atascado (ver grabador.mjs)
  };
}

// ------------------------------ navegador ------------------------------

// El navegador sin ventana (Edge en Windows, Brave en Linux; OSU_MOD_NAVEGADOR lo cambia),
// manejado por su protocolo de depuración. null si no está instalado.
export function rutaNavegador() {
  const ruta = process.env.OSU_MOD_NAVEGADOR ||
    (process.platform === 'win32' ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' : 'brave');
  if (process.platform === 'win32' && !existsSync(ruta)) return null;
  return ruta;
}

export async function abrirNavegador(carpeta, tamano = '1366,768') {
  const puerto = await puertoLibre();
  const proceso = spawn(rutaNavegador(), [
    '--headless=new', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${join(carpeta, 'perfil')}`,
    `--remote-debugging-port=${puerto}`, `--window-size=${tamano}`, 'about:blank',
  ], { stdio: 'ignore' });
  const version = await esperarA(async () => {
    try {
      return await (await fetch(`http://127.0.0.1:${puerto}/json/version`)).json();
    } catch {
      return null;
    }
  }, 15000, 200);
  if (!version) {
    proceso.kill();
    throw new Error('no se pudo abrir el navegador');
  }
  const pestana = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(pestana.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pendientes = new Map();
  const errores = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pendientes.has(d.id)) {
      pendientes.get(d.id)(d.result);
      pendientes.delete(d.id);
    }
    if (d.method === 'Runtime.exceptionThrown') {
      errores.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    }
  };
  const cdp = (method, params = {}) => new Promise((r) => {
    id += 1;
    pendientes.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  return {
    errores,
    abrir: (url) => cdp('Page.navigate', { url }),
    // Un script que corre antes que los de cada página que se abra (p. ej. COMO_EL_PROGRAMA).
    antesDeCadaPagina: (script) => cdp('Page.addScriptToEvaluateOnNewDocument', { source: script }),
    // Una captura PNG (para revisar a ojo); completa = también lo que queda abajo, fuera de la vista.
    captura: async (archivo, completa = false) => writeFileSync(archivo,
      Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: completa })).data, 'base64')),
    // Evalúa una expresión en la página y devuelve su valor (JSON).
    evaluar: async (expresion) => (await cdp('Runtime.evaluate', { expression: expresion, returnByValue: true, awaitPromise: true }))?.result?.value,
    cerrar: () => {
      ws.close();
      proceso.kill();
    },
  };
}

// Las entradas que se ven en el marcador (de arriba abajo): [{ nombre, puntaje, foto }].
// Sirve para los dos estilos (stable y lazer).
export const LEER_MARCADOR = `(() => {
  const stable = document.querySelector('#marcador-stable');
  const usarStable = stable && !stable.classList.contains('oculto') && stable.querySelector('.entrada-stable');
  const texto = (el) => el ? ([...el.querySelectorAll('img')].map((i) => i.alt).join('') || el.textContent) : '';
  const numero = (s) => Number(String(s).replace(/[^0-9]/g, '')) || 0;
  if (usarStable) {
    return [...stable.querySelectorAll('.entrada-stable')]
      .filter((e) => Number(e.style.opacity) > 0)
      .map((e) => ({
        y: Number((/calc\\(([-0-9.]+)/.exec(e.style.transform) || [])[1] || 0),
        nombre: texto(e.querySelector('.nombre-stable')),
        puntaje: numero(texto(e.querySelector('.puntaje-stable'))),
        foto: e.querySelector('.foto-stable')?.style.visibility === 'visible' ? e.querySelector('.foto-stable').src : '',
        tu: e.classList.contains('tu'),
      }))
      .sort((a, b) => a.y - b.y);
  }
  return [...document.querySelectorAll('#marcador .nombre')]
    .map((n) => n.closest('[style*="translateY"]'))
    .filter(Boolean)
    .map((e) => ({
      y: Number((/translateY\\(([-0-9.]+)/.exec(e.style.transform) || [])[1] || 0),
      nombre: e.querySelector('.nombre').textContent,
      puntaje: numero(e.querySelector('.puntaje').textContent),
      foto: e.querySelector('.avatar img')?.style.visibility !== 'hidden' ? e.querySelector('.avatar img')?.src || '' : '',
    }))
    .sort((a, b) => a.y - b.y);
})()`;

// La página como dentro del programa de Windows (WebView2): window.chrome.webview de mentira.
// Lo que la página le manda al programa queda en window.alPrograma; delPrograma({...}) le manda
// un mensaje como si fuera el programa.
export const COMO_EL_PROGRAMA = `(() => {
  const oyentes = [];
  window.alPrograma = [];
  window.chrome = window.chrome || {};
  window.chrome.webview = {
    postMessage: (mensaje) => window.alPrograma.push(mensaje),
    addEventListener: (tipo, funcion) => tipo === 'message' && oyentes.push(funcion),
  };
  window.delPrograma = (datos) => oyentes.forEach((f) => f({ data: datos }));
})();`;

// Como el programa de Linux (ventana/osu-mod.py, WebKitGTK): no hay window.chrome.webview sino
// window.webkit.messageHandlers.configuracion (recibe texto JSON), y el programa contesta llamando a
// window.osuModMensaje(…), que pone la página. Mismos window.alPrograma y delPrograma que arriba.
export const COMO_EL_PROGRAMA_DE_LINUX = `(() => {
  window.alPrograma = [];
  window.webkit = { messageHandlers: { configuracion: { postMessage: (texto) => window.alPrograma.push(JSON.parse(texto)) } } };
  window.delPrograma = (datos) => window.osuModMensaje(datos);
})();`;
