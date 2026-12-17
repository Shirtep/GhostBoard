// Las ventanas que dibujan en Linux van cada una en su proceso (ventana/hijas.py y dibujo.py).
// Aquí, sin abrir ventanas: cuándo se ve la capa, cómo la ventana cumple las órdenes y lo que se dicen
// el programa y una ventana "de mentira" (un proceso que solo anota lo que le piden).
// (Necesita Python con GObject: solo en Linux.)
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, carpetaTemporal } from './ayuda.mjs';

const saltar = process.platform !== 'linux' && 'solo en Linux';

// Corre un trozo de Python con ventana/hijas.py cargado y devuelve lo que imprime (JSON).
function python(codigo) {
  const r = spawnSync('python3', ['-c', `
import sys, json
sys.path.insert(0, ${JSON.stringify(join(RAIZ, 'ventana'))})
import hijas
${codigo}`], { encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('capa: cuándo se ve, en qué monitor y dónde está osu!', { skip: saltar }, () => {
  const casos = python(`
osu = (True, True, "HDMI-A-1", [102, 128, 1280, 720])
print(json.dumps([
  hijas.que_mostrar(True, False, True, osu),                               # sin partida
  hijas.que_mostrar(False, True, True, osu),                               # oculta con el atajo
  hijas.que_mostrar(True, True, True, osu),                                # osu! a la vista y con el foco
  hijas.que_mostrar(True, True, True, (True, False, "HDMI-A-1", [0, 0, 2560, 1440])),  # sin el foco
  hijas.que_mostrar(True, True, False, (False, False, "DP-1", None)),      # sin «Solo sobre osu!»
  hijas.que_mostrar(True, True, True, None),                               # el escritorio no lo sabe / ejemplo
]))`);
  assert.deepEqual(casos, [
    [false, null, null],
    [false, null, null],
    [true, 'HDMI-A-1', [102, 128, 1280, 720]],
    [false, 'HDMI-A-1', [0, 0, 2560, 1440]],
    [true, 'DP-1', null],
    [true, null, null],
  ]);
});

test('la ventana cumple las órdenes del programa (y no se cae con una que no entiende)', { skip: saltar }, () => {
  const r = python(`
hechas = []
class Ventana:
    def con_ejemplo(self, e): hechas.append(["ejemplo", e])
    def recargar(self): hechas.append(["recargar"])
    def recargar_ajustes(self): hechas.append(["ajustes"])
    def mostrar(self, si, monitor): hechas.append(["mostrar", si, monitor])
    def poner_area(self, area): hechas.append(["area", list(area) if area else None])
class Stream:  # la de stream no tiene mostrar ni área
    def recargar(self): hechas.append(["recargar stream"])
v = Ventana()
seguir = [hijas.atender(v, l) for l in [
  '{"orden": "ejemplo", "ejemplo": "&fuente=demo"}', '{"orden": "recargar"}', '{"orden": "ajustes"}',
  '{"orden": "mostrar", "si": true, "monitor": "DP-1"}', '{"orden": "area", "area": [1, 2, 3, 4]}',
  '{"orden": "area", "area": null}', 'esto no es json', '[1]', '{"orden": "otra"}']]
seguir.append(hijas.atender(Stream(), '{"orden": "mostrar", "si": true}'))
seguir.append(hijas.atender(Stream(), '{"orden": "recargar"}'))
seguir.append(hijas.atender(v, '{"orden": "cerrar"}'))
print(json.dumps([hechas, seguir]))`);
  assert.deepEqual(r[0], [['ejemplo', '&fuente=demo'], ['recargar'], ['ajustes'], ['mostrar', true, 'DP-1'],
    ['area', [1, 2, 3, 4]], ['area', null], ['recargar stream']]);
  assert.deepEqual(r[1], [true, true, true, true, true, true, true, true, true, true, true, false]);
});

test('el programa y una ventana en otro proceso: avisos, órdenes, el atajo, cerrarla tú y que se caiga', { skip: saltar }, () => {
  const { carpeta, borrar } = carpetaTemporal();
  after(borrar);
  // La ventana de mentira: anota cada orden en un archivo y, al empezar, manda los avisos que le
  // digan. Recibe lo mismo que dibujo.py (capa|stream, --ejemplo=…).
  const mentira = join(carpeta, 'mentira.py');
  writeFileSync(mentira, `
import json, sys
anotar, avisos = sys.argv[1], json.loads(sys.argv[2])
with open(anotar, "a") as f:
    f.write(json.dumps({"argumentos": sys.argv[3:]}) + "\\n")
for aviso in avisos:
    print(json.dumps(aviso) if isinstance(aviso, dict) else aviso, flush=True)
if "--salir-ya" in sys.argv[3:] or any(a == {"aviso": "cerrada"} for a in avisos):
    sys.exit(0)
print("un mensaje para el registro", file=sys.stderr, flush=True)
for linea in sys.stdin:
    with open(anotar, "a") as f:
        f.write(linea)
`);
  const r = python(`
from gi.repository import GLib
carpeta = ${JSON.stringify(carpeta)}
mentira = ${JSON.stringify(mentira)}
registro, terminadas = [], []
class Escritorio:
    def donde_esta_osu(self):
        return (True, True, "HDMI-A-1", [102, 128, 1280, 720])
def correr(ms):
    bucle = GLib.MainLoop()
    GLib.timeout_add(ms, bucle.quit)
    bucle.run()
def leer(nombre):
    with open(carpeta + "/" + nombre) as f:
        return [json.loads(l) for l in f]
def con_mentira(nombre, avisos):
    return [sys.executable, mentira, carpeta + "/" + nombre, json.dumps(avisos)]
log = lambda *t: registro.append(" ".join(t))

# 1) La capa: la página pide verse; el programa le dice dónde está osu! y que se muestre.
hijas.Capa.programa = con_mentira("capa", [{"aviso": "motivo", "texto": "se ve: partida en curso"},
                                           {"aviso": "pagina", "mostrar": True}, "no es json"])
capa = hijas.Capa(Escritorio(), "", True, terminadas.append, False, log)
correr(600)
estado_visible = capa.estado()
capa.alternar()                  # el atajo: se oculta
estado_atajo = capa.estado()
capa.con_ejemplo("&fuente=demo")
capa.con_ejemplo("&fuente=demo")  # el mismo: no se repite
capa.cerrar()
correr(300)

# 2) La de stream: la cierras tú.
hijas.Stream.programa = con_mentira("stream", [{"aviso": "cerrada"}])
stream = hijas.Stream("", terminadas.append, log=log)
correr(600)

# 3) Una que se cae al abrirse.
hijas.Stream.programa = con_mentira("caida", []) + ["--salir-ya"]
caida = hijas.Stream("", terminadas.append, log=log)
correr(600)

print(json.dumps({
  "capa": leer("capa"), "estado_visible": estado_visible, "estado_atajo": estado_atajo,
  "terminadas": [[t.tipo, t.cerrada_por_ti] for t in terminadas], "capa_terminada": capa in terminadas,
  "registro": registro, "stream": leer("stream"),
}))`);
  assert.deepEqual(r.capa, [
    { argumentos: ['capa', '--ejemplo='] },
    { orden: 'area', area: [102, 128, 1280, 720] },
    { orden: 'mostrar', si: true, monitor: 'HDMI-A-1' },
    { orden: 'mostrar', si: false, monitor: null },
    { orden: 'ejemplo', ejemplo: '&fuente=demo' },
    { orden: 'cerrar' },
  ]);
  assert.equal(r.estado_visible, 'se ve: partida en curso');
  assert.match(r.estado_atajo, /atajo/);
  // La capa la cerró el programa: no cuenta como terminada sola. La de stream la cerraste tú; la otra se cayó.
  assert.equal(r.capa_terminada, false);
  assert.deepEqual(r.terminadas, [['stream', true], ['stream', false]]);
  assert.deepEqual(r.stream, [{ argumentos: ['stream', '--ejemplo='] }]);
  // Lo que la ventana escribe aparte (y lo que no es un aviso) va al registro.
  assert.ok(r.registro.includes('[capa] un mensaje para el registro'), r.registro.join('\n'));
  assert.ok(r.registro.includes('[capa] no es json'), r.registro.join('\n'));
  assert.ok(readFileSync(join(carpeta, 'caida'), 'utf8').includes('--salir-ya'));
});
