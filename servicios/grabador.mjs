// =====================================================================
//  GRABADOR DE PARTIDAS (para el marcador fantasma)
//
//  Escucha a tosu. Mientras juegas, anota cómo va tu puntaje a lo largo
//  de la canción. Si terminas el mapa (llegas a la pantalla de
//  resultados), guarda la partida en datos/partidas/<mapa>/.
//  También le entrega esas partidas al overlay del marcador.
//
//  Solo escucha a tosu: no toca el juego ni tus teclas.
//
//  Uso:  node servicios/grabador.mjs
//
//  Para probar sin jugar: pasarle una grabación del espía (herramientas/espia-tosu.mjs):
//        node servicios/grabador.mjs --reproducir datos/espia/archivo.jsonl
// =====================================================================
import { spawn } from 'node:child_process';
import http from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARCHIVO_AJUSTES, POR_DEFECTO as AJUSTES_POR_DEFECTO, anotarComprobacion, ajustesCompletos, ajustesGuardados, borrarCredenciales, cambiarAjustes,
  guardarCredenciales, hayCredenciales, leerCredenciales,
} from './ajustes.mjs';
import { ENLACE_DONACIONES, versionNueva } from './actualizacion.mjs';
import { detectarJuegos } from './juegos.mjs';
import { T, textosParaLaPagina } from './textos.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const CARPETA = process.env.OSU_MOD_DATOS || join(RAIZ, 'datos', 'partidas');
const PUERTO = Number(process.env.OSU_MOD_PUERTO || 24051);
const TOSU = process.env.OSU_MOD_TOSU || 'ws://127.0.0.1:24050/websocket/v2';
// Dónde dibuja lazer su marcador (skin, escala…); lo escribe el importador.
const ARCHIVO_HUD = join(tmpdir(), 'osu_mod-hud-lazer.json');

// La carpeta de lazer. "base": donde lazer siempre busca primero (framework.ini, storage.ini):
//   Windows: %APPDATA%\osu · Linux: ~/.local/share/osu
// "datos": donde están client.realm, files/ y game.ini. Es la misma, salvo que hayas movido los
// datos (Ajustes → Mantenimiento → cambiar la ubicación): entonces storage.ini dice adónde
// ("FullPath = D:\osu"). OSU_MOD_LAZER cambia la base (para pruebas).
function carpetasDeLazer() {
  const base = process.env.OSU_MOD_LAZER || (process.platform === 'win32'
    ? join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'osu')
    : join(homedir(), '.local', 'share', 'osu'));
  let datos = base;
  try {
    const ruta = /^\s*FullPath\s*=\s*(.+?)\s*$/m.exec(readFileSync(join(base, 'storage.ini'), 'utf8'))?.[1];
    if (ruta && existsSync(join(ruta, 'client.realm'))) datos = ruta;
  } catch {} // sin storage.ini: los datos están en la base
  return { base, datos };
}

// Solo pedimos a tosu lo que usamos.
const FILTROS = [
  'state',
  'client',
  'game',
  { field: 'profile', keys: ['id', 'name'] },
  { field: 'beatmap', keys: ['checksum', 'id', 'artist', 'title', 'version', 'time', 'mode'] },
  { field: 'play', keys: ['playerName', 'score', 'accuracy', 'combo', 'hits', 'failed', 'mods'] },
  { field: 'settings', keys: ['mode', 'leaderboard'] }, // leaderboard.type: la tabla que muestra stable
  { field: 'resultsScreen', keys: ['score', 'accuracy', 'maxCombo'] },
  // Solo para stable: dónde está el juego y el .osu del mapa elegido (para importar sus replays).
  { field: 'folders', keys: ['game', 'songs', 'skin'] },
  { field: 'directPath', keys: ['beatmapFile'] },
];

// El último aviso queda en GET /estado (la configuración lo muestra).
let ultimoAviso = '';
const log = (...texto) => {
  ultimoAviso = texto.join(' ');
  console.log(new Date().toLocaleTimeString(), ...texto);
};

// El modo que se juega: osu, taiko, fruits o mania. Un mapa de taiko, catch o mania se juega
// siempre en su modo; solo los de osu! se convierten al modo elegido (settings.mode, en lazer y
// en stable). Antes mandaba settings.mode: en stable, un mapa de catch con mania elegido en la
// selección pedía el top de mania (2026-12-01, Los! Los! Los! [Major]). (Lo mismo que
// modoQueSeJuega en overlays/marcador-fantasma/js/fantasmas.js.) play.mode no sirve al empezar:
// en la pantalla de carga vale "osu" (0).
const MODOS = ['osu', 'taiko', 'fruits', 'mania'];
function modoDe(d) {
  const delMapa = d.beatmap?.mode?.name;
  const modo = delMapa && delMapa !== 'osu' ? delMapa : d.settings?.mode?.name || delMapa;
  return MODOS.includes(modo) ? modo : 'mania';
}

// ---------------------------------------------------------------------
//  1) Grabar
// ---------------------------------------------------------------------

let intento = null; // la partida que se está grabando ahora mismo
let yaHuboCombo = false; // en esta partida ya hubo combo (lo que llega ya no es lo guardado del replay)

function nuevoIntento(d) {
  return {
    version: 2,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), // nombre único
    cliente: d.client || 'desconocido',
    modo: modoDe(d),
    checksum: d.beatmap.checksum,
    mapa: {
      id: d.beatmap.id,
      artista: d.beatmap.artist,
      titulo: d.beatmap.title,
      dificultad: d.beatmap.version,
    },
    jugador: { id: d.profile?.id || 0, nombre: d.profile?.name || '' },
    fecha: new Date().toISOString(),
    mods: { nombre: d.play?.mods?.name || '', velocidad: d.play?.mods?.rate || 1 },
    fallo: false,
    // Cada muestra: [tiempo de la canción en ms, puntaje, precisión, combo actual, combo máximo,
    //                juicios hechos hasta ahí (los 6 básicos, como en juiciosHechos)]
    muestras: [],
  };
}

// Cuántas notas se juzgaron hasta ahora (Perfect, Great, Good, Ok, Meh y Miss).
// tosu los lee en el mismo instante que el puntaje, así que "puntaje tras N juicios"
// no depende del retraso de tosu. Es lo que usa el marcador para comparar.
function juiciosHechos(hits) {
  if (!hits) return 0;
  return ['geki', '300', 'katu', '100', '50', '0'].reduce((suma, tipo) => suma + (hits[tipo] || 0), 0);
}

let checksumAnterior = null;
let estadoAnterior = null;
let pantallaAntesDeJugar = null; // la última pantalla que no es la partida ni los resultados

let perfil = null; // tú, según tosu: { id, name }

// osu! stable: su carpeta y el .osu del mapa elegido (de tosu). null si el cliente es lazer.
let stable = null;

// El juego que ve tosu, para la configuración ("Listo · osu! stable"). Con osu! cerrado, tosu
// no manda nada (packages/server/utils/socket.ts: sin instancia, no envía), así que "hace
// cuánto llegó lo último" dice si el juego está abierto.
const juego = { cliente: null, ultimo: 0 };
const juegoAbierto = () => (conectadoATosu && Date.now() - juego.ultimo < 5000 ? juego.cliente || 'desconocido' : null);

