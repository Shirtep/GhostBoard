// Arranca todo: lee la configuración, crea la lluvia y el panel, conecta
// la fuente de teclas (tosu o demo) y dibuja en cada cuadro.
(function () {
  const config = window.CONFIG_HUD;
  const parametros = new URLSearchParams(location.search);

  // Opciones desde la dirección de la página (útiles para probar):
  //   ?fuente=demo     → teclas inventadas
  //   ?debug=1         → muestra el estado de la conexión
  //   ?fondo=%23222    → pinta un fondo (para ver el HUD fuera de OBS)
  const fuente = parametros.get('fuente') || config.fuente;
  if (parametros.has('debug')) document.body.classList.add('debug');
  if (parametros.has('fondo')) document.body.style.background = parametros.get('fondo') || '#1b1b1f';

  const escenario = document.getElementById('escenario');
  escenario.style.setProperty('--borde', config.colores.borde);
  escenario.style.setProperty('--fondo', config.colores.fondo);
  escenario.style.setProperty('--texto', config.colores.texto);
  escenario.style.setProperty('--tecla-presionada', config.colores.teclaPresionada);

  const cantidadTeclas = config.teclas.length;
  const estadisticas = new Estadisticas(cantidadTeclas, config.kps.segundosGrafica);
  const lluvia = new Lluvia(document.getElementById('lluvia'), config);
  const panel = new PanelKps(document.getElementById('kps'), config);

  colocar(document.getElementById('lluvia'), config.lluvia);
  colocar(document.getElementById('kps'), config.kps);

  function colocar(elemento, opciones) {
    elemento.style.display = opciones.mostrar ? '' : 'none';
    elemento.style.left = opciones.x + 'px';
    elemento.style.top = opciones.y + 'px';
    elemento.style.transform = `scale(${config.escala})`;
  }

  // El escenario mide 1920×1080; si la ventana es de otro tamaño, se escala entero.
  function ajustarEscala() {
    const escalaEscenario = Math.min(innerWidth / 1920, innerHeight / 1080) || 1;
    escenario.style.transform = `scale(${escalaEscenario})`;
    const factor = (window.devicePixelRatio || 1) * escalaEscenario * config.escala;
    lluvia.ajustarTamano(factor);
    panel.ajustarTamano(factor);
  }
  addEventListener('resize', ajustarEscala);
  ajustarEscala();

  const estado = document.getElementById('estado');
  const mostrarEstado = (texto) => (estado.textContent = `fuente: ${fuente} · ${texto}`);

  // Todo lo que pasa con las teclas llega aquí y se reparte.
  const receptor = {
    presionar(columna, t) {
      estadisticas.presion(columna, t);
      lluvia.presionar(columna, t);
      panel.marcarTecla(columna, true);
    },
    soltar(columna, t) {
      lluvia.soltar(columna, t);
      panel.marcarTecla(columna, false);
    },
    conteosIniciales(conteos) {
      estadisticas.fijarConteos(conteos);
    },
    finDePartida(t) {
      estadisticas.finDePartida(t);
    },
  };

  const traductor = new TraductorDeFotos(cantidadTeclas, receptor);
  const alRecibirFoto = (foto) => traductor.procesar(foto, performance.now());

  if (fuente === 'demo') {
    iniciarDemo(cantidadTeclas, alRecibirFoto);
    mostrarEstado('modo demo');
  } else {
    conectarTosu(config.direccionTosu, alRecibirFoto, mostrarEstado);
  }

  function cuadro() {
    const ahora = performance.now();
    estadisticas.actualizar(ahora);
    if (config.lluvia.mostrar) lluvia.dibujar(ahora);
    if (config.kps.mostrar) panel.dibujar(ahora, estadisticas);
    requestAnimationFrame(cuadro);
  }
  requestAnimationFrame(cuadro);
})();
