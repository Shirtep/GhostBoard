// El importador con los replays de stable de esta computadora (Data\r): el puntaje calculado
// contra el que guardó stable, por modo. LENTA (varios minutos) y solo donde hay stable:
//   OSU_MOD_PRUEBAS_LENTAS=1 node --test pruebas/
// Carpeta de stable: OSU_MOD_STABLE (por defecto %LOCALAPPDATA%\osu!).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, carpetaTemporal } from './ayuda.mjs';

const dll = [
  process.env.OSU_MOD_IMPORTADOR,
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'GhostBoard', 'compilado', 'bin', 'Importador', 'release', 'Importador.dll'),
  join(RAIZ, 'herramientas', 'importador', 'bin', 'Release', 'net10.0', 'Importador.dll'),
].find((r) => r && existsSync(r));
const stable = process.env.OSU_MOD_STABLE || (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'osu!'));
const dotnet = process.platform === 'win32' && existsSync('C:\\Program Files\\dotnet\\dotnet.exe') ? 'C:\\Program Files\\dotnet\\dotnet.exe' : 'dotnet';
const saltar = process.env.OSU_MOD_PRUEBAS_LENTAS !== '1' ? 'lenta: OSU_MOD_PRUEBAS_LENTAS=1 para correrla'
  : !dll ? 'no está compilado el importador'
    : !stable || !existsSync(join(stable, 'Data', 'r')) ? 'no hay replays de stable en esta computadora' : false;

// Lo medido el 2026-12-01 en la laptop (docs/progreso.md). Si un cambio lo empeora, esto falla.
//   mediana: diferencia típica (%); exactos: cuántos dan el puntaje exacto, como mínimo.
const LIMITES = {
  mania: { mediana: 0.1, exactos: 30 },
  // catch: 15 exactos de 32 desde que se juzga en el instante exacto (SimuladorCatch); antes, 10.
  fruits: { mediana: 0.05, exactos: 13 },
  osu: { mediana: 1, exactos: 5 },
  // taiko: con los golpes de redoble de stable (GolpesDeRedoble), mediana ~0.5 % en el top; antes 1.4 %.
  taiko: { mediana: 1.5, exactos: 0 },
};