// tosu "atascado": dice qué mapa hay, pero se quedó sin la carpeta de canciones de lazer. La anota
// UNA vez, 15 s después de abrirse lazer; si lazer todavía está cargando, anota una vacía y ya no
// puede abrir ningún mapa: en las partidas manda el tiempo, pero 0 puntos y 0 notas (tosu v4.27.0,
// lazerInstance.ts: setSongsFolder; pasó el 2026-12-16). Solo se arregla volviendo a abrir tosu:
// lo hace el programa de Windows (Servicios.ReabrirTosuSiSeAtascoAsync) al verlo en GET /estado.
let sinCancionesDesde = null;
function revisarCanciones(d) {
  const falta = d.client === 'lazer' && d.folders?.songs === '' && Boolean(d.beatmap?.checksum);
  sinCancionesDesde = falta ? sinCancionesDesde || Date.now() : null;
}
const tosuAtascado = () => Boolean(juegoAbierto() && sinCancionesDesde && Date.now() - sinCancionesDesde >= 5000);

// Los juegos instalados (juegos.mjs), para la configuración. Se vuelven a buscar cada 30 s, o
// cuando tosu dice dónde está stable.
let juegos = null;
let juegosBuscados = { cuando: 0, stable: null };
async function juegosDetectados() {
  const stableAbierto = stable?.carpeta || null;
  if (!juegos || Date.now() - juegosBuscados.cuando > 30000 || (stableAbierto && stableAbierto !== juegosBuscados.stable)) {
    juegosBuscados = { cuando: Date.now(), stable: stableAbierto };
    juegos = await detectarJuegos({ carpetaLazer: carpetasDeLazer().datos, stableAbierto });
  }
  return juegos;
}

function alRecibirDeTosu(d) {
  const estado = d.state?.name;
  juego.ultimo = Date.now();
  if (d.client) juego.cliente = d.client;
  if (d.profile?.name) perfil = d.profile;
  revisarCanciones(d);
  if (d.client === 'stable' && d.folders?.game) {
    const archivoMapa = d.directPath?.beatmapFile && d.folders.songs ? join(d.folders.songs, d.directPath.beatmapFile) : null;
    // tabla: la que muestra stable ('local', 'global', 'country'…; tosu: settings.leaderboard.type)
    stable = { carpeta: d.folders.game, archivoMapa, tabla: d.settings?.leaderboard?.type?.name || null, skin: d.folders.skin || null };
  } else if (d.client && d.client !== 'stable') stable = null;

  // Al elegir un mapa (o volver a la selección después de jugar), importar en segundo
  // plano tus replays de ese mapa, para que estén listos cuando empieces a jugar.
  const checksum = d.beatmap?.checksum;
  if (checksum && (checksum !== checksumAnterior || (estado === 'selectPlay' && estadoAnterior !== 'selectPlay'))) {
    programarImportacion(checksum, d.beatmap?.id, modoDe(d));
  }

  // El top en línea se descarga al EMPEZAR una partida (pantalla de carga), no al recorrer la
  // lista: solo gastan peticiones los mapas que de verdad juegas. La primera vez en un mapa, sus
  // replays llegan unos segundos después y se suman en marcha (se compara por número de nota);
  // en los reintentos ya están guardados (0 peticiones). En multijugador no se descarga.
  if (estado !== estadoAnterior && estado !== 'play' && estado !== 'resultScreen') pantallaAntesDeJugar = estado;
  if (estado === 'play' && estadoAnterior !== 'play' && checksum) {
    const ajustes = leerJson(ARCHIVO_AJUSTES) || {};
    const multijugador = ['lobby', 'matchSetup', 'selectMulti'].includes(pantallaAntesDeJugar);
    if (ajustes.cuandoDescargar !== 'alElegir' && !(multijugador && ajustes.ocultarEnMultijugador !== false)) {
      clearTimeout(temporizadorEnLinea);
      descargarEImportar(checksum, d.beatmap?.id, modoDe(d));
    }
  }
  checksumAnterior = checksum || checksumAnterior;
  estadoAnterior = estado;

  if (estado === 'play') {
    const tiempo = d.beatmap?.time?.live;
    if (typeof tiempo !== 'number' || !d.beatmap?.checksum) return;

    const ultima = intento?.muestras.at(-1);
    const empezoOtra =
      !intento ||
      intento.checksum !== d.beatmap.checksum ||
      (ultima && tiempo < ultima[0] - 1000); // el tiempo volvió atrás: reintento
    if (empezoOtra) {
      intento = nuevoIntento(d);
      yaHuboCombo = false;
    }

    // Antes de la primera nota no puede haber puntaje. (Al empezar un replay, tosu
    // muestra un momento el puntaje final guardado antes de que arranque.)
    // Tampoco sin notas juzgadas: al empezar un replay, tosu manda unos segundos el resultado
    // final GUARDADO (puntaje, precisión y combo) con 0 juicios, hasta la primera nota.
    // lazer deja lo guardado (también los juicios, a veces) hasta la primera nota; el combo
    // actual sí empieza en 0. Puntaje > 0 sin combo antes de la primera nota = lo guardado.
    const primeraNota = d.beatmap?.time?.firstObject;
    if ((d.play?.combo?.current || 0) > 0) yaHuboCombo = true;
    const loGuardado = !yaHuboCombo && (d.play?.score || 0) > 0 && (d.play?.combo?.max || 0) > 0;
    const antesDeEmpezar =
      (typeof primeraNota === 'number' && tiempo < primeraNota - 200) || juiciosHechos(d.play?.hits) === 0 || loGuardado;
    const muestra = antesDeEmpezar
      ? [Math.round(tiempo), 0, 100, 0, 0, 0]
      : [
          Math.round(tiempo),
          d.play?.score || 0,
          Math.round((d.play?.accuracy || 0) * 100) / 100,
          d.play?.combo?.current || 0,
          d.play?.combo?.max || 0,
          juiciosHechos(d.play?.hits),
        ];
    const anterior = intento.muestras.at(-1);
    // Solo guardamos cuando el tiempo avanza y algo cambió (puntaje, combo o juicios:
    // un fallo baja el combo sin cambiar el puntaje), o cada 1 s como mínimo.
    const cambio = !anterior || muestra[1] !== anterior[1] || muestra[3] !== anterior[3] || muestra[5] !== anterior[5];
    if (!anterior || (muestra[0] > anterior[0] && (cambio || muestra[0] - anterior[0] >= 1000))) {
      intento.muestras.push(muestra);
    }
    if (d.play?.failed) intento.fallo = true;
    // ¿De quién es la partida? Tuya, o de otro jugador si es su replay (o lo espectas).
    // (Ojo: "settings.replayUIVisible" de tosu NO sirve para saber si es un replay:
    // es un ajuste de lazer y vale true aunque estés jugando.)
    if (esOtroJugador(d)) intento.jugador = { id: 0, nombre: d.play.playerName };
    else if (d.profile?.name) intento.jugador = { id: d.profile.id || 0, nombre: d.profile.name };
    // Los mods se conocen bien recién al empezar a jugar.
    if (d.play?.mods?.name !== undefined) intento.mods = { nombre: d.play.mods.name, velocidad: d.play.mods.rate || 1 };
    return;
  }

  if (estado === 'resultScreen') {
    if (intento) guardar(intento, d.resultsScreen);
    intento = null;
    return;
  }

  // Volviste al menú, a la selección de canción, etc. sin terminar: no se guarda.
  // (Otros estados de paso los ignoramos y seguimos esperando.)
  if (['menu', 'selectPlay', 'selectMulti', 'lobby', 'edit', 'selectEdit', 'matchSetup'].includes(estado)) {
    if (intento) log(`Partida sin terminar descartada (${intento.mapa.titulo})`);
    intento = null;
  }
}

// tosu da el nombre de quien juega: tú en tus partidas, el dueño del replay en los replays.
function esOtroJugador(d) {
  const quienJuega = d.play?.playerName;
  const tu = d.profile?.name;
  return Boolean(quienJuega && tu && quienJuega !== tu);
}

