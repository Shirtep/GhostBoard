// =====================================================================
//  EMPAQUETAR: la versión para repartir (por ahora, Windows): zip portable e instalador.
//
//    node herramientas/empaquetar.mjs
//
//  Deja en %LOCALAPPDATA%\GhostBoard\paquete (OSU_MOD_PAQUETE lo cambia):
//    GhostBoard\                           la carpeta armada (lo que llevan los dos)
//    GhostBoard-<versión>-portable.zip     descomprimir y abrir GhostBoard.exe
//    GhostBoard-<versión>-setup.exe        el instalador, si está Inno Setup 6 (winget install JRSoftware.InnoSetup)
//
//  Qué lleva la carpeta:
//    GhostBoard.exe          el programa (ventana-windows), un solo archivo con .NET adentro
//    importador\             el importador (herramientas/importador), con .NET adentro
//    node\node.exe           Node.js LTS oficial (nodejs.org, comprobado con su SHASUMS256)
//    servicios\, overlays\   el grabador, la configuración y el marcador
//    paquete.json            la versión y los componentes que se bajan la primera vez
//    THIRD-PARTY-NOTICES.txt y licenses\: las licencias de lo que va adentro (se arman solas; en
//                            inglés, que es para todos)
//    LICENSE.txt             la licencia de GhostBoard (el LICENSE de la raíz)
//
//  NO lleva (el programa los baja la primera vez de su fuente oficial; ver ventana-windows/Paquete.cs):
//    tosu (GitHub) y, de ppy (nuget.org), osu.Game.Resources (trae la letra Torus, que no se
//    puede redistribuir) y osu.Framework.NativeLibs (BASS: gratis solo sin fines comerciales).
//    Aquí se anotan sus archivos con su SHA-256, para comprobarlos al bajarlos.
//
//  La versión sale de version.txt (en la raíz del proyecto). Hace falta el SDK de .NET 10.
// =====================================================================
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

if (process.platform !== 'win32') {
  console.error('Por ahora solo se empaqueta la versión de Windows (desde Windows).');
  process.exit(1);
}

const VERSION = readFileSync(join(RAIZ, 'version.txt'), 'utf8').trim();
const SALIDA = process.env.OSU_MOD_PAQUETE || join(process.env.LOCALAPPDATA, 'GhostBoard', 'paquete');
const TRABAJO = join(SALIDA, 'trabajo'); // lo compilado y las descargas (se reusa entre corridas)
const NOMBRE = 'GhostBoard';
const CARPETA = join(SALIDA, NOMBRE);
const DOTNET_INSTALADO = join(process.env.ProgramFiles || 'C:\\Program Files', 'dotnet', 'dotnet.exe');
const DOTNET = existsSync(DOTNET_INSTALADO) ? DOTNET_INSTALADO : 'dotnet';
// El tar de Windows (bsdtar: abre y arma zips). Con la ruta completa: en la terminal de Git, "tar" es otro.
const TAR = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');

// Los dos paquetes de ppy que no van dentro (ver arriba): sus archivos para Windows.
const COMPONENTES = [
  { id: 'ppy.osu.Game.Resources', archivos: (f) => /^lib\/[^/]+\/[^/]+\.dll$/.test(f) },
  { id: 'ppy.osu.Framework.NativeLibs', archivos: (f) => f.startsWith('runtimes/win-x64/native/') },
];

const paso = (texto) => console.log(`\n== ${texto}`);
const correr = (programa, argumentos, opciones = {}) => execFileSync(programa, argumentos, { stdio: 'inherit', ...opciones });
const sha256 = (archivo) => createHash('sha256').update(readFileSync(archivo)).digest('hex');
const mb = (bytes) => `${(bytes / 1048576).toFixed(0)} MB`;

function tamanoDe(carpeta) {
  let total = 0;
  for (const nombre of readdirSync(carpeta, { recursive: true })) {
    const info = statSync(join(carpeta, nombre));
    if (info.isFile()) total += info.size;
  }
  return total;
}

async function descargar(url, destino) {
  if (existsSync(destino)) return; // ya bajado en otra corrida
  const respuesta = await fetch(url);
  if (!respuesta.ok) throw new Error(`${url}: ${respuesta.status}`);
  writeFileSync(destino, Buffer.from(await respuesta.arrayBuffer()));
}

