// =====================================================================
//  QUÉ JUEGOS HAY EN ESTA COMPUTADORA (osu! stable y osu!lazer)
//
//  Para la configuración (Avanzado → Estado): cuáles se detectaron, en qué carpeta y si sus
//  datos están completos. También decide con qué aspecto se muestra el ejemplo si no hay ningún
//  juego abierto. Solo mira si existen los archivos: no abre los .cfg de stable (ahí está el
//  usuario y la contraseña).
// =====================================================================
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Windows anota con qué programa se abren los archivos de osu!: de ahí sale la carpeta de stable
// aunque la hayan movido. Son claves distintas de las de lazer ("osu.File.osz").
const CLAVES_DE_STABLE = ['osustable.File.osz', 'osustable.Uri.osu', 'osustable.File.osr'];

function leerRegistro(clave) {
  return new Promise((resolver) => {
    execFile('reg.exe', ['query', `HKCR\\${clave}\\shell\\open\\command`, '/ve'], { windowsHide: true, timeout: 5000 },
      (error, salida) => resolver(error ? '' : String(salida)));
  });
}

async function buscarStable() {
  if (process.env.OSU_MOD_STABLE !== undefined) return process.env.OSU_MOD_STABLE || null; // (para las pruebas)
  if (process.platform !== 'win32') return null; // en Linux, solo cuando tosu lo ve abierto
  for (const clave of CLAVES_DE_STABLE) {
    const ejecutable = /"([^"]+osu!\.exe)"/i.exec(await leerRegistro(clave))?.[1];
    if (ejecutable && existsSync(ejecutable)) return dirname(ejecutable);
  }
  const deSiempre = join(process.env.LOCALAPPDATA || '', 'osu!');
  return existsSync(join(deSiempre, 'osu!.exe')) ? deSiempre : null;
}

const contar = (carpeta, terminacion) => {
  try {
    return readdirSync(carpeta).filter((n) => n.endsWith(terminacion)).length;
  } catch {
    return 0;
  }
};

/**
 * { stable, lazer }, cada uno: { encontrado, carpeta, … }
 *   stable: datos (está osu!.db: la lista de mapas), configuracion (hay un osu!.<usuario>.cfg),
 *           replays (cuántos hay en Data\r: con ellos se compite)
 *   lazer:  datos (está client.realm)
 * stableAbierto: la carpeta que dice tosu si stable está abierto (manda sobre lo demás).
 */
export async function detectarJuegos({ carpetaLazer, stableAbierto }) {
  const carpeta = stableAbierto || (await buscarStable());
  const encontrado = Boolean(carpeta && existsSync(carpeta));
  const conLazer = existsSync(join(carpetaLazer, 'client.realm'));
  return {
    stable: {
      encontrado,
      carpeta: encontrado ? carpeta : null,
      datos: encontrado && existsSync(join(carpeta, 'osu!.db')),
      configuracion: encontrado && contar(carpeta, '.cfg') > 0,
      replays: encontrado ? contar(join(carpeta, 'Data', 'r'), '.osr') : 0,
    },
    lazer: { encontrado: conLazer, carpeta: conLazer ? carpetaLazer : null, datos: conLazer },
  };
}
