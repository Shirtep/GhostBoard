// La página de GhostBoard: el idioma (el elegido, el de ?lang= o el del navegador) y los botones de
// descarga, que apuntan directo al instalador y al zip portable de la última versión si GitHub responde.
(() => {
  const TEXTOS = window.TEXTOS_PAGINA;
  const IDIOMAS = Object.keys(TEXTOS);
  let version = null;

  // ?lang=ja · lo elegido antes en el selector · el idioma del navegador (zh-TW y demás zh → zh) · inglés.
  function idiomaInicial() {
    const pedido = new URLSearchParams(location.search).get('lang');
    let guardado = null;
    try { guardado = localStorage.getItem('idioma'); } catch {}
    for (const candidato of [pedido, guardado, ...(navigator.languages || [navigator.language])]) {
      const corto = (candidato || '').toLowerCase().split('-')[0];
      if (IDIOMAS.includes(corto)) return corto;
    }
    return 'en';
  }

  function ponerIdioma(idioma) {
    const textos = TEXTOS[idioma] || TEXTOS.en;
    document.documentElement.lang = idioma === 'zh' ? 'zh-Hans' : idioma;
    for (const elemento of document.querySelectorAll('[data-t]')) {
      const clave = elemento.dataset.t;
      if (textos[clave] !== undefined) elemento.textContent = textos[clave];
    }
    if (version) document.getElementById('descargar').textContent = textos.descargarVersion.replace('{version}', version);
    document.getElementById('idioma').value = idioma;
  }

  const selector = document.getElementById('idioma');
  selector.addEventListener('change', () => {
    try { localStorage.setItem('idioma', selector.value); } catch {}
    ponerIdioma(selector.value);
  });
  ponerIdioma(idiomaInicial());

  // La última versión: los botones bajan el instalador y el zip directamente. Si GitHub no responde,
  // queda la página de la última versión (el enlace que ya trae el HTML).
  fetch('https://api.github.com/repos/Shirtep/GhostBoard/releases/latest')
    .then((respuesta) => (respuesta.ok ? respuesta.json() : null))
    .then((ultima) => {
      const archivo = (final) => ultima?.assets?.find((a) => a.name.endsWith(final))?.browser_download_url;
      const portable = archivo('-portable.zip');
      if (portable) document.getElementById('portable').href = portable;
      const instalador = archivo('-setup.exe');
      if (!instalador) return;
      version = ultima.tag_name;
      document.getElementById('descargar').href = instalador;
      ponerIdioma(selector.value);
    })
    .catch(() => {});
})();