// Los paquetes NuGet de un proyecto que llevan algo al programa (no los que solo sirven para
// compilar), con lo que dice su .nuspec.
function paquetesNuget(proyecto) {
  const assets = JSON.parse(readFileSync(join(TRABAJO, 'obj', proyecto, 'project.assets.json'), 'utf8'));
  const cache = Object.keys(assets.packageFolders)[0];
  const objetivo = Object.entries(assets.targets).find(([clave]) => clave.endsWith('/win-x64'))[1];
  const entidades = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n));
  const lista = [];
  for (const [clave, info] of Object.entries(objetivo)) {
    if (info.type !== 'package') continue;
    const lleva = ['runtime', 'native', 'runtimeTargets'].some((t) => Object.keys(info[t] || {}).some((f) => !f.endsWith('_._')));
    if (!lleva) continue;
    const [id, version] = clave.split('/');
    const carpeta = join(cache, assets.libraries[clave].path);
    const nuspec = readFileSync(join(carpeta, `${id.toLowerCase()}.nuspec`), 'utf8');
    const campo = (nombre) => {
      const valor = new RegExp(`<${nombre}(?:\\s[^>]*)?>([^<]*)</${nombre}>`).exec(nuspec)?.[1];
      return valor ? entidades(valor.trim()) : '';
    };
    // (Las fichas antiguas no dicen la licencia, solo dónde leerla: licenseUrl.)
    const enlace = campo('licenseUrl');
    const licencia = campo('license') || (enlace && !enlace.includes('deprecateLicenseUrl') ? `see ${enlace}` : '');
    lista.push({ id, version, carpeta, licencia, tipo: /<license type="(\w+)"/.exec(nuspec)?.[1] || '',
      copyright: campo('copyright'), url: campo('projectUrl') });
  }
  return lista;
}

// Sitios de los paquetes cuya ficha no los trae (para ver su licencia).
const SITIOS = { HidSharpCore: 'https://www.nuget.org/packages/HidSharpCore' };

async function escribirAvisos() {
  const LICENCIAS = join(CARPETA, 'licenses');
  mkdirSync(LICENCIAS, { recursive: true });
  const apartados = new Set(COMPONENTES.map((c) => c.id.toLowerCase()));
  const vistos = new Map();
  for (const p of [...paquetesNuget('OsuMod'), ...paquetesNuget('Importador')]) {
    if (!apartados.has(p.id.toLowerCase())) vistos.set(`${p.id}/${p.version}`, p);
  }
  const paquetes = [...vistos.values()].sort((a, b) => a.id.localeCompare(b.id));

  // El texto de cada licencia: el archivo del paquete, o el de SPDX para "MIT", "Apache-2.0"…
  const textosSpdx = new Set(['MIT']); // (.NET: MIT)
  for (const p of paquetes) {
    if (p.tipo === 'file') {
      cpSync(join(p.carpeta, p.licencia), join(LICENCIAS, `${p.id}.txt`));
      p.licencia = `the package's own (licenses\\${p.id}.txt)`;
    } else if (p.tipo === 'expression') { // (no las que solo traen licenseUrl: "see <enlace>")
      for (const id of p.licencia.split(/\s+(?:OR|AND|WITH)\s+|[()]/).map((t) => t.trim()).filter(Boolean)) textosSpdx.add(id);
    }
  }
  mkdirSync(join(TRABAJO, 'spdx'), { recursive: true });
  for (const id of textosSpdx) {
    const cache = join(TRABAJO, 'spdx', `${id}.txt`);
    await descargar(`https://raw.githubusercontent.com/spdx/license-list-data/main/text/${id}.txt`, cache);
    cpSync(cache, join(LICENCIAS, `${id}.txt`));
  }

  const lineas = [
    'GhostBoard: third-party notices',
    '===============================',
    '',
    'GhostBoard is not affiliated with or endorsed by ppy Pty Ltd. osu! is a trademark of ppy Pty Ltd.',
    '',
    'This package includes programs and libraries by other authors, each under its own license.',
    'The license texts are in the "licenses" folder.',
    '',
    'NOT included in this package: the program downloads them from their official source the first time.',
    '- tosu (https://github.com/tosuapp/tosu), by Mikhail Babynichev: LGPL-3.0. It reads osu!\'s data.',
    '- ppy.osu.Game.Resources (nuget.org, by ppy Pty Ltd; https://github.com/ppy/osu-resources): osu!\'s resources',
    '  (with the Torus font, which has a commercial license).',
    '- ppy.osu.Framework.NativeLibs (nuget.org, by ppy Pty Ltd): native libraries, among them BASS',
    '  (https://www.un4seen.com, its own license) and FFmpeg (LGPL).',
    '',
    'Included in this package:',
    '',
    '- .NET (runtime and Windows Desktop), by the .NET Foundation and contributors: MIT. https://github.com/dotnet',
    '- Node.js (node\\node.exe), by the OpenJS Foundation and contributors: MIT and others (node\\LICENSE). https://nodejs.org',
    '- Figtree, the leaderboard font: SIL Open Font License 1.1 (overlays\\marcador-fantasma\\fuentes\\OFL.txt).',
    '- The numbers of the stable-style leaderboard (overlays\\marcador-fantasma\\numeros) are our own, drawn',
    '  with the DejaVu Sans font (https://dejavu-fonts.github.io: Bitstream Vera license and public domain).',
    '',
    'NuGet packages (license as declared by the package · copyright · website):',
    '',
    ...paquetes.map((p) => `- ${p.id} ${p.version}: ` +
      [p.licencia || 'not declared in its NuGet package: see its website', p.copyright, p.url || SITIOS[p.id]].filter(Boolean).join(' · ')),
    '',
  ];
  writeFileSync(join(CARPETA, 'THIRD-PARTY-NOTICES.txt'), lineas.join('\r\n'));
  console.log(`${paquetes.length} paquetes; textos de licencia: ${[...textosSpdx].join(', ')}`);
}

