// Las partidas anteriores ("fantasmas"): traerlas del grabador y calcular
// qué puntaje tenía cada una en un momento dado de la canción.

// Qué partidas (config.partidasQueMostrar): 'lazer' (según la tabla elegida en lazer: Local →
// las tuyas; Global… → las de otros jugadores), 'mias', 'otros' o 'todas'. Cada grupo con su
// límite. Para saber cuáles son tuyas, el grabador usa tu número y tus nombres.
// Solo las del modo que juegas (`modo`: osu, taiko, fruits o mania).
// Devuelve { partidas, quien, tabla }.
// quienForzado: con stable, la tabla que muestra stable ('mias' u 'otros'; ver principal.js).
async function cargarFantasmas(config, checksum, cliente, perfil, modo, quienForzado) {
  const parametros = new URLSearchParams({
    quien: quienForzado || config.partidasQueMostrar || 'lazer',
    // Solo tu misma velocidad: se piden todas (hasta 50 por grupo) y se eligen al saber tu velocidad.
    max: config.compararMods === 'mismaVelocidad' ? 50 : config.cantidadMias,
    maxOtros: config.compararMods === 'mismaVelocidad' ? 50 : config.cantidadOtros,
    id: perfil?.id || 0,
    nombres: [perfil?.name, ...(config.misNombres || [])].filter(Boolean).join(','),
  });
  if (config.soloMismoCliente && cliente) parametros.set('cliente', cliente);
  if (modo) parametros.set('modo', modo);
  try {
    const respuesta = await fetch(`${config.direccionGrabador}/fantasmas/${checksum}?${parametros}`);
    if (!respuesta.ok) return { partidas: [] };
    return await respuesta.json();
  } catch {
    return { partidas: [] }; // el grabador no está abierto: jugamos sin fantasmas
  }
}

// El modo que se juega (osu, taiko, fruits o mania), con lo que manda tosu. Un mapa de taiko,
// catch o mania se juega siempre en su modo; solo los de osu! se convierten al modo elegido
// (settings.mode). Antes mandaba settings.mode: en stable es el modo elegido en la selección de
// canciones, y un mapa de catch con mania elegido pedía partidas de mania (pasó el 2026-12-01 con
// Los! Los! Los! [Major]: sin partidas de otros jugadores). play.mode no sirve al empezar: en la
// pantalla de carga vale "osu".
function modoQueSeJuega(d, anterior) {
  const delMapa = d.beatmap?.mode?.name;
  if (delMapa && delMapa !== 'osu') return delMapa;
  return d.settings?.mode?.name || (d.state?.name === 'play' && d.play?.mode?.name) || delMapa || anterior;
}

// Cuántas notas llevas juzgadas (Perfect, Great, Good, Ok, Meh y Miss).
// null si tosu no lo dice (por ejemplo, en la demo).
function juiciosHechos(hits) {
  if (!hits) return null;
  return ['geki', '300', 'katu', '100', '50', '0'].reduce((suma, tipo) => suma + (hits[tipo] || 0), 0);
}