// ¿Alguna muestra tiene puntaje? Si no, tosu no leyó las notas (ver tosuAtascado): esa partida
// saldría con 0 puntos hasta el final.
const tieneNotas = (partida) => (partida.muestras || []).some((muestra) => muestra[1] > 0);

function guardar(partida, resultados) {
  if (partida.fallo) {
    log('Partida fallada: no se guarda.');
    return;
  }
  if (partida.muestras.length < 10) {
    log('Partida demasiado corta: no se guarda.');
    return;
  }
  if (!tieneNotas(partida)) {
    log('tosu no leyó las notas de esta partida: no se guarda.');
    return;
  }
  const ultima = partida.muestras.at(-1);
  partida.final = {
    puntaje: resultados?.score > 0 ? resultados.score : ultima[1],
    precision: resultados?.accuracy > 0 ? Math.round(resultados.accuracy * 100) / 100 : ultima[2],
    comboMaximo: resultados?.maxCombo > 0 ? resultados.maxCombo : ultima[4],
  };
  // Ver un replay hasta el final también lo graba. Si esa jugada ya estaba guardada
  // (grabada o importada), no se duplica.
  const guardadas = leerPartidas(partida.checksum);
  if (guardadas.some((otra) => esLaMismaJugada(otra, partida))) {
    log(`Esa jugada ya estaba guardada (${partida.final.puntaje}): no se duplica.`);
    return;
  }

  // Replay de otro jugador: tosu solo da su nombre. Si otra partida guardada de este mapa
  // tiene ese nombre con su número de usuario (un replay importado de lazer), se usa ese
  // número, así sale con su foto.
  if (!partida.jugador.id) {
    const conId = guardadas.find((otra) => otra.jugador?.nombre === partida.jugador.nombre && otra.jugador?.id > 1);
    if (conId) partida.jugador.id = conId.jugador.id;
  }

  const carpeta = join(CARPETA, partida.checksum);
  mkdirSync(carpeta, { recursive: true });
  const archivo = join(carpeta, `${partida.fecha.replace(/[:.]/g, '-')}_${partida.id}.json`);
  writeFileSync(archivo, JSON.stringify(partida));
  log(
    `Partida guardada: ${partida.jugador.nombre} · ${partida.mapa.titulo} [${partida.mapa.dificultad}] → ${partida.final.puntaje}`
  );
}

// ¿Son la misma jugada? (Por ejemplo, importada de tu replay y además grabada al verlo:
// el puntaje puede diferir en unos pocos puntos.)
function esLaMismaJugada(a, b) {
  if (!a.final || !b.final || a.jugador?.nombre !== b.jugador?.nombre) return false;
  const tolerancia = Math.max(50, a.final.puntaje * 0.002);
  return (
    Math.abs(a.final.puntaje - b.final.puntaje) <= tolerancia &&
    Math.abs((a.final.comboMaximo || 0) - (b.final.comboMaximo || 0)) <= 2
  );
}

// Deja una sola copia de cada jugada; si hay una importada del replay, gana esa
// (tiene la fecha original y el puntaje exacto de lazer).
function quitarRepetidas(partidas) {
  // Gana la importada de lazer; después, la descargada de internet; al final, la grabada.
  // (replay-stable: los replays de stable importados; nunca se mezclan con los de lazer, otro cliente.)
  const preferencia = (p) => (p.origen === 'replay-local' || p.origen === 'replay-stable' ? 2 : p.origen === 'replay-en-linea' ? 1 : 0);
  const primeroImportadas = [...partidas].sort((a, b) => preferencia(b) - preferencia(a));
  const unicas = [];
  for (const p of primeroImportadas) {
    if (!unicas.some((q) => esLaMismaJugada(q, p))) unicas.push(p);
  }
  return unicas;
}

// ---------------------------------------------------------------------
//  1b) Importar tus replays locales de lazer (herramientas/importador)
//      Se lanza solo al elegir un mapa; tarda ~1 s.
// ---------------------------------------------------------------------

// Dónde está el importador compilado. En Windows se compila en una carpeta de la computadora
// (ventana-windows/compilar.cmd): Windows no deja ejecutar programas desde la carpeta de red.
// OSU_MOD_IMPORTADOR lo cambia (la versión empaquetada de Windows lo apunta a su Importador.exe).
const IMPORTADOR = [
  process.env.OSU_MOD_IMPORTADOR,
  process.platform === 'win32' && process.env.LOCALAPPDATA &&
    join(process.env.LOCALAPPDATA, 'GhostBoard', 'compilado', 'bin', 'Importador', 'release', 'Importador.dll'),
  join(RAIZ, 'herramientas', 'importador', 'bin', 'Release', 'net10.0', 'Importador.dll'),
].find((ruta) => ruta && existsSync(ruta)) || join(RAIZ, 'herramientas', 'importador', 'bin', 'Release', 'net10.0', 'Importador.dll');
// dotnet del PATH. En Windows, si el PATH todavía no lo tiene (recién instalado, sin reiniciar la
// sesión), donde lo deja su instalador.
const DOTNET_WINDOWS = join(process.env.ProgramFiles || 'C:\\Program Files', 'dotnet', 'dotnet.exe');
const DOTNET = process.platform === 'win32' && existsSync(DOTNET_WINDOWS) ? DOTNET_WINDOWS : 'dotnet';
// Un .exe (versión empaquetada: trae .NET adentro) se ejecuta directo; un .dll, con dotnet.
const IMPORTADOR_CON_DOTNET = !IMPORTADOR.toLowerCase().endsWith('.exe');
let importarActivado = process.env.OSU_MOD_IMPORTAR !== '0' && existsSync(IMPORTADOR);
// Si el importador no pudo leer la base de lazer: 'nueva' (lazer se actualizó y su base es más
// nueva de lo que entiende el importador: pasó el 2026-12-17) o 'vacia'. null = la leyó bien (o
// todavía no lo intentó). La configuración lo dice arriba. (LectorLazer.cs, ComprobarQueSeLeyo)
let lazerIlegible = null;
// La leyó, pero adaptando una copia (lazer es más nuevo que las librerías del importador): funciona;
// se anota una vez en el registro para saber que conviene actualizarlas.
let avisoLazerAdaptada = false;
const importacionesEnCurso = new Map(); // checksum → promesa
// checksum → promesa de la parte RÁPIDA de la importación (leer lazer y mania). Lo de osu!
// estándar, taiko y catch tarda más (~1 s por minuto de canción, uno tras otro): cada replay
// entra al marcador apenas está (ver "guardada" en importar).
const importacionesRapidas = new Map();
let temporizadorImportacion = null;

function programarImportacion(checksum, idMapa, modo) {
  mapaElegido = checksum;
  // El top en línea, solo si así lo elegiste ("cuandoDescargar": 'alElegir'). Espera 2.5 s en el
  // mismo mapa: así recorrer la lista rápido no gasta peticiones. Por defecto ('alJugar') se
  // descarga al empezar la partida: ver alRecibirDeTosu.
  clearTimeout(temporizadorEnLinea);
  if ((leerJson(ARCHIVO_AJUSTES) || {}).cuandoDescargar === 'alElegir') {
    temporizadorEnLinea = setTimeout(() => descargarEImportar(checksum, idMapa, modo), 2500);
  }
  if (!importarActivado) return;
  // Esperar un momento: al recorrer la lista de canciones el mapa cambia muy seguido.
  clearTimeout(temporizadorImportacion);
  temporizadorImportacion = setTimeout(() => importar(checksum), 400);
}

