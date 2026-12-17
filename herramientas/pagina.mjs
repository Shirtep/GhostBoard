// Arma la página de GhostBoard (GitHub Pages) en una carpeta: lo de pagina/ más el icono, la
// captura y la letra, que viven en otras carpetas del proyecto (así no hay dos copias).
//   node herramientas/pagina.mjs <carpeta de salida>
// La usa .github/workflows/pagina.yml para publicarla; sirve igual para verla en la computadora.
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Lo que la página usa de otras carpetas: [origen en el proyecto, nombre en la página].
export const ARCHIVOS = [
  ['servicios/configuracion/icono.svg', 'icono.svg'],
  ['docs/imagenes/marcador-osu.jpg', 'marcador-osu.jpg'],
  ['overlays/marcador-fantasma/fuentes/Figtree.ttf', 'Figtree.ttf'],
  ['overlays/marcador-fantasma/fuentes/OFL.txt', 'Figtree-OFL.txt'],
];

export function armarPagina(salida) {
  mkdirSync(salida, { recursive: true });
  cpSync(join(RAIZ, 'pagina'), salida, { recursive: true });
  for (const [origen, nombre] of ARCHIVOS) cpSync(join(RAIZ, origen), join(salida, nombre));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const salida = process.argv[2];
  if (!salida) {
    console.error('Uso: node herramientas/pagina.mjs <carpeta de salida>');
    process.exit(1);
  }
  armarPagina(resolve(salida));
  console.log(`Página armada en ${resolve(salida)}`);
}