// Qué tenía la partida anterior en este momento de la tuya.
//
// Si la partida guardada sabe cuántos juicios llevaba en cada muestra (6.º valor),
// comparamos "después del mismo número de notas". tosu lee tus juicios en el mismo
// instante que tu puntaje, así que la comparación es justa aunque tosu llegue con
// retraso (hasta ~300 ms). Si no lo sabe (partidas grabadas antes), comparamos por
// tiempo de la canción (t, en ms).
//
// Termina con los números que lazer tiene guardados para esa partida (los que muestra en
// sus resultados), para que el orden final coincida con el de lazer. Las partidas de
// stable que importó lazer tienen un puntaje "convertido" que difiere hasta ~1.5 % del
// simulado; la curva simulada se ajusta para llegar a ese número. Devuelve además
// `simulado`: el puntaje sin ajustar, y `rango`: entre qué puntajes y combos (sin ajustar)
// puede estar alguien con esas notas (sirven para reconocer el replay que estás viendo).
//
// Muestras de la versión 3 (importador): cada una guarda cómo quedó todo justo después de la
// nota N y justo antes de la N+1 (los ticks de slider, droplets… suman puntaje y combo pero no
// cuentan como nota). En vivo, con N notas, estás en algún punto entre los dos: se muestra la
// mitad. (Antes, el final: el replay que veías iba hasta un slider por delante de ti.)
function valoresEn(partida, t, juicios) {
  const vacio = { puntaje: 0, precision: 100, combo: 0, simulado: 0, comboActual: 0, rango: { puntaje: [0, 0], combo: [0, 0] } };
  const muestras = partida.muestras || [];
  if (muestras.length === 0 || t === -Infinity || juicios === 0) return vacio;

  const porJuicios = typeof juicios === 'number' && muestras[0].length >= 6;
  const columna = porJuicios ? 5 : 0;
  const valor = porJuicios ? juicios : t;
  if (valor < muestras[0][columna]) return vacio;

  // Búsqueda binaria: la última muestra con muestras[i][columna] <= valor.
  let bajo = 0;
  let alto = muestras.length - 1;
  while (bajo < alto) {
    const medio = (bajo + alto + 1) >> 1;
    if (muestras[medio][columna] <= valor) bajo = medio;
    else alto = medio - 1;
  }

  const final = partida.final || {};
  const lazer = partida.lazer?.puntaje > 0 ? partida.lazer : null;

  // Pasado el final de la canción, el resultado final (el de lazer, si lo hay).
  if (bajo === muestras.length - 1 && partida.final) {
    const fin = lazer || final;
    const [, puntajeFinal, , comboFinal] = muestras[muestras.length - 1];
    const rango = { puntaje: [puntajeFinal, puntajeFinal], combo: [comboFinal, comboFinal] };
    return { puntaje: fin.puntaje, precision: fin.precision, combo: fin.comboMaximo, simulado: final.puntaje, comboActual: comboFinal, rango };
  }

  const muestra = muestras[bajo];
  const conTramo = porJuicios && muestra.length >= 9; // versión 3
  const [, puntajeFin, precision, comboFin, maximoFin] = muestra;
  const [puntajeIni, comboIni, maximoIni] = conTramo ? muestra.slice(6, 9) : [puntajeFin, comboFin, maximoFin];
  const puntaje = Math.round((puntajeIni + puntajeFin) / 2);
  const comboActual = Math.round((comboIni + comboFin) / 2);
  const comboMaximo = Math.round((maximoIni + maximoFin) / 2);
  const rango = { puntaje: [puntajeIni, puntajeFin], combo: [comboIni, comboFin] };
  if (!lazer || !(final.puntaje > 0)) return { puntaje, precision, combo: comboMaximo, simulado: puntaje, comboActual, rango };

  // Ajustar la curva para que termine en los números de lazer. El puntaje y la precisión se
  // corren de a poco: al principio los simulados (la misma escala que tu puntaje en vivo), al
  // final los de lazer. (Antes el puntaje iba en proporción desde la primera nota: una partida
  // de stable con un convertido 3.5 % más alto empezaba 3.5 % inflada y le ganaba al inicio a
  // un 100 % — visto el 2026-11-30 con saragi en EVERYTHING BLACK.) El combo, en proporción.
  const ultima = muestras[muestras.length - 1];
  const avance = ultima[columna] > 0 ? muestras[bajo][columna] / ultima[columna] : 1;
  const proporcionCombo = final.comboMaximo > 0 ? lazer.comboMaximo / final.comboMaximo : 1;
  return {
    puntaje: Math.round(puntaje * (1 + (lazer.puntaje / final.puntaje - 1) * avance)),
    // (Sin pasar de 100 %: un fantasma perfecto hasta ahora, con la precisión de osu! un poco más
    // alta que la simulada, salía con 100,01 % — visto el 2026-11-30 con xootynator.)
    precision: Math.min(100, Math.max(0, precision + (lazer.precision - final.precision) * avance)),
    combo: Math.round(comboMaximo * proporcionCombo),
    simulado: puntaje,
    comboActual,
    rango,
  };
}

