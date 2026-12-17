// Modo demo: inventa un mapa, varias partidas anteriores y una partida
// "en vivo", y manda mensajes con el mismo formato que tosu (cada 150 ms).
// Sirve para ver y ajustar el marcador sin jugar. Es el «Ver un ejemplo» de la configuración.
// cliente: 'stable' (puntajes como los de stable: crecen con el combo) o 'lazer' (hasta 1 000 000).
// Devuelve { cliente, idioma, fantasmas, parar }.
function crearDemo(alRecibir, { cliente = 'lazer', modo = 'osu', idJugador = 0, cantidad = 4 } = {}) {
  const DURACION = 60000; // el mapa dura 60 s
  const CHECKSUM = (cliente === 'stable' ? '1' : '0').repeat(32); // (otro cliente = otro "mapa": se piden sus partidas)
  const TU_NOMBRE = T('Tú');

  // Notas del mapa: momentos en ms, con partes más densas y un descanso.
  const notas = [];
  for (let t = 1000; t < DURACION - 1000; ) {
    const enDescanso = t > 30000 && t < 34000;
    if (!enDescanso) notas.push(t);
    const densidad = t > 40000 ? 9 : t > 15000 ? 7 : 5; // notas por segundo
    t += 1000 / densidad;
  }

  // Juzga una nota según la "habilidad" (0 a 1): 1 = perfecto, 0 = fallo.
  function juzgar(habilidad) {
    const r = Math.random();
    if (r < habilidad * 0.85) return 1;
    if (r < habilidad) return 0.95;
    if (r < habilidad + (1 - habilidad) * 0.5) return 0.65;
    if (r < habilidad + (1 - habilidad) * 0.8) return 0.3;
    return 0;
  }

  // Simula una partida completa y devuelve la función "estado en el momento t".
  function simular(habilidad) {
    const juicios = notas.map(() => juzgar(habilidad));
    return function (t) {
      let suma = 0;
      let cantidad = 0;
      let combo = 0;
      let comboMaximo = 0;
      let puntosStable = 0;
      for (let i = 0; i < notas.length && notas[i] <= t; i++) {
        suma += juicios[i];
        cantidad += 1;
        puntosStable += juicios[i] * 300 * (1 + (combo * 4) / 25); // como ScoreV1: más combo, más puntos
        combo = juicios[i] === 0 ? 0 : combo + 1;
        comboMaximo = Math.max(comboMaximo, combo);
      }
      return {
        puntaje: Math.round(cliente === 'stable' ? puntosStable : (1000000 * suma) / notas.length),
        precision: cantidad ? Math.round((suma / cantidad) * 10000) / 100 : 100,
        combo,
        comboMaximo,
      };
    };
  }

  // Partidas anteriores, con el mismo formato que guarda el grabador.
  const habilidades = Array.from({ length: cantidad }, (_, i) => 0.965 - (i * 0.04) / Math.max(1, cantidad - 1));
  const fantasmas = habilidades.map((habilidad, i) => {
    const estadoEn = simular(habilidad);
    const muestras = [];
    for (let t = 0; t <= DURACION; t += 150) {
      const e = estadoEn(t);
      muestras.push([t, e.puntaje, e.precision, e.combo, e.comboMaximo]);
    }
    const ultimo = estadoEn(DURACION);
    return {
      cliente,
      checksum: CHECKSUM,
      fecha: new Date(Date.now() - (i + 1) * 86400000 * 1.3).toISOString(),
      // Tuyas (salen con su fecha) y de otros jugadores (con su nombre), intercaladas.
      jugador: i % 2 ? { id: idJugador, nombre: TU_NOMBRE } : { id: 0, nombre: T('Jugador {n}', { n: i / 2 + 1 }) },
      final: { puntaje: ultimo.puntaje, precision: ultimo.precision, comboMaximo: ultimo.comboMaximo },
      muestras,
    };
  });

  // Ciclo: jugar 60 s → resultados 5 s → selección de canción 2 s → otra vez.
  // ?habilidad=0.945 → la partida en vivo siempre igual (para probar un puesto dado)
  const habilidadFija = Number(new URLSearchParams(location.search).get('habilidad')) || 0;
  const habilidadEnVivo = () => habilidadFija || 0.93 + Math.random() * 0.045;
  let enVivo = simular(habilidadEnVivo());
  let inicio = performance.now();
  const temporizador = setInterval(() => {
    const transcurrido = performance.now() - inicio;
    let estado = 'play';
    if (transcurrido > DURACION + 7000) {
      enVivo = simular(habilidadEnVivo());
      inicio = performance.now();
    } else if (transcurrido > DURACION + 5000) estado = 'selectPlay';
    else if (transcurrido > DURACION) estado = 'resultScreen';

    const t = Math.min(transcurrido, DURACION);
    const e = enVivo(t);
    alRecibir({
      state: { name: estado },
      client: cliente,
      game: { paused: false },
      profile: { id: idJugador, name: TU_NOMBRE },
      beatmap: {
        checksum: CHECKSUM,
        mode: { name: modo },
        isBreak: t > 30500 && t < 33500, // el descanso del mapa (el marcador se expande)
        time: { live: t, firstObject: notas[0], lastObject: notas.at(-1) },
      },
      settings: { mode: { name: modo } },
      play: { playerName: TU_NOMBRE, mode: { name: modo }, score: e.puntaje, accuracy: e.precision, combo: { current: e.combo, max: e.comboMaximo }, mods: { rate: 1 } },
    });
  }, 150);

  return { cliente, idioma: TEXTOS.idioma, fantasmas, parar: () => clearInterval(temporizador) };
}
