// Los textos en el idioma elegido en la configuración. El código está en español; la tabla con los
// demás idiomas es servicios/textos.json y la da el grabador (GET /textos). Sin ella, en español.
// También lo usa la página de configuración (servicios/configuracion/).
let TEXTOS = { idioma: 'es', idiomas: {}, textos: {} };

function ponerTextos(nuevos) {
  TEXTOS = nuevos;
}

// T('Detectado en {carpeta}', { carpeta }) → ese texto en el idioma elegido, con sus datos.
function T(texto, datos = {}) {
  const traducido = TEXTOS.textos[texto] ?? texto;
  return traducido.replace(/\{(\w+)\}/g, (todo, clave) => (clave in datos ? datos[clave] : todo));
}
