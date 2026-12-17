// "Espía" de tosu: graba en un archivo lo que tosu manda durante las partidas,
// para estudiar cómo se comporta (estados, tiempo de la canción, puntaje, teclas).
// Solo escucha a tosu; no toca el juego.
//
// Uso: node herramientas/espia-tosu.mjs [archivo-salida.jsonl]
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fecha = new Date().toISOString().replace(/[:.]/g, '-');
const salida = process.argv[2] || join(raiz, 'datos', 'espia', `${fecha}.jsonl`);
mkdirSync(dirname(salida), { recursive: true });

const inicio = Date.now();
const anotar = (canal, datos) =>
  appendFileSync(salida, JSON.stringify({ ms: Date.now() - inicio, canal, ...datos }) + '\n');

// Solo los campos que nos interesan (tosu manda muchísimo más).
// (Incluye todo lo que usa el marcador, para poder repetir una grabación en él.)
const FILTROS_V2 = [
  'state',
  'client',
  'game',
  { field: 'profile', keys: ['id', 'name'] },
  { field: 'beatmap', keys: ['checksum', 'id', 'title', 'version', 'time', 'mode', 'isBreak'] },
  { field: 'play', keys: ['playerName', 'mode', 'score', 'accuracy', 'combo', 'failed', 'mods', 'hits', 'healthBar'] },
  { field: 'resultsScreen', keys: ['scoreId', 'playerName', 'score', 'accuracy', 'maxCombo', 'mods', 'createdAt'] },
];

function escuchar(ruta, filtros, alRecibir) {
  const socket = new WebSocket(`ws://127.0.0.1:24050${ruta}`);
  socket.onopen = () => {
    socket.send(`applyFilters:${JSON.stringify(filtros)}`);
    anotar('sistema', { mensaje: `conectado a ${ruta}` });
  };
  socket.onmessage = (m) => {
    try {
      alRecibir(JSON.parse(m.data));
    } catch {}
  };
  socket.onclose = () => {
    anotar('sistema', { mensaje: `desconectado de ${ruta}, reintentando` });
    setTimeout(() => escuchar(ruta, filtros, alRecibir), 2000);
  };
}

// Canal normal: guardamos el mensaje completo solo cuando cambia algo,
// excepto el tiempo en menú (para no llenar el archivo).
let anteriorV2 = '';
escuchar('/websocket/v2', FILTROS_V2, (d) => {
  const texto = JSON.stringify(d);
  if (texto === anteriorV2) return;
  anteriorV2 = texto;
  anotar('v2', d);
});

// Canal preciso: solo las teclas, y solo cuando cambian.
let anteriorTeclas = '';
escuchar('/websocket/v2/precise', ['keys'], (d) => {
  const texto = JSON.stringify(d.keys);
  if (texto === anteriorTeclas) return;
  anteriorTeclas = texto;
  anotar('teclas', { keys: d.keys });
});

console.log(`Grabando en ${salida} (Ctrl+C para parar)`);

// Estado al estilo StreamCompanion: solo ahí dice tosu si estás viendo un replay
// (status 8 = viendo un replay, 2 = jugando, 32 = resultados, 1 = menús).
let statusAntes = null;
setInterval(async () => {
  try {
    const d = await (await fetch('http://127.0.0.1:24050/json/sc')).json();
    if (d.status !== statusAntes) {
      statusAntes = d.status;
      anotar('sc', { status: d.status });
    }
  } catch {}
}, 500);
