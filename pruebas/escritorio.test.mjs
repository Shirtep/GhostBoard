// El programa de Linux en otros escritorios (ventana/escritorio.py), sin abrir ventanas:
// cómo se encuentra la ventana de osu! en lo que responde Sway, el script que se le da a KWin, dónde
// busca tosu y el acceso del menú (sin rutas de una computadora en particular).
// (Necesita Python con GObject: solo en Linux.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RAIZ, carpetaTemporal } from './ayuda.mjs';

const saltar = process.platform !== 'linux' && 'solo en Linux';

// Corre un trozo de Python con ventana/escritorio.py cargado y devuelve lo que imprime (JSON).
function python(codigo) {
  const r = spawnSync('python3', ['-c', `
import sys, json
sys.path.insert(0, ${JSON.stringify(join(RAIZ, 'ventana'))})
import gi
gi.require_version("Gtk4LayerShell", "1.0")
import escritorio
${codigo}`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('Sway: la ventana de osu! en su árbol (en ventana, en pantalla completa, de stable y sin osu!)', { skip: saltar }, () => {
  // Lo esencial de un "swaymsg -t get_tree": dos monitores; osu! en el segundo, en ventana, con borde.
  const arbol = (osu) => ({ type: 'root', nodes: [
    { type: 'output', name: 'DP-1', rect: { x: 0, y: 0, width: 1920, height: 1080 }, nodes: [
      { type: 'workspace', nodes: [{ type: 'con', app_id: 'kitty', focused: false, visible: true, rect: { x: 0, y: 0, width: 1920, height: 1080 } }] }] },
    { type: 'output', name: 'HDMI-A-1', rect: { x: 1920, y: 0, width: 2560, height: 1440 }, nodes: [
      { type: 'workspace', nodes: [], floating_nodes: [osu] }] },
  ] });
  const buscar = (osu) => python(`print(json.dumps(escritorio.osu_en_el_arbol_de_sway(json.loads(${JSON.stringify(JSON.stringify(arbol(osu)))}))))`);

  // lazer en ventana: la parte de adentro (sin el borde), contada desde el monitor.
  const enVentana = { type: 'floating_con', app_id: 'osu!', focused: true, visible: true,
    rect: { x: 2020, y: 100, width: 1284, height: 750 }, window_rect: { x: 2, y: 28, width: 1280, height: 720 } };
  assert.deepEqual(buscar(enVentana), [true, true, 'HDMI-A-1', [102, 128, 1280, 720]]);
  // En pantalla completa y sin el foco.
  assert.deepEqual(buscar({ ...enVentana, focused: false, rect: { x: 1920, y: 0, width: 2560, height: 1440 },
    window_rect: { x: 0, y: 0, width: 2560, height: 1440 } }), [true, false, 'HDMI-A-1', [0, 0, 2560, 1440]]);
  // stable (Wine, X11): la clase de la ventana; en otro escritorio (no visible).
  assert.deepEqual(buscar({ ...enVentana, app_id: null, window_properties: { class: 'osu!.exe' }, visible: false }),
    [false, true, 'HDMI-A-1', [102, 128, 1280, 720]]);
  // Sin osu!.
  assert.equal(buscar({ ...enVentana, app_id: 'firefox' }), null);
});

test('KDE: el script de KWin avisa a este programa y solo lee', { skip: saltar }, () => {
  const script = python(`print(json.dumps(escritorio.script_de_kwin("local.osu_mod.marcador", "/local/osu_mod/escritorio", "local.osu_mod.Escritorio")))`);
  assert.match(script, /callDBus\("local\.osu_mod\.marcador", "\/local\/osu_mod\/escritorio", "local\.osu_mod\.Escritorio", "Ventana"/);
  assert.match(script, /const CLASES = \["osu!", "osu!\.exe"\]/);
  // Nada que cambie ventanas: ni moverlas, ni darles el foco, ni cerrarlas.
  assert.doesNotMatch(script, /frameGeometry\s*=|activeWindow\s*=[^=]|\.closeWindow|minimized\s*=[^=]|fullScreen\s*=[^=]/);
});

// ------------------------ sin rutas de una computadora en particular ------------------------

test('Linux: dónde busca tosu el programa (variable, carpeta de datos, PATH)', { skip: saltar }, () => {
  const { carpeta, borrar } = carpetaTemporal();
  try {
    const datos = join(carpeta, 'datos');
    const enPath = join(carpeta, 'bin');
    mkdirSync(enPath);
    // Corre buscar_tosu() de osu-mod.py con estas variables (sin abrir ventanas).
    const buscar = (entorno) => {
      const r = spawnSync('python3', ['-c', `
import importlib.util, sys
sys.path.insert(0, ${JSON.stringify(join(RAIZ, 'ventana'))})
spec = importlib.util.spec_from_file_location("programa", ${JSON.stringify(join(RAIZ, 'ventana', 'osu-mod.py'))})
programa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(programa)
print(programa.buscar_tosu())`], { encoding: 'utf8', env: { HOME: carpeta, XDG_DATA_HOME: datos, PATH: `${enPath}:/usr/bin:/bin`, ...entorno } });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const propio = join(datos, 'osu_mod', 'tosu', 'tosu');
    // Sin tosu en ningún lado: la carpeta de datos (el resumen dice que falta ahí).
    assert.equal(buscar({}), propio);
    // En el PATH.
    writeFileSync(join(enPath, 'tosu'), '#!/bin/sh\n');
    chmodSync(join(enPath, 'tosu'), 0o755);
    assert.equal(buscar({}), join(enPath, 'tosu'));
    // En la carpeta de datos (un enlace al de verdad): manda sobre el PATH.
    mkdirSync(dirname(propio), { recursive: true });
    symlinkSync(join(enPath, 'tosu'), propio);
    assert.equal(buscar({}), propio);
    // La variable manda sobre todo.
    assert.equal(buscar({ OSU_MOD_TOSU_BIN: '/otro/tosu' }), '/otro/tosu');
  } finally {
    borrar();
  }
});

test('Linux: el acceso del menú lleva la ruta de la carpeta del proyecto, no una fija', { skip: saltar }, () => {
  const { carpeta, borrar } = carpetaTemporal();
  try {
    // La plantilla no tiene rutas de nadie.
    const plantilla = readFileSync(join(RAIZ, 'ventana', 'osu-mod.desktop'), 'utf8');
    assert.match(plantilla, /^Exec="@CARPETA@\/ventana\/osu-mod\.py"$/m);
    assert.doesNotMatch(plantilla, /\/(home|mnt)\//);
    // Una copia del proyecto en una carpeta con espacio y $ (en Exec= el estándar pide \\$).
    const proyecto = join(carpeta, 'mi $carpeta');
    mkdirSync(join(proyecto, 'ventana'), { recursive: true });
    for (const archivo of ['osu-mod.desktop', 'instalar-acceso.sh']) {
      copyFileSync(join(RAIZ, 'ventana', archivo), join(proyecto, 'ventana', archivo));
    }
    const r = spawnSync('bash', [join(proyecto, 'ventana', 'instalar-acceso.sh')], {
      encoding: 'utf8', env: { ...process.env, XDG_DATA_HOME: join(carpeta, 'datos') },
    });
    assert.equal(r.status, 0, r.stderr);
    const acceso = readFileSync(join(carpeta, 'datos', 'applications', 'ghostboard.desktop'), 'utf8');
    assert.ok(acceso.includes(`Exec="${carpeta}/mi \\\\$carpeta/ventana/osu-mod.py"`), acceso);
    assert.ok(acceso.includes(`Icon=${proyecto}/servicios/configuracion/icono.svg`), acceso);
    assert.doesNotMatch(acceso, /@CARPETA@/);
  } finally {
    borrar();
  }
});