// Descarga el top en línea de un mapa y, si llegó algo nuevo, lo importa y avisa a la página
// (GET /novedades) para que sume esas partidas aunque la canción ya haya empezado.
const descargasEnCurso = new Set();
const novedades = new Map(); // checksum → cuándo llegaron partidas nuevas (ms)
async function descargarEImportar(checksum, idMapa, modo) {
  if (descargasEnCurso.has(checksum)) return;
  descargasEnCurso.add(checksum);
  // Si algunas tienen que esperar turno (ya se gastó el tramo de 70 s), importar ya las que
  // llegaron: entran al marcador sin esperar a las demás.
  let parcial = false;
  alQuedarEnEspera = () => {
    if (parcial) return;
    parcial = true;
    importarYAvisar(checksum);
  };
  try {
    if (await descargarEnLinea(checksum, idMapa, modo)) await importarYAvisar(checksum);
  } catch (error) {
    estadoEnLinea = () => T('error: {error}', { error: error.message });
    log(`Partidas en línea: ${error.message}`);
  } finally {
    alQuedarEnEspera = null;
    descargasEnCurso.delete(checksum);
  }
}

async function importarYAvisar(checksum) {
  if (importarActivado) {
    await importacionesEnCurso.get(checksum); // una importación que empezó antes no las ve
    await importar(checksum);
  }
  novedades.set(checksum, Date.now());
}

let avisoSinLazer = false;
function importar(checksum) {
  if (importacionesEnCurso.has(checksum)) return importacionesEnCurso.get(checksum);
  // Con stable: sus replays (Data\r) del mapa elegido, juzgados como stable y con su puntaje
  // (ScoreV1). No hace falta lazer. (herramientas/importador/Stable.cs)
  const conStable = stable && checksum !== 'solo-hud' ? stable : null;
  // Sin los datos de lazer no hay nada que importar (por ejemplo, en una computadora con solo stable).
  const { datos } = carpetasDeLazer();
  if (!conStable && !existsSync(join(datos, 'client.realm'))) {
    if (!avisoSinLazer) log(`No encontré los datos de lazer (${datos}): no se importan replays.`);
    avisoSinLazer = true;
    return Promise.resolve();
  }
  avisoSinLazer = false;
  let terminarParteRapida;
  importacionesRapidas.set(checksum, new Promise((r) => (terminarParteRapida = r)));
  const promesa = new Promise((resolver) => {
    // Con --hud, de paso vuelve a leer el diseño del HUD de lazer (por si cambiaste de skin).
    // --max: cuántas partidas guardadas por mapa (tus ajustes). --en-linea: los replays
    // descargados de internet (si los hay).
    // --yo, --nombres: quién eres, para importar hasta N tuyas y hasta M de otros jugadores.
    const ajustes = leerJson(ARCHIVO_AJUSTES) || {};
    const limite = (valor, porDefecto) => String(Math.max(1, Math.min(50, Number(valor) || porDefecto)));
    const quien = [];
    if (perfil?.name) {
      quien.push('--yo', String(perfil.id || 0), '--nombres', [perfil.name, ...(ajustes.misNombres || [])].join(','));
      quien.push('--max-otros', limite(ajustes.cantidadOtros, AJUSTES_POR_DEFECTO.cantidadOtros));
    }
    // --lazer: la carpeta base de lazer (el importador sigue storage.ini si moviste los datos).
    const lazer = ['--lazer', carpetasDeLazer().base];
    const opciones = checksum === 'solo-hud'
      ? ['--solo-hud', '--hud', ARCHIVO_HUD, ...lazer]
      : conStable
        ? ['--stable', conStable.carpeta, '--mapa', checksum, '--salida', CARPETA, '--silencioso',
           ...(conStable.archivoMapa ? ['--archivo-mapa', conStable.archivoMapa] : []), '--en-linea', CARPETA_EN_LINEA]
        : ['--mapa', checksum, '--salida', CARPETA, '--silencioso', '--hud', ARCHIVO_HUD, ...lazer,
           '--max', limite(ajustes.cantidadMias, AJUSTES_POR_DEFECTO.cantidadMias), ...quien, '--en-linea', CARPETA_EN_LINEA];
    // Hasta 20 min: 50 replays de osu! de 5 min tardan ~9 min (cada uno tiene además su propio
    // límite de 2 min dentro del importador).
    const proceso = spawn(IMPORTADOR_CON_DOTNET ? DOTNET : IMPORTADOR, IMPORTADOR_CON_DOTNET ? [IMPORTADOR, ...opciones] : opciones, {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 20 * 60000,
      windowsHide: true, // en Windows, sin ventana de consola
    });
    let salida = '';
    proceso.stdout.on('data', (trozo) => {
      salida += trozo;
      const texto = String(trozo);
      if (texto.includes('lazer sin ventana')) terminarParteRapida();
      // Cada replay de otros modos que termina: avisar a la página (GET /novedades).
      if (/^guardada /m.test(texto) && importacionesRapidas.get(checksum)) novedades.set(checksum, Date.now());
    });
    proceso.stderr.on('data', (trozo) => (salida += trozo));
    proceso.on('error', (error) => {
      log(`No se pudo usar el importador (${error.message}); sigo sin importar replays.`);
      importarActivado = false;
      resolver();
    });
    proceso.on('close', (codigo) => {
      const resumen = salida.match(/a procesar: (\d+)/);
      const deStable = salida.match(/stable: guardados (\d+)/);
      const ilegible = salida.match(/^LAZER_ILEGIBLE (\w+): (.*)$/m);
      const adaptada = salida.match(/^LAZER_ADAPTADA: (.*)$/m);
      if (adaptada && !avisoLazerAdaptada) log(adaptada[1]);
      if (adaptada) avisoLazerAdaptada = true;
      if (!conStable) {
        if (ilegible && ilegible[1] !== lazerIlegible) log(`No se puede leer lazer: ${ilegible[2]}`);
        lazerIlegible = ilegible ? ilegible[1] : codigo === 0 ? null : lazerIlegible;
      }
      if (codigo !== 0 && !ilegible) log(`El importador falló (código ${codigo}): ${salida.trim().split('\n').at(-1)}`);
      else if (resumen && resumen[1] !== '0') log(`Replays importados para este mapa: ${resumen[1]}`);
      else if (deStable && deStable[1] !== '0') log(`Replays de stable importados para este mapa: ${deStable[1]}`);
      resolver();
    });
  }).finally(() => {
    importacionesEnCurso.delete(checksum);
    importacionesRapidas.delete(checksum);
    terminarParteRapida();
  });
  importacionesEnCurso.set(checksum, promesa);
  return promesa;
}

// ---------------------------------------------------------------------
//  1c) Partidas en línea (opcional): la tabla del mapa y sus replays, con la API oficial de
//      osu! y TU aplicación OAuth (instrucciones en ventana/LEEME.md).
//      Para no abusar: como mucho 55 peticiones cada 70 s (la documentación pide no pasar de
//      60 por minuto); la tabla de cada mapa se pide como mucho cada 6 h; un replay descargado
//      no se vuelve a pedir; si cambias de mapa, se deja de descargar.
// ---------------------------------------------------------------------

const CARPETA_EN_LINEA = process.env.OSU_MOD_EN_LINEA || join(RAIZ, 'datos', 'en-linea');
const API = process.env.OSU_MOD_API || 'https://osu.ppy.sh';
let estadoEnLinea = null; // qué pasó con la última descarga: una función que da el texto (null = todavía ninguna)
// Lo que se muestra en la configuración (Avanzado → Estado): si falta algo para descargar, qué.
function describirEnLinea() {
  if (!leerJson(ARCHIVO_AJUSTES)?.enLinea) return T('Desactivado.');
  const clave = hayCredenciales();
  if (!clave.id || !clave.secreto) return T('Falta tu clave (General → Top en línea).');
  if (clave.comprobada === false) return T('osu! no acepta tu clave (General → Top en línea).');
  return estadoEnLinea ? T('Último mapa: {estado}', { estado: estadoEnLinea() })
    : T('Listo: descarga cuando juegas un mapa con la tabla Global, País o Amigos.');
}
let token = null; // { valor, vence }
let mapaElegido = null;
let temporizadorEnLinea = null;

