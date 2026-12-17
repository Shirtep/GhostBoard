// Avisos a la ventana del programa que muestra esta página ("mostrar", "ocultar", "motivo:…"):
// en Linux (WebKitGTK, ventana/dibujo.py) y en Windows (WebView2, ventana-windows/). En OBS o en
// un navegador no hace nada.
function avisarAlPrograma(mensaje) {
  window.webkit?.messageHandlers?.osuMod?.postMessage(mensaje);
  window.chrome?.webview?.postMessage(mensaje);
}

// Conexión con tosu para recibir la partida en vivo. Se reconecta sola.
function conectarTosuV2(direccion, alRecibir, alCambiarEstado) {
  // Solo lo que usamos; tosu manda muchísimo más.
  const filtros = [
    'state',
    'client',
    'game',
    { field: 'profile', keys: ['id', 'name'] },
    { field: 'beatmap', keys: ['checksum', 'time', 'mode', 'isBreak'] },
    { field: 'play', keys: ['playerName', 'mode', 'score', 'accuracy', 'combo', 'hits', 'mods'] },
    // el modo elegido en lazer; en stable, la tabla que muestra (leaderboard.type: local, global…)
    { field: 'settings', keys: ['mode', 'leaderboard'] },
    // skin: la activa de stable (sus imágenes del marcador); songs: ver "tosuAtascado" en principal.js
    { field: 'folders', keys: ['skin', 'songs'] },
  ];
  let espera = 1000;

  function abrir() {
    alCambiarEstado(T('conectando a tosu…'));
    const socket = new WebSocket(direccion);

    socket.onopen = () => {
      espera = 1000;
      socket.send(`applyFilters:${JSON.stringify(filtros)}`);
      alCambiarEstado(T('conectado a tosu'));
    };

    socket.onmessage = (mensaje) => {
      try {
        alRecibir(JSON.parse(mensaje.data));
      } catch {}
    };

    socket.onclose = () => {
      alRecibir({}); // sin datos = fuera de partida: el marcador se oculta
      alCambiarEstado(T('sin conexión con tosu, reintentando…'));
      setTimeout(abrir, espera);
      espera = Math.min(espera * 2, 10000);
    };
  }

  abrir();
}
