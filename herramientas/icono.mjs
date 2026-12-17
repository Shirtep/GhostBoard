// Arma ventana-windows/icono.ico desde servicios/configuracion/icono.svg (el
// mismo de la página; de 16 a 24 px, ventana-windows/icono-chico.svg), dibujándolo con el navegador sin
// ventana (Edge en Windows, Brave en Linux). Solo hace falta si cambia el dibujo:
//   node herramientas/icono.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, abrirNavegador, carpetaTemporal } from '../pruebas/ayuda.mjs';

const TAMANOS = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const dibujo = (ruta) => readFileSync(join(RAIZ, ruta)).toString('base64');
const tmp = carpetaTemporal();
const nav = await abrirNavegador(tmp.carpeta);
const imagenes = [];

// El formato clásico de los .ico (el de 256 va en PNG): algunos componentes de Windows no leen PNG en
// los tamaños pequeños. Cabecera, píxeles BGRA de abajo arriba y una máscara vacía (manda el alfa).
function mapaDeBits(n, rgba) {
  const anchoMascara = Math.ceil(n / 32) * 4;
  const bmp = Buffer.alloc(40 + n * n * 4 + anchoMascara * n);
  bmp.writeUInt32LE(40, 0);
  bmp.writeInt32LE(n, 4);
  bmp.writeInt32LE(n * 2, 8); // (el doble: cuenta la máscara)
  bmp.writeUInt16LE(1, 12);
  bmp.writeUInt16LE(32, 14);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const de = (y * n + x) * 4;
      const a = 40 + ((n - 1 - y) * n + x) * 4;
      bmp[a] = rgba[de + 2];
      bmp[a + 1] = rgba[de + 1];
      bmp[a + 2] = rgba[de];
      bmp[a + 3] = rgba[de + 3];
    }
  }
  return bmp;
}

for (const n of TAMANOS) {
  const datos = await nav.evaluar(`(async () => {
    const imagen = new Image(${n}, ${n});
    imagen.src = 'data:image/svg+xml;base64,${dibujo(n <= 24 ? 'ventana-windows/icono-chico.svg' : 'servicios/configuracion/icono.svg')}';
    await imagen.decode();
    const lienzo = Object.assign(document.createElement('canvas'), { width: ${n}, height: ${n} });
    const c = lienzo.getContext('2d');
    c.drawImage(imagen, 0, 0, ${n}, ${n});
    if (${n} === 256) return lienzo.toDataURL('image/png').split(',')[1];
    return btoa(String.fromCharCode(...c.getImageData(0, 0, ${n}, ${n}).data)); // RGBA, de arriba abajo
  })()`);
  imagenes.push(n === 256 ? Buffer.from(datos, 'base64') : mapaDeBits(n, Buffer.from(datos, 'base64')));
}
nav.cerrar();
tmp.borrar();

// Un .ico: cabecera, una ficha de 16 bytes por tamaño y las imágenes seguidas.
const cabecera = Buffer.alloc(6 + 16 * TAMANOS.length);
cabecera.writeUInt16LE(1, 2);
cabecera.writeUInt16LE(TAMANOS.length, 4);
let desde = cabecera.length;
TAMANOS.forEach((n, i) => {
  const ficha = 6 + 16 * i;
  cabecera.writeUInt8(n % 256, ficha); // (256 se escribe 0)
  cabecera.writeUInt8(n % 256, ficha + 1);
  cabecera.writeUInt16LE(1, ficha + 4);
  cabecera.writeUInt16LE(32, ficha + 6);
  cabecera.writeUInt32LE(imagenes[i].length, ficha + 8);
  cabecera.writeUInt32LE(desde, ficha + 12);
  desde += imagenes[i].length;
});
writeFileSync(join(RAIZ, 'ventana-windows', 'icono.ico'), Buffer.concat([cabecera, ...imagenes]));
console.log(`icono.ico: ${TAMANOS.join(', ')} px`);
process.exit(0);