// Control de peticiones, más estricto que el límite de osu! (60 por minuto):
//   - como mucho 55 en cualquier tramo de 70 s (dos márgenes: 5 peticiones y 10 s). Un mapa
//     nuevo con 50 replays son 52 (el permiso, la tabla y los 50): caben de una vez;
//   - hasta 6 a la vez: esos 50 replays se bajan en segundos, no en un minuto;
//   - las que no caben esperan su turno (el tramo se va liberando). Mientras, se importa lo
//     que ya llegó (alQuedarEnEspera), para no retrasar esas partidas;
//   - si osu! responde 429 ("demasiadas peticiones"), todo se detiene lo que pida (o 60 s).
// opciones.cancelar(): si devuelve true cuando le toca el turno, la petición no se hace y
// pedirApi devuelve null (por ejemplo, porque cambiaste de mapa).
const MAXIMO_POR_TRAMO = 55;
const TRAMO_MS = Number(process.env.OSU_MOD_TRAMO_MS) || 70000; // (la variable es solo para pruebas)
const A_LA_VEZ = 6;
const enviadas = []; // cuándo salió cada petición del tramo actual
const enEspera = [];
let enCurso = 0;
let pausaHasta = 0;
let temporizadorCola = null;
let alQuedarEnEspera = null; // se llama cuando lo enviado ya volvió y lo demás espera turno

function pedirApi(ruta, opciones = {}) {
  return new Promise((resolver, rechazar) => {
    enEspera.push({ ruta, opciones, resolver, rechazar });
    atenderCola();
  });
}

function atenderCola() {
  while (enEspera.length && enCurso < A_LA_VEZ) {
    const ahora = Date.now();
    while (enviadas.length && enviadas[0] <= ahora - TRAMO_MS) enviadas.shift();
    let espera = pausaHasta - ahora;
    if (enviadas.length >= MAXIMO_POR_TRAMO) espera = Math.max(espera, enviadas[0] + TRAMO_MS - ahora);
    if (espera > 0) {
      if (enCurso === 0) alQuedarEnEspera?.();
      clearTimeout(temporizadorCola);
      temporizadorCola = setTimeout(atenderCola, espera);
      return;
    }
    const { ruta, opciones, resolver, rechazar } = enEspera.shift();
    const { cancelar, ...paraFetch } = opciones;
    if (cancelar?.()) {
      resolver(null);
      continue;
    }
    enviadas.push(ahora);
    enCurso += 1;
    fetch(API + ruta, { ...paraFetch, signal: AbortSignal.timeout(20000) })
      .then((respuesta) => {
        if (respuesta.status === 429) {
          const segundos = Number(respuesta.headers.get('retry-after')) || 60;
          pausaHasta = Date.now() + segundos * 1000;
          log(`osu! pidió esperar (429): pausa de ${segundos} s en las descargas`);
        }
        resolver(respuesta);
      }, rechazar)
      .finally(() => {
        enCurso -= 1;
        atenderCola();
      });
  }
}

// Acceso de solo lectura a datos públicos ("client credentials", alcance "public"). Dura
// ~1 día; se pide de nuevo al vencer. El ID y el secreto están en tu computadora
// (credenciales.json, junto a los ajustes), nunca en la carpeta del proyecto.
let pidiendoToken = null; // para que varias descargas a la vez pidan un solo token
async function obtenerToken() {
  if (token && token.vence > Date.now() + 60000) return token.valor;
  if (!pidiendoToken) pidiendoToken = pedirToken().finally(() => (pidiendoToken = null));
  return pidiendoToken;
}

async function pedirToken() {
  const credenciales = leerCredenciales();
  if (!credenciales.clientId || !credenciales.clientSecret) {
    throw new Error(T('faltan el ID y el secreto de cliente'));
  }
  const respuesta = await pedirApi('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: Number(credenciales.clientId),
      client_secret: credenciales.clientSecret,
      grant_type: 'client_credentials',
      scope: 'public',
    }),
  });
  if (!respuesta.ok) {
    if (respuesta.status === 401) anotarComprobacion(false);
    throw new Error(respuesta.status === 401 ? T('el ID o el secreto de cliente no son válidos')
      : T('osu! respondió {codigo} al pedir acceso', { codigo: respuesta.status }));
  }
  anotarComprobacion(true);
  const datos = await respuesta.json();
  token = { valor: datos.access_token, vence: Date.now() + datos.expires_in * 1000 };
  return token.valor;
}