// En un replay, la entrada naranja (la del replay) con la misma corrección que los fantasmas.
// lazer muestra en su lista y en sus resultados el puntaje que guardó, pero al reproducir el
// replay lo calcula de nuevo, y en partidas viejas (sobre todo las de stable, convertidas) sale
// distinto: hasta ~7 % en taiko. Los fantasmas terminan en el guardado; sin esto, viendo el
// replay del #1, la entrada naranja podía terminar 4.ª (visto por el usuario el 2026-12-17).
//   vivo: { puntaje, precision, combo } de tosu, sin corregir;
//   partida: el fantasma de este mismo replay (ver partidaDelReplay en principal.js), o null;
//   guardado: el puntaje que tosu mandó al empezar el replay (0 = no se sabe);
//   terminado: ya pasó la última nota (sirve cuando no hay fantasma del replay).
function corregirReplay(vivo, partida, juicios, guardado, terminado) {
  const muestras = partida?.muestras || [];
  const porJuicios = typeof juicios === 'number' && muestras.length > 0 && muestras[0].length >= 6;
  const total = porJuicios ? muestras[muestras.length - 1][5] : 0;
  const lazer = partida?.lazer?.puntaje > 0 ? partida.lazer : null;

  // Al final, el puntaje guardado: el mismo número que muestra la lista de lazer.
  if (guardado > 0 && (terminado || (total > 0 && juicios >= total))) {
    const mismo = lazer && lazer.puntaje === guardado;
    return {
      puntaje: guardado,
      precision: mismo ? lazer.precision : vivo.precision,
      combo: mismo ? lazer.comboMaximo : vivo.combo,
    };
  }
  // Mientras tanto, de a poco, como los fantasmas (ver valoresEn).
  const final = partida?.final;
  if (!lazer || !(final?.puntaje > 0) || !(total > 0)) return vivo;
  const avance = Math.min(1, juicios / total);
  return {
    puntaje: Math.round(vivo.puntaje * (1 + (lazer.puntaje / final.puntaje - 1) * avance)),
    precision: Math.min(100, Math.max(0, vivo.precision + (lazer.precision - final.precision) * avance)),
    combo: vivo.combo,
  };
}

// ¿Es tuyo este jugador? Por su número de usuario si se sabe (id 0 o 1 = desconocido: las
// partidas de stable solo guardan el nombre); si no, por tu nombre o tus nombres anteriores.
function esMio(config, nombre, id, perfil) {
  if (id > 1 && perfil?.id) return id === perfil.id;
  const n = (nombre || '').trim().toLowerCase();
  if (!n) return false;
  const mios = [perfil?.name, ...(config.misNombres || [])].map((x) => (x || '').trim().toLowerCase());
  return mios.includes(n);
}

// Nombre que se muestra para una partida anterior: el del jugador si es de otra persona
// que la de la entrada naranja; si es de la misma, la fecha (o su nombre).
// La fecha va sin hora: "28/11" (en inglés "Nov 28"; en japonés y chino "11月28日"), o solo el año
// ("2023") si tiene más de un año.
function etiquetaFantasma(config, partida, mismaPersona) {
  const deQuien = partida.jugador?.nombre;
  if (deQuien && !mismaPersona) return deQuien;
  if (config.etiquetaFantasma === 'nombre' && deQuien) return deQuien;
  const f = new Date(partida.fecha);
  if (Date.now() - f.getTime() > 365 * 24 * 3600 * 1000) return String(f.getFullYear());
  if (TEXTOS.idioma !== 'es') return new Intl.DateTimeFormat(TEXTOS.idioma, { month: 'short', day: 'numeric' }).format(f);
  const dos = (n) => String(n).padStart(2, '0');
  return `${dos(f.getDate())}/${dos(f.getMonth() + 1)}`;
}

