// Dibuja los números de reserva del marcador estilo stable (overlays/marcador-fantasma/numeros/),
// los que se usan cuando el skin del jugador no trae los suyos (scoreentry-*).
//
// Uso: node herramientas/numeros-marcador.mjs
//
// Antes eran las imágenes del skin clásico de ppy (CC BY-NC 4.0: solo uso no comercial). Ahora son
// propias, dibujadas con la letra DejaVu Sans (libre: licencia de Bitstream Vera + dominio público),
// muy parecida a la de las clásicas y casi del mismo ancho. Mismo alto que las @2x clásicas (28; la
// coma, 31) para que el marcador no cambie de medidas.
// Necesita internet (baja la letra) y Edge (Windows) o Brave (Linux), como las pruebas.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, abrirNavegador, carpetaTemporal } from '../pruebas/ayuda.mjs';

// DejaVu Sans 2.37, la misma que trae la versión oficial (github.com/dejavu-fonts/dejavu-fonts).
const LETRA = 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf';
const LETRA_SHA256 = '7da195a74c55bef988d0d48f9508bd5d849425c1770dba5d7bfc6ce9ed848954';
const SALIDA = join(RAIZ, 'overlays', 'marcador-fantasma', 'numeros');

// Lo que corre en el navegador: dibuja cada signo blanco, con un halo negro suave (como los
// clásicos), y devuelve cada imagen como PNG en base64.
const DIBUJAR = `(async (letraBase64) => {
  const bytes = Uint8Array.from(atob(letraBase64), (c) => c.charCodeAt(0));
  const letra = new FontFace('Numeros', bytes);
  await letra.load();
  document.fonts.add(letra);

  const ALTO = 19;       // alto de los dígitos (px)
  const BASE = 24;       // línea de base (px desde arriba)
  const MARGEN = 4;      // a cada lado (deja lugar al halo)
  const SIGNOS = { 0: '0', 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9',
    comma: ',', dot: '.', percent: '%', x: 'x' };

  const g0 = document.createElement('canvas').getContext('2d');
  g0.font = '100px Numeros';
  const cero = g0.measureText('0');
  const fuente = (100 * ALTO / (cero.actualBoundingBoxAscent + cero.actualBoundingBoxDescent)).toFixed(2) + 'px Numeros';

  const imagenes = {};
  for (const [nombre, signo] of Object.entries(SIGNOS)) {
    g0.font = fuente;
    const m = g0.measureText(signo);
    const tinta = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(Math.ceil(tinta) + 2 * MARGEN, 12);
    lienzo.height = nombre === 'comma' ? 31 : 28;
    const g = lienzo.getContext('2d');
    g.font = fuente;
    g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0, 0, 0, 0.75)';
    g.shadowBlur = 4;
    g.fillText(signo, (lienzo.width - tinta) / 2 + m.actualBoundingBoxLeft, BASE);
    imagenes[nombre] = lienzo.toDataURL('image/png').split(',')[1];
  }
  return imagenes;
})`;

const respuesta = await fetch(LETRA);
if (!respuesta.ok) throw new Error(`no se pudo bajar la letra (${respuesta.status})`);
const letra = Buffer.from(await respuesta.arrayBuffer());
if (createHash('sha256').update(letra).digest('hex') !== LETRA_SHA256) throw new Error('la letra bajada no es la esperada');

const { carpeta, borrar } = carpetaTemporal();
const navegador = await abrirNavegador(carpeta);
try {
  const imagenes = await navegador.evaluar(`${DIBUJAR}(${JSON.stringify(letra.toString('base64'))})`);
  if (!imagenes) throw new Error(`no se pudieron dibujar: ${navegador.errores.join('; ') || 'sin detalle'}`);
  mkdirSync(SALIDA, { recursive: true });
  for (const [nombre, png] of Object.entries(imagenes)) {
    writeFileSync(join(SALIDA, `scoreentry-${nombre}@2x.png`), Buffer.from(png, 'base64'));
  }
  console.log(`${Object.keys(imagenes).length} imágenes en ${SALIDA}`);
} finally {
  navegador.cerrar();
  borrar();
}