// Descarga la tabla en línea del mapa y los replays del top que falten. Devuelve true si
// bajó algún replay nuevo (hay que importarlo).
// sinFiltro: descargar aunque el marcador no vaya a mostrar partidas de otros (para probar).
async function descargarEnLinea(checksum, idMapa, modo, sinFiltro = false) {
  const ajustes = leerJson(ARCHIVO_AJUSTES) || {};
  if (!ajustes.enLinea) return false;
  if (!(idMapa > 0)) {
    estadoEnLinea = () => T('este mapa no está subido a osu! (sin tabla en línea)');
    return false;
  }
  if (!MODOS.includes(modo)) modo = 'mania';
  // Si el marcador no va a mostrar partidas de otros jugadores, no hace falta descargarlas.
  const queMostrar = ajustes.partidasQueMostrar || 'lazer';
  if (queMostrar === 'mias' && !sinFiltro) {
    estadoEnLinea = () => T('no hace falta: el marcador muestra solo tus partidas');
    return false;
  }
  // (La tabla de lazer solo cuenta si juegas lazer. Con stable, la página decide con la tabla que
  // muestra stable; aquí se descarga igual.)
  const enStable = Boolean(stable);
  if (queMostrar === 'lazer' && !enStable && tablaDeLazer() === 'Local' && !sinFiltro) {
    estadoEnLinea = () => T('no hace falta: tu tabla de {juego} es Local (solo tus partidas)', { juego: 'lazer' });
    return false;
  }
  if (queMostrar === 'lazer' && enStable && stable.tabla === 'local' && !sinFiltro) {
    estadoEnLinea = () => T('no hace falta: tu tabla de {juego} es Local (solo tus partidas)', { juego: 'stable' });
    return false;
  }
  const cuantas = Math.max(1, Math.min(50, Number(ajustes.descargarEnLinea) || 5));
  const carpeta = join(CARPETA_EN_LINEA, checksum);
  mkdirSync(carpeta, { recursive: true });
  const cabeceras = async (aceptar = 'application/json') => ({
    Authorization: `Bearer ${await obtenerToken()}`,
    Accept: aceptar,
    'x-api-version': '20240529', // formato nuevo de los puntajes (total_score, ended_at…)
  });

  // La tabla (el top del mapa en ese modo), guardada hasta 6 h. Un mapa de osu! tiene una tabla
  // por modo (el mismo mapa convertido a taiko, catch o mania).
  // Con stable, el top de stable (legacy_only=1: sin los puntajes de lazer), como su tabla Global;
  // sus replays son de stable y traen su puntaje (ScoreV1). Tabla aparte para no mezclarlas.
  const archivoTabla = join(carpeta, `tabla-${modo}${enStable ? '-stable' : ''}.json`);
  let tabla = leerJson(archivoTabla);
  if (!tabla || Date.now() - tabla.fecha > 6 * 3600 * 1000 || tabla.cuantas < cuantas) {
    const soloStable = enStable ? '&legacy_only=1' : '';
    const respuesta = await pedirApi(`/api/v2/beatmaps/${idMapa}/scores?mode=${modo}&limit=${cuantas}${soloStable}`, { headers: await cabeceras() });
    if (!respuesta.ok) throw new Error(T('osu! respondió {codigo} al pedir la tabla del mapa', { codigo: respuesta.status }));
    tabla = { fecha: Date.now(), cuantas, puntajes: (await respuesta.json()).scores || [] };
    writeFileSync(archivoTabla, JSON.stringify(tabla));
  }

  // Los replays que falten, todos a la vez (el control de peticiones los reparte: hasta 6
  // juntos y como mucho 50 cada 70 s). Si cambias de mapa, los que no salieron no se piden.
  const faltan = [];
  for (const puntaje of tabla.puntajes.slice(0, cuantas)) {
    const osr = join(carpeta, `${puntaje.id}.osr`);
    if (existsSync(osr) || existsSync(`${osr}.sin-replay`)) continue;
    if (puntaje.has_replay === false || puntaje.replay === false) writeFileSync(`${osr}.sin-replay`, '');
    else faltan.push(puntaje);
  }
  let nuevos = 0;
  const errores = [];
  const cabecerasReplay = faltan.length ? await cabeceras('*/*') : null;
  await Promise.all(faltan.map(async (puntaje) => {
    const osr = join(carpeta, `${puntaje.id}.osr`);
    try {
      const respuesta = await pedirApi(`/api/v2/scores/${puntaje.id}/download`, {
        headers: cabecerasReplay,
        cancelar: () => mapaElegido !== checksum,
      });
      if (!respuesta) return; // cambiaste de mapa
      if (respuesta.status === 404) {
        writeFileSync(`${osr}.sin-replay`, ''); // osu! no tiene el replay de ese puntaje
        return;
      }
      if (!respuesta.ok) throw new Error(T('osu! respondió {codigo} al descargar un replay', { codigo: respuesta.status }));
      const datos = Buffer.from(await respuesta.arrayBuffer());
      writeFileSync(join(carpeta, `${puntaje.id}.json`), JSON.stringify(puntaje));
      writeFileSync(osr, datos);
      nuevos += 1;
    } catch (error) {
      errores.push(error);
    }
  }));
  if (errores.length && !nuevos) throw errores[0];
  if (errores.length) log(`Partidas en línea: ${errores.length} replays no se pudieron bajar (${errores[0].message})`);
  const conReplay = tabla.puntajes.slice(0, cuantas).filter((p) => existsSync(join(carpeta, `${p.id}.osr`))).length;
  const total = Math.min(cuantas, tabla.puntajes.length);
  estadoEnLinea = () => T('{n} de {total} replays del top ({modo}); nuevos: {nuevos}', { n: conReplay, total, modo, nuevos });
  if (nuevos) log(`Partidas en línea: ${nuevos} replays nuevos del top (${modo})`);
  return nuevos > 0;
}

// El número de usuario de un jugador por su nombre. Primero lo guardado: jugadores.json (lo
// que ya se preguntó) y las tablas en línea descargadas. Si no está y la descarga en línea está
// activada, se pregunta a osu! UNA vez (GET /users/<nombre>?key=username) y se guarda.
const ARCHIVO_JUGADORES = join(CARPETA_EN_LINEA, 'jugadores.json');
const sinNumero = new Set(); // nombres que osu! no conoce (en esta sesión no se vuelven a pedir)
async function idDeJugador(nombre) {
  const clave = nombre.trim().toLowerCase();
  if (!clave) return 0;
  const guardados = leerJson(ARCHIVO_JUGADORES) || {};
  if (guardados[clave] > 1) return guardados[clave];
  try {
    for (const carpeta of readdirSync(CARPETA_EN_LINEA)) {
      if (carpeta.endsWith('.json')) continue;
      for (const tabla of readdirSync(join(CARPETA_EN_LINEA, carpeta)).filter((n) => /^tabla.*\.json$/.test(n))) {
        for (const p of leerJson(join(CARPETA_EN_LINEA, carpeta, tabla))?.puntajes || []) {
          const id = p.user?.id || p.user_id;
          if ((p.user?.username || '').trim().toLowerCase() === clave && id > 1) return id;
        }
      }
    }
  } catch {} // sin carpeta de descargas todavía
  if (sinNumero.has(clave) || !(leerJson(ARCHIVO_AJUSTES) || {}).enLinea) return 0;
  try {
    const respuesta = await pedirApi(`/api/v2/users/${encodeURIComponent(nombre.trim())}?key=username`, {
      headers: { Authorization: `Bearer ${await obtenerToken()}`, Accept: 'application/json' },
    });
    const id = respuesta?.ok ? (await respuesta.json()).id || 0 : 0;
    if (id > 1) {
      mkdirSync(CARPETA_EN_LINEA, { recursive: true });
      writeFileSync(ARCHIVO_JUGADORES, JSON.stringify({ ...(leerJson(ARCHIVO_JUGADORES) || {}), [clave]: id }));
      return id;
    }
    sinNumero.add(clave);
  } catch (error) {
    log(`No se pudo preguntar el número de ${nombre}: ${error.message}`);
  }
  return 0;
}

// ---------------------------------------------------------------------
//  2) Conexión con tosu (se reconecta sola)
// ---------------------------------------------------------------------

let conectadoATosu = false;
function conectarTosu() {
  const socket = new WebSocket(TOSU);
  socket.onopen = () => {
    conectadoATosu = true;
    socket.send(`applyFilters:${JSON.stringify(FILTROS)}`);
    log('Conectado a tosu.');
  };
  socket.onmessage = (mensaje) => {
    try {
      alRecibirDeTosu(JSON.parse(mensaje.data));
    } catch (error) {
      log('Error procesando datos de tosu:', error.message);
    }
  };
  socket.onclose = () => {
    if (conectadoATosu) log('Se perdió la conexión con tosu; reintentando…');
    conectadoATosu = false;
    sinCancionesDesde = null;
    setTimeout(conectarTosu, 2000);
  };
  socket.onerror = () => {}; // el cierre ya se encarga de reintentar
}

// ---------------------------------------------------------------------
//  3) Entregar las partidas al overlay
//     GET /fantasmas/<checksum>?cliente=lazer&max=5
// ---------------------------------------------------------------------

function leerPartidas(checksum) {
  const carpeta = join(CARPETA, checksum);
  if (!existsSync(carpeta)) return [];
  const partidas = [];
  for (const nombre of readdirSync(carpeta)) {
    if (!nombre.endsWith('.json')) continue;
    try {
      const partida = JSON.parse(readFileSync(join(carpeta, nombre), 'utf8'));
      if (tieneNotas(partida)) partidas.push(partida); // (las de antes del 2026-12-16 sin notas, fuera)
    } catch {
      // archivo dañado: lo saltamos
    }
  }
  return partidas;
}

// ¿Es tuya esta partida? Por el número de usuario si se sabe (0 o 1 = desconocido: las de
// stable solo guardan el nombre); si no, por tu nombre actual o tus nombres anteriores.
function esMia(partida, id, nombres) {
  if (partida.jugador?.id > 1 && id > 0) return partida.jugador.id === id;
  return nombres.includes((partida.jugador?.nombre || '').trim().toLowerCase());
}

// La tabla que tienes elegida en lazer (BeatmapDetailTab de game.ini): Local, Global…
// lazer guarda game.ini apenas cambia (osu!framework: QueueBackgroundSave).
function tablaDeLazer() {
  try {
    const ini = readFileSync(join(carpetasDeLazer().datos, 'game.ini'), 'utf8');
    return /^BeatmapDetailTab\s*=\s*(\w+)/m.exec(ini)?.[1] || 'Local';
  } catch {
    return 'Local';
  }
}