// ---------------------------------------------------------------------

console.log(`${NOMBRE} ${VERSION} → ${SALIDA}`);
rmSync(CARPETA, { recursive: true, force: true });
mkdirSync(CARPETA, { recursive: true });
mkdirSync(TRABAJO, { recursive: true });

// 1) El programa: un solo .exe con .NET adentro.
paso('Compilando el programa');
correr(DOTNET, ['publish', join(RAIZ, 'ventana-windows'), '-c', 'Release', '-r', 'win-x64', '--self-contained',
  '-p:Empaquetado=true', '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true', '-p:EnableCompressionInSingleFile=true',
  '-p:DebugType=none', '--artifacts-path', TRABAJO, '-nologo', '-v', 'q', '-clp:ErrorsOnly']);
const publicadoPrograma = join(TRABAJO, 'publish', 'OsuMod', 'release_win-x64');
for (const nombre of readdirSync(publicadoPrograma)) {
  if (nombre.endsWith('.xml')) continue; // (documentación de WebView2 para programar: no hace falta)
  cpSync(join(publicadoPrograma, nombre), join(CARPETA, nombre === 'osu-mod.exe' ? `${NOMBRE}.exe` : nombre), { recursive: true });
}

// 2) El importador: una carpeta con .NET adentro (sin los idiomas de lazer: no tiene ventanas).
paso('Compilando el importador');
correr(DOTNET, ['publish', join(RAIZ, 'herramientas', 'importador'), '-c', 'Release', '-r', 'win-x64', '--self-contained',
  '-p:SatelliteResourceLanguages=en', '-p:DebugType=none', '--artifacts-path', TRABAJO, '-nologo', '-v', 'q', '-clp:ErrorsOnly']);
const IMPORTADOR = join(CARPETA, 'importador');
cpSync(join(TRABAJO, 'publish', 'Importador', 'release_win-x64'), IMPORTADOR, { recursive: true });

// 3) Apartar lo de ppy que no se puede repartir: se anota (para bajarlo y comprobarlo) y se quita.
paso('Apartando los componentes que se bajan la primera vez');
const assets = JSON.parse(readFileSync(join(TRABAJO, 'obj', 'Importador', 'project.assets.json'), 'utf8'));
const componentes = [];
for (const c of COMPONENTES) {
  const clave = Object.keys(assets.libraries).find((k) => k.split('/')[0].toLowerCase() === c.id.toLowerCase());
  if (!clave) throw new Error(`el importador ya no usa ${c.id}: revisar COMPONENTES`);
  const version = clave.split('/')[1];
  const archivos = [];
  for (const dentro of assets.libraries[clave].files.filter(c.archivos)) {
    const local = join(IMPORTADOR, basename(dentro));
    if (!existsSync(local)) continue; // (no se publicó: no hace falta)
    archivos.push({ dentro, sha256: sha256(local), largo: statSync(local).size });
    rmSync(local);
  }
  const id = c.id.toLowerCase();
  const v = version.toLowerCase();
  componentes.push({
    nombre: c.id,
    url: `https://api.nuget.org/v3-flatcontainer/${id}/${v}/${id}.${v}.nupkg`,
    archivos,
  });
  console.log(`${c.id} ${version}: ${archivos.map((a) => basename(a.dentro)).join(', ')}`);
}