// ---------------------------------------------------------------------
//  Mods: el multiplicador de puntaje, con la misma cuenta que lazer en mania
//  (ManiaScoreMultiplierCalculator.cs). Varios mods se multiplican.
// ---------------------------------------------------------------------

const MULTIPLICADOR_MANIA = { EZ: 0.5, NF: 0.5, NR: 0.9, DA: 0.5, CS: 0.9, HO: 0.9, WU: 0.5, WD: 0.5, AS: 0.5 };

// Las siglas de unos mods: de la lista de tosu (textos u objetos con "acronym") o de un nombre
// como "HTMRCL" o "4KHT".
function siglasDeMods(lista, nombre) {
  if (Array.isArray(lista) && lista.length) {
    return lista.map((m) => (typeof m === 'string' ? m : m?.acronym || '')).filter(Boolean);
  }
  return String(nombre || '').toUpperCase().match(/\d+K|[A-Z0-9]{2}/g) || [];
}

// fecha: la de la partida (los mods de teclas valían 1.0 antes del 2025-07-18).
function multiplicadorMania(siglas, velocidad, fecha) {
  let multiplicador = 1;
  for (const sigla of siglas) {
    if (sigla === 'HT' || sigla === 'DC') {
      // Según la velocidad, redondeada hacia abajo a 0.1: 0.75x → 0.3, 0.8x → 0.4, 0.5x → 0.1.
      multiplicador *= 0.6 + (Math.trunc((velocidad || 0.75) * 10) / 10 - 1);
    } else if (/^\d+K$/.test(sigla)) {
      multiplicador *= fecha && new Date(fecha) < new Date('2025-07-18T00:00:00Z') ? 1 : 0.9;
    } else {
      multiplicador *= MULTIPLICADOR_MANIA[sigla] ?? 1;
    }
  }
  return multiplicador;
}

// Mania en osu! STABLE (ScoreV1; ManiaLegacyScoreSimulator, como MultiplicadorV1 en Stable.cs):
// NF 0.5 (sin ScoreV2), EZ 0.5, HT/DC 0.5 a cualquier velocidad; DT y los demás, 1. (Los mods de
// teclas solo cuentan en mapas convertidos y dependen del mapa: aquí, 1.) ScoreV1 de mania es
// proporcional al multiplicador: "ajustar" es exacto.
function multiplicadorManiaStable(siglas) {
  const scoreV2 = siglas.includes('SV2') || siglas.includes('V2');
  let multiplicador = 1;
  for (const sigla of siglas) {
    if (sigla === 'NF') multiplicador *= scoreV2 ? 1 : 0.5;
    else if (sigla === 'EZ' || sigla === 'HT' || sigla === 'DC') multiplicador *= 0.5;
  }
  return multiplicador;
}

// El de una partida guardada: el que calculó el importador (con el código de lazer, o el de
// ScoreV1 si es de stable) o, si no lo trae (grabadas, importadas antes), con la cuenta de su cliente.
function multiplicadorDePartida(partida) {
  const mods = partida.mods || {};
  if (mods.multiplicador > 0) return mods.multiplicador;
  const siglas = siglasDeMods(null, mods.nombre);
  if (partida.cliente === 'stable') return multiplicadorManiaStable(siglas);
  return multiplicadorMania(siglas, mods.velocidad || 1, partida.fecha);
}

// El tuyo, en vivo (play.mods de tosu: nombre, lista y velocidad). cliente: 'stable' → ScoreV1.
function multiplicadorEnVivo(mods, cliente) {
  const siglas = siglasDeMods(mods?.array, mods?.name);
  if (cliente === 'stable') return multiplicadorManiaStable(siglas);
  return multiplicadorMania(siglas, mods?.rate || 1);
}