// El puntaje con que lazer ordena una partida: el que guardó (en las de stable, una
// conversión) o, si es una partida grabada aquí, su final.
function puntajeSegunLazer(partida) {
  return partida.lazer?.puntaje > 0 ? partida.lazer.puntaje : partida.final.puntaje;
}

// La fecha del archivo más nuevo de la página del marcador (html, css, js…).
const CARPETA_PAGINA = join(RAIZ, 'overlays', 'marcador-fantasma');
function versionDeLaPagina() {
  let masNuevo = 0;
  const recorrer = (carpeta) => {
    for (const entrada of readdirSync(carpeta, { withFileTypes: true })) {
      const ruta = join(carpeta, entrada.name);
      if (entrada.isDirectory()) recorrer(ruta);
      else masNuevo = Math.max(masNuevo, statSync(ruta).mtimeMs);
    }
  };
  try {
    recorrer(CARPETA_PAGINA);
  } catch {}
  return Math.round(masNuevo);
}

// Un archivo JSON, o null si no existe o está dañado.
function leerJson(ruta) {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    return null;
  }
}

function responder(res, codigo, datos) {
  res.writeHead(codigo, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(datos));
}

// Las páginas que sirve el grabador: el marcador (la misma que sirve tosu; en Windows así no
// hace falta tocar la carpeta "static" de tosu) y la configuración. tosu acepta la conexión de
// una página de 127.0.0.1 en cualquier puerto (compara solo el nombre: isAllowedIP de tosu).
//   http://127.0.0.1:24051/marcador-fantasma/   http://127.0.0.1:24051/configuracion/
const PAGINAS = {
  'marcador-fantasma': join(RAIZ, 'overlays', 'marcador-fantasma'),
  configuracion: join(RAIZ, 'servicios', 'configuracion'),
};
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

// Devuelve false si la dirección no es de una de esas páginas.
function servirPagina(res, url) {
  const [, pagina, ...resto] = url.pathname.split('/');
  const carpeta = PAGINAS[pagina];
  if (!carpeta) return false;
  if (url.pathname === `/${pagina}`) {
    res.writeHead(301, { Location: `/${pagina}/${url.search}` }); // sin la barra, los js y css no cargan
    res.end();
    return true;
  }
  let relativa = '';
  try {
    relativa = decodeURIComponent(resto.join('/')) || 'index.html';
  } catch {}
  const ruta = normalize(join(carpeta, relativa));
  // Nada fuera de la carpeta de la página ("../" y parecidos).
  if (!relativa || !ruta.startsWith(carpeta + sep)) {
    responder(res, 404, { error: 'no existe' });
    return true;
  }
  try {
    const archivo = statSync(ruta).isDirectory() ? join(ruta, 'index.html') : ruta;
    const datos = readFileSync(archivo);
    res.writeHead(200, {
      'Content-Type': TIPOS[extname(archivo).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store', // siempre la versión actual (ver /version-pagina)
    });
    res.end(datos);
  } catch {
    responder(res, 404, { error: 'no existe' });
  }
  return true;
}

// Los cambios (ajustes, credenciales) solo se aceptan desde esta computadora y desde las páginas
// del grabador: una página web cualquiera que abras en el navegador no puede cambiar nada.
//   Host:   127.0.0.1 o localhost con este puerto (evita el "DNS rebinding").
//   Origin: ninguno (un programa) o una página de aquí.
//   Cuerpo: JSON (una página de otro sitio no puede mandarlo sin permiso).
function esDeEstaComputadora(req) {
  const propios = [`127.0.0.1:${PUERTO}`, `localhost:${PUERTO}`];
  const host = (req.headers.host || '').toLowerCase();
  const origen = (req.headers.origin || '').toLowerCase();
  const tipo = (req.headers['content-type'] || '').toLowerCase();
  return propios.includes(host) &&
    (!origen || propios.some((p) => origen === `http://${p}`)) &&
    tipo.startsWith('application/json');
}

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    let texto = '';
    req.on('data', (trozo) => {
      texto += trozo;
      if (texto.length > 65536) {
        rechazar(new Error('demasiado grande'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolver(texto ? JSON.parse(texto) : {});
      } catch {
        rechazar(new Error('no es JSON'));
      }
    });
    req.on('error', rechazar);
  });
}

// POST /ajustes {clave: valor…} · POST /credenciales {clientId?, clientSecret?} · POST /credenciales/borrar
async function atenderCambio(req, res, seccion, accion) {
  if (!esDeEstaComputadora(req)) return responder(res, 403, { error: 'solo desde esta computadora' });
  let cuerpo;
  try {
    cuerpo = await leerCuerpo(req);
  } catch (error) {
    return responder(res, 400, { error: error.message });
  }
  try {
    if (seccion === 'ajustes' && !accion) return responder(res, 200, cambiarAjustes(cuerpo));
    if (seccion === 'credenciales' && !accion) {
      guardarCredenciales(cuerpo);
      token = null; // el acceso viejo era de las credenciales anteriores
      log('Credenciales de osu! guardadas (solo en esta computadora).');
      return responder(res, 200, hayCredenciales());
    }
    if (seccion === 'credenciales' && accion === 'borrar') {
      borrarCredenciales();
      token = null;
      log('Credenciales de osu! borradas.');
      return responder(res, 200, hayCredenciales());
    }
  } catch (error) {
    return responder(res, 500, { error: error.message });
  }
  return responder(res, 404, { error: 'no existe' });
}

// Prueba de la descarga en línea, sin tosu:
//   node servicios/grabador.mjs --probar-en-linea <md5> <idMapa> [modo: osu, taiko, fruits o mania]
// Con --stable <carpeta de osu!> al final, como si jugaras stable (top de stable e importador de stable).
const indiceProbar = process.argv.indexOf('--probar-en-linea');
if (indiceProbar !== -1) {
  const [checksum, idMapa, modo] = process.argv.slice(indiceProbar + 1);
  const indiceStable = process.argv.indexOf('--stable');
  if (indiceStable !== -1) stable = { carpeta: process.argv[indiceStable + 1], archivoMapa: null };
  mapaElegido = checksum;
  try {
    const nuevos = await descargarEnLinea(checksum, Number(idMapa), modo || 'mania', true);
    log(`Resultado: ${estadoEnLinea?.()}`);
    if (nuevos && importarActivado) await importar(checksum);
  } catch (error) {
    log(`Error: ${error.message}`);
  }
  process.exit(0);
}

