// Abre una página en un navegador sin ventana (tiempo real) y toma capturas en varios segundos:
// Brave en Linux, Edge en Windows (OSU_MOD_NAVEGADOR lo cambia).
// Uso: node captura.mjs <url> <carpeta-salida> <seg1,seg2,...> [ancho×alto]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [url, salida, tiemposTexto, tamano = '1920x1080'] = process.argv.slice(2);
const tiempos = tiemposTexto.split(',').map(Number);
const puerto = 9333;
mkdirSync(salida, { recursive: true });

const navegador = process.env.OSU_MOD_NAVEGADOR ||
  (process.platform === 'win32' ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' : 'brave');
const brave = spawn(navegador, [
  '--headless=new', '--no-first-run', '--hide-scrollbars',
  `--user-data-dir=${join(salida, 'perfil')}`,
  `--remote-debugging-port=${puerto}`, `--window-size=${tamano.replace(/[x×]/, ',')}`, 'about:blank',
], { stdio: 'ignore' });

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let version;
for (let i = 0; i < 50 && !version; i++) {
  try { version = await (await fetch(`http://127.0.0.1:${puerto}/json/version`)).json(); } catch { await esperar(200); }
}
const pestana = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(pestana.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));

let id = 0;
const pendientes = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pendientes.has(d.id)) { pendientes.get(d.id)(d.result); pendientes.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled') console.log('[consola]', d.params.type, d.params.args.map((a) => a.value ?? a.description).join(' '));
  if (d.method === 'Runtime.exceptionThrown') console.log('[ERROR]', d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
};
const cdp = (method, params = {}) => new Promise((r) => { id += 1; pendientes.set(id, r); ws.send(JSON.stringify({ id, method, params })); });

await cdp('Runtime.enable');
await cdp('Page.enable');
await cdp('Page.navigate', { url });
const inicio = Date.now();
for (const segundo of tiempos) {
  await esperar(Math.max(0, inicio + segundo * 1000 - Date.now()));
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  const archivo = join(salida, `t${String(segundo).padStart(2, '0')}.png`);
  writeFileSync(archivo, Buffer.from(data, 'base64'));
  console.log('captura', archivo);
}
ws.close();
brave.kill();