test('importador de stable: el puntaje de cada modo, contra el que guardó stable', { skip: saltar, timeout: 30 * 60000 }, () => {
  const r = spawnSync(dotnet, [dll, '--stable', stable, '--validar'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  const lineas = r.stdout.split('\n');
  assert.ok(!lineas.some((l) => l.startsWith('✘')), lineas.filter((l) => l.startsWith('✘')).join('\n'));
  for (const [modo, limite] of Object.entries(LIMITES)) {
    const difs = lineas
      .filter((l) => new RegExp(`^(✔|≈ [+-][\\d.]+%)\\s+${modo}\\s`).test(l))
      .map((l) => (l.startsWith('✔') ? 0 : Math.abs(Number(/≈ ([+-][\d.]+)%/.exec(l)[1]))))
      .sort((a, b) => a - b);
    if (!difs.length) continue; // no hay replays de ese modo
    const mediana = difs[Math.floor(difs.length / 2)];
    const exactos = difs.filter((d) => d === 0).length;
    assert.ok(mediana <= limite.mediana, `${modo}: mediana ${mediana} % (límite ${limite.mediana} %)`);
    assert.ok(exactos >= limite.exactos, `${modo}: ${exactos} exactos (mínimo ${limite.exactos})`);
  }
});

// Rápida (no necesita stable ni lazer, solo el importador compilado): dónde pone lazer su marcador
// con un skin al estilo de stable, en cada modo (DisenoHud.cs). 2026-12-17: en taiko salía al centro,
// encima del tambor, y lazer lo pone abajo, encima del combo.
test('importador: posición de fábrica del marcador de lazer con un skin de stable (alto del combo)', { skip: !dll && 'no está compilado el importador' }, () => {
  const tmp = carpetaTemporal();
  try {
    // Una imagen PNG de mentira: solo la cabecera, con el alto que interesa.
    const png = (alto) => {
      const b = Buffer.alloc(24);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b);
      b.write('IHDR', 12, 'latin1');
      b.writeUInt32BE(66, 16);
      b.writeUInt32BE(alto, 20);
      return b;
    };
    const probar = (carpeta) => {
      const r = spawnSync(dotnet, [dll, '--probar-skin', carpeta], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    };

    // Como YUGEN: ComboPrefix en una subcarpeta (con "\" de Windows), imágenes @2x de 92 → 46.
    const skin = join(tmp.carpeta, 'skin');
    mkdirSync(join(skin, 'fonts'), { recursive: true });
    writeFileSync(join(skin, 'skin.ini'), '﻿[General]\r\nName: prueba\r\n[Fonts]\r\nScorePrefix: score\r\nComboPrefix: fonts\\combo\r\n');
    writeFileSync(join(skin, 'fonts', 'combo-0@2x.png'), png(92));
    writeFileSync(join(skin, 'fonts', 'Combo-X@2x.png'), png(90)); // (sin distinguir mayúsculas)
    const r = probar(skin);
    assert.equal(r.altoCombo, 46);
    assert.deepEqual([r.marcador.taiko.anclaje, r.marcador.taiko.x, r.marcador.taiko.y, r.marcador.taiko.alto], ['BottomLeft', 10, -117.45, 170]);
    assert.deepEqual([r.marcador.osu.anclaje, r.marcador.osu.y, r.marcador.osu.alto], ['BottomLeft', -302.45, 300]);
    assert.deepEqual([r.marcador.fruits.anclaje, r.marcador.fruits.y], ['CentreLeft', 0]);
    assert.deepEqual([r.marcador.mania.anclaje, r.marcador.mania.y], ['CentreLeft', 0]);

    // Sin imágenes de combo: las de la skin Classic de lazer ("score", 49 de alto).
    const vacia = join(tmp.carpeta, 'vacia');
    mkdirSync(vacia);
    assert.equal(probar(vacia).altoCombo, 49);
  } finally {
    tmp.borrar();
  }
});

// Rápida: si no puede leer la base de lazer, lo dice (código 3 y una línea que el grabador reconoce)
// en vez de seguir como si lazer no tuviera nada. 2026-12-17: lazer se actualizó, su base pasó a un
// formato más nuevo y el importador la leía vacía sin avisar (sin skin, sin mapas, sin fantasmas).
// (El caso «nueva» se comprobó a mano: el importador con las librerías de lazer de antes y la base de
// lazer 2026.1215 → «LAZER_ILEGIBLE nueva».)
test('importador: avisa si no puede leer la base de datos de lazer', { skip: !dll && 'no está compilado el importador' }, () => {
  const tmp = carpetaTemporal();
  try {
    writeFileSync(join(tmp.carpeta, 'client.realm'), 'esto no es una base de datos');
    const r = spawnSync(dotnet, [dll, '--solo-hud', '--lazer', tmp.carpeta], { encoding: 'utf8' });
    assert.equal(r.status, 3, r.stdout + r.stderr);
    assert.match(r.stderr, /^LAZER_ILEGIBLE vacia: /m);
    assert.equal(r.stdout.trim(), ''); // ni un diseño del HUD inventado
  } finally {
    tmp.borrar();
  }
});

// Rápida: una base de un lazer MÁS NUEVO que las librerías del importador (lazer se actualiza solo y a
// veces cambia el formato de su base) se lee igual, adaptando la copia (LectorLazer.AbrirAMiManera).
// Hasta el 2026-12-17 se leía vacía sin avisar. (A mano: las librerías 2026.1124 con la base real de
// lazer 2026.1215 dieron la misma skin, posiciones y fantasmas que las 2026.1204.)
test('importador: lee la base de un lazer más nuevo que sus librerías', { skip: !dll && 'no está compilado el importador' }, () => {
  const tmp = carpetaTemporal();
  try {
    const lazer = join(tmp.carpeta, 'lazer');
    const crear = spawnSync(dotnet, [dll, '--crear-base-del-futuro', lazer], { encoding: 'utf8' });
    assert.equal(crear.status, 0, crear.stdout + crear.stderr);
    const r = spawnSync(dotnet, [dll, '--solo-hud', '--lazer', lazer], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stderr, /^LAZER_ADAPTADA: /m);
    const hud = JSON.parse(r.stdout);
    assert.equal(hud.skin.nombre, 'Skin del futuro'); // la skin elegida en game.ini, de la base del futuro
  } finally {
    tmp.borrar();
  }
});