// Modo prueba: pasar una grabación del espía como si viniera de tosu, y salir.
const indiceReproducir = process.argv.indexOf('--reproducir');
if (indiceReproducir !== -1) {
  importarActivado = false;
  const archivo = process.argv[indiceReproducir + 1];
  for (const linea of readFileSync(archivo, 'utf8').split('\n')) {
    if (!linea.trim()) continue;
    const { canal, ms, ...datos } = JSON.parse(linea);
    if (canal === 'v2') alRecibirDeTosu(datos);
  }
  log('Reproducción terminada.');
  process.exit(0);
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const [seccion, checksum] = url.pathname.split('/').filter(Boolean);

    if (req.method === 'POST') return atenderCambio(req, res, seccion, checksum);
    if (req.method !== 'GET' && req.method !== 'HEAD') return responder(res, 405, { error: 'solo GET y POST' });
    if (url.pathname === '/') {
      res.writeHead(302, { Location: '/configuracion/' });
      return res.end();
    }
    if (servirPagina(res, url)) return;

    if (seccion === 'fantasmas' && /^[0-9a-f]{32}$/.test(checksum || '')) {
      // Si justo se están importando los replays de este mapa, esperar (máx. 8 s) la parte rápida.
      const enCurso = importacionesRapidas.get(checksum);
      if (enCurso) await Promise.race([enCurso, new Promise((r) => setTimeout(r, 8000))]);

      // Qué partidas: las tuyas, las de otros jugadores (el top: replays descargados en lazer
      // o de la tabla en línea) o todas. Con quien=lazer, según la tabla que tienes elegida en
      // lazer: Local → las tuyas; Global, País, Amigos… → las de otros. Cada grupo con su
      // límite, las mejores según lazer (su puntaje guardado).
      //   ?quien=lazer|mias|otros|todas &max=N (tuyas) &maxOtros=M &id=<tu id> &nombres=a,b
      //   &modo=osu|taiko|fruits|mania: solo las de ese modo (un mapa de osu! se puede jugar en
      //   los cuatro). Las partidas sin "modo" son de antes del 2026-11-30: todas de mania.
      const parametro = (nombre) => url.searchParams.get(nombre);
      const cliente = parametro('cliente');
      const modo = parametro('modo');
      const tabla = tablaDeLazer();
      let quien = parametro('quien') || 'todas';
      if (quien === 'lazer') quien = tabla === 'Local' ? 'mias' : 'otros';
      const id = Number(parametro('id')) || 0;
      const nombres = (parametro('nombres') || '').split(',').map((n) => n.trim().toLowerCase()).filter(Boolean);
      const mejores = (lista, n) => lista.sort((a, b) => puntajeSegunLazer(b) - puntajeSegunLazer(a)).slice(0, n);
      const leidas = leerPartidas(checksum);
      const todas = quitarRepetidas(leidas.filter((p) =>
        p.final && (!cliente || p.cliente === cliente) && (!modo || (p.modo || 'mania') === modo)));
      const mias = todas.filter((p) => esMia(p, id, nombres));
      const otras = todas.filter((p) => !esMia(p, id, nombres));
      const partidas = [
        ...(quien !== 'otros' ? mejores(mias, Number(parametro('max')) || AJUSTES_POR_DEFECTO.cantidadMias) : []),
        ...(quien !== 'mias' ? mejores(otras, Number(parametro('maxOtros')) || AJUSTES_POR_DEFECTO.cantidadOtros) : []),
      ];
      // El número de usuario de cada jugador con partidas en este mapa (aunque no se muestren):
      // la foto de la entrada naranja en el replay de otro jugador (tosu solo da su nombre).
      const ids = {};
      for (const p of leidas) {
        const nombre = (p.jugador?.nombre || '').trim().toLowerCase();
        if (nombre && p.jugador?.id > 1) ids[nombre] = p.jugador.id;
      }
      return responder(res, 200, { partidas, quien, tabla, ids, version: novedades.get(checksum) || 0 });
    }

    // GET /jugador/<nombre> → { id }: el número de usuario de un jugador (para la foto en el
    // replay de otro jugador, en cualquier modo: tosu solo da el nombre).
    if (seccion === 'jugador' && checksum) {
      let nombre = '';
      try {
        nombre = decodeURIComponent(checksum);
      } catch {}
      return responder(res, 200, { id: await idDeJugador(nombre) });
    }

    // GET /novedades/<checksum> → { version }: cambia cuando llegan replays nuevos de ese mapa
    // (el top en línea, que se descarga al empezar a jugar). La página vuelve a pedir los
    // fantasmas si es mayor que la "version" que le dio /fantasmas.
    if (seccion === 'novedades' && /^[0-9a-f]{32}$/.test(checksum || '')) {
      return responder(res, 200, { version: novedades.get(checksum) || 0, descargando: descargasEnCurso.has(checksum) });
    }

    // GET /en-linea/probar → ¿sirven tu ID y secreto de cliente? (botón de la configuración)
    if (seccion === 'en-linea' && checksum === 'probar') {
      token = null;
      try {
        await obtenerToken();
        return responder(res, 200, { ok: true });
      } catch (error) {
        // (fetch dice "fetch failed" o un tiempo agotado si no hay internet.)
        const sinConexion = error.name === 'TypeError' || error.name === 'TimeoutError';
        return responder(res, 200, { ok: false, error: sinConexion ? T('no hay conexión con osu.ppy.sh') : error.message });
      }
    }

    // GET /version-pagina → { version }: cambia si cambian los archivos de la página del
    // marcador. La página se recarga sola (OBS la deja abierta con la versión vieja).
    if (seccion === 'version-pagina') return responder(res, 200, { version: versionDeLaPagina() });

    // Los textos en el idioma elegido (textos.mjs): GET /textos → JSON, para el marcador (que también
    // lo puede servir tosu); GET /textos.js → lo mismo como script, para la página de configuración.
    if (seccion === 'textos') return responder(res, 200, textosParaLaPagina());
    if (seccion === 'textos.js') {
      res.writeHead(200, { 'Content-Type': TIPOS['.js'], 'Cache-Control': 'no-store' });
      return res.end(`ponerTextos(${JSON.stringify(textosParaLaPagina())});`);
    }

    // GET /version-nueva → { actual, nueva, enlace }: si hay que avisar de una versión nueva (nueva:
    // null si no). GET /donaciones → { enlace } (null: sin botón). Ver actualizacion.mjs.
    if (seccion === 'version-nueva') return responder(res, 200, await versionNueva());
    if (seccion === 'donaciones') return responder(res, 200, { enlace: ENLACE_DONACIONES });

    // GET /hud → dónde dibuja lazer su marcador (lo calcula el importador desde tu skin).
    if (seccion === 'hud') return responder(res, 200, leerJson(ARCHIVO_HUD) || {});

    // GET /ajustes → tus ajustes del marcador, tal cual están guardados ({} si nunca abriste la
    // configuración; el marcador completa con config.js). ?completos=1 → con los valores por
    // defecto donde falte algo (para la página de configuración). ?porDefecto=1 → los de fábrica.
    if (seccion === 'ajustes') {
      if (url.searchParams.has('porDefecto')) return responder(res, 200, AJUSTES_POR_DEFECTO);
      return responder(res, 200, url.searchParams.has('completos') ? ajustesCompletos() : ajustesGuardados());
    }

    // GET /credenciales → { id, secreto, comprobada }: si están guardados y si osu! los aceptó. Los
    // valores nunca salen de aquí.
    if (seccion === 'credenciales') return responder(res, 200, hayCredenciales());

    if (seccion === 'estado') {
      return responder(res, 200, {
        grabando: Boolean(intento),
        mapa: intento?.mapa || null,
        muestras: intento?.muestras.length || 0,
        enLinea: describirEnLinea(),
        carpeta: CARPETA,
        tosu: conectadoATosu,
        // El juego abierto ('stable' o 'lazer'), o null si tosu no manda nada desde hace 5 s.
        juego: juegoAbierto(),
        tosuAtascado: tosuAtascado(),
        // Los instalados: { stable, lazer } (ver juegos.mjs).
        juegos: await juegosDetectados(),
        stableAbierto: stable ? { skin: stable.skin } : null,
        ultimoAviso,
        importador: importarActivado,
        lazerIlegible,
      });
    }

    responder(res, 404, { error: 'no existe' });
  })
  .listen(PUERTO, '127.0.0.1', () => {
    log(`Grabador listo en http://127.0.0.1:${PUERTO}  (partidas en ${CARPETA})`);
    if (importarActivado) importar('solo-hud'); // leer ya dónde dibuja lazer su marcador
    conectarTosu();
  });