// 4) Node.js: la última LTS oficial, comprobada con su lista de huellas.
paso('Node.js');
const versiones = await (await fetch('https://nodejs.org/dist/index.json')).json();
const lts = versiones.find((v) => v.lts).version; // la primera de la lista es la más nueva
const zipNode = `node-${lts}-win-x64.zip`;
await descargar(`https://nodejs.org/dist/${lts}/${zipNode}`, join(TRABAJO, zipNode));
const huellas = await (await fetch(`https://nodejs.org/dist/${lts}/SHASUMS256.txt`)).text();
const esperada = huellas.split('\n').find((l) => l.endsWith(`  ${zipNode}`))?.split(' ')[0];
if (!esperada || esperada !== sha256(join(TRABAJO, zipNode))) {
  rmSync(join(TRABAJO, zipNode));
  throw new Error(`${zipNode} no coincide con SHASUMS256.txt de nodejs.org`);
}
correr(TAR, ['-xf', zipNode], { cwd: TRABAJO });
mkdirSync(join(CARPETA, 'node'));
for (const nombre of ['node.exe', 'LICENSE']) cpSync(join(TRABAJO, `node-${lts}-win-x64`, nombre), join(CARPETA, 'node', nombre));
console.log(`Node.js ${lts}`);

// 5) Las páginas y el grabador (sin compilar: tal cual).
paso('Grabador, configuración y marcador');
for (const archivo of ['grabador.mjs', 'ajustes.mjs', 'actualizacion.mjs', 'proyecto.json', 'juegos.mjs', 'textos.mjs', 'textos.json']) cpSync(join(RAIZ, 'servicios', archivo), join(CARPETA, 'servicios', archivo));
cpSync(join(RAIZ, 'servicios', 'configuracion'), join(CARPETA, 'servicios', 'configuracion'), { recursive: true });
cpSync(join(RAIZ, 'overlays', 'marcador-fantasma'), join(CARPETA, 'overlays', 'marcador-fantasma'), { recursive: true });
if (existsSync(join(RAIZ, 'LICENSE'))) cpSync(join(RAIZ, 'LICENSE'), join(CARPETA, 'LICENSE.txt'));
else console.warn('(falta LICENSE en la raíz del proyecto)');
writeFileSync(join(CARPETA, 'paquete.json'), JSON.stringify({ version: VERSION, componentes }, null, 2));

// 6) Avisos de terceros: de cada paquete NuGet que va adentro, su licencia y su copyright (de
//    su .nuspec), y el texto de cada licencia en licenses\ (el del paquete, o el de la lista
//    oficial de SPDX). Así la lista está siempre completa y al día.
paso('Avisos de terceros');
await escribirAvisos();
console.log(`carpeta: ${mb(tamanoDe(CARPETA))}`);

// 7) Zip portable (con la carpeta GhostBoard adentro). tar de Windows (bsdtar) arma zips con -a.
paso('Zip portable');
const zip = join(SALIDA, `${NOMBRE}-${VERSION}-portable.zip`);
rmSync(zip, { force: true });
correr(TAR, ['-a', '-c', '-f', zip, NOMBRE], { cwd: SALIDA });
console.log(`${zip} (${mb(statSync(zip).size)})`);

// 8) Instalador (Inno Setup 6), si está.
paso('Instalador');
const iscc = [
  join(process.env['ProgramFiles(x86)'] || '', 'Inno Setup 6', 'ISCC.exe'),
  join(process.env.ProgramFiles || '', 'Inno Setup 6', 'ISCC.exe'),
  join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
].find(existsSync);
if (!iscc) {
  console.log('Sin Inno Setup 6: no se arma el instalador (winget install JRSoftware.InnoSetup).');
} else {
  correr(iscc, ['/Q', `/DVersion=${VERSION}`, `/DOrigen=${CARPETA}`, `/DSalida=${SALIDA}`, join(RAIZ, 'ventana-windows', 'instalador.iss')]);
  const instalador = join(SALIDA, `${NOMBRE}-${VERSION}-setup.exe`);
  console.log(`${instalador} (${mb(statSync(instalador).size)})`);
}
console.log('\nListo.');