// Cómo dibujar unos mods, como las pastillas pequeñas de lazer (ModSwitchTiny), del color de
// su tipo (OsuColour.ForModType; tipos sacados de cada mod de lazer): [{ sigla, tipo, extra }].
// El de velocidad (HT, DC, DT, NC) va al final, arriba de la pila, con la velocidad si no es la
// de fábrica ("0,8x"). Sin mods: [{ sigla: 'NM' }].
// (Los 4 modos; un mod con la misma sigla tiene el mismo tipo en todos.)
const TIPO_DE_MOD = {
  EZ: 'reduccion', NF: 'reduccion', HT: 'reduccion', DC: 'reduccion', NR: 'reduccion', SR: 'reduccion',
  HR: 'aumento', SD: 'aumento', PF: 'aumento', DT: 'aumento', NC: 'aumento', FI: 'aumento',
  HD: 'aumento', CO: 'aumento', FL: 'aumento', AC: 'aumento', BL: 'aumento', ST: 'aumento', TC: 'aumento',
  RD: 'conversion', DS: 'conversion', MR: 'conversion', IN: 'conversion', CL: 'conversion',
  DA: 'conversion', CS: 'conversion', HO: 'conversion', TP: 'conversion', AL: 'conversion',
  SG: 'conversion', SW: 'conversion',
  WU: 'diversion', WD: 'diversion', MU: 'diversion', AS: 'diversion', TR: 'diversion', WG: 'diversion',
  SI: 'diversion', GR: 'diversion', DF: 'diversion', BR: 'diversion', AD: 'diversion', NS: 'diversion',
  MG: 'diversion', RP: 'diversion', FR: 'diversion', BU: 'diversion', SY: 'diversion', DP: 'diversion',
  BM: 'diversion', FF: 'diversion', MF: 'diversion',
  AT: 'automatico', CN: 'automatico', RX: 'automatico', AP: 'automatico', SO: 'automatico',
  SV2: 'sistema', TD: 'sistema',
};
const VELOCIDAD_DE_FABRICA = { HT: 0.75, DC: 0.75, DT: 1.5, NC: 1.5 };

// Mods que no se muestran: CL (Classic) solo indica que el puntaje es de stable o con sus
// reglas (pedido del usuario, 2026-12-01). Siguen contando en los multiplicadores.
const MODS_OCULTOS = new Set(['CL']);
function siglasVisibles(siglas) {
  return siglas.filter((sigla) => !MODS_OCULTOS.has(sigla));
}

function modsParaMostrar(siglas, velocidad, idioma) {
  const lista = siglasVisibles(siglas).map((sigla) => ({
    sigla,
    tipo: TIPO_DE_MOD[sigla] || (/^\d+K$/.test(sigla) ? 'conversion' : 'sistema'),
    extra: VELOCIDAD_DE_FABRICA[sigla] && Math.abs(velocidad - VELOCIDAD_DE_FABRICA[sigla]) > 0.001
      ? `${velocidad.toLocaleString(idioma || undefined, { maximumFractionDigits: 2 })}x`
      : '',
  }));
  lista.sort((a, b) => Boolean(VELOCIDAD_DE_FABRICA[a.sigla]) - Boolean(VELOCIDAD_DE_FABRICA[b.sigla]));
  return lista.length ? lista : [{ sigla: 'NM', tipo: 'ninguno', extra: '' }];
}

// Para saber si dos partidas tienen los mismos mods (sin importar el orden) y velocidad.
// (Sin los ocultos: una partida con solo CL cuenta como sin mods.)
function firmaDeMods(siglas, velocidad) {
  return `${siglasVisibles(siglas).sort().join(',')}@${Math.round((velocidad || 1) * 100)}`;
}
