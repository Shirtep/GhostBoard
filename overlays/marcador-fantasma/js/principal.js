// Arranca todo: recibe la partida en vivo (tosu o demo), trae las partidas
// anteriores del grabador y arma el marcador.
(function () {
  const config = window.CONFIG_MARCADOR;
  const parametros = new URLSearchParams(location.search);
  // ?grabador=http://127.0.0.1:24061 → ajustes y partidas de otro grabador (para probar con un
  // grabador aparte, OSU_MOD_PUERTO y OSU_MOD_AJUSTES, sin tocar los ajustes de verdad).
  if (parametros.get('grabador')) config.direccionGrabador = parametros.get('grabador');
  // ?tosu=ws://127.0.0.1:<puerto>/websocket/v2 → otro tosu (las pruebas usan uno de mentira).
  if (parametros.get('tosu')) config.direccionTosu = parametros.get('tosu');
  const porDefecto = { ...config };

  // Opciones desde la dirección (útiles para probar):
  //   ?fuente=demo   ?debug=1   ?fondo=%23222   ?id=<tu id de osu> (avatar en la demo)   ?grabador=…
  //   ?ventana=1      → dentro de la capa encima del juego (ventana/osu-mod.py o ventana-windows/)
  //   ?ventana=stream → dentro de la ventana para stream: el marcador llena la ventana
  const fuente = parametros.get('fuente') || config.fuente;
  const enVentanaStream = parametros.get('ventana') === 'stream';
  const enCapa = parametros.get('ventana') === '1'; // encima del juego
  const enNavegador = !parametros.has('ventana'); // la fuente de navegador de OBS (o un navegador)
  if (parametros.has('debug')) document.body.classList.add('debug');
  const fondoFijo = parametros.has('fondo') ? parametros.get('fondo') || '#1b1b1f' : null;
  if (fondoFijo) document.body.style.background = fondoFijo;

  // Dos estilos: el de lazer y el de stable. De fábrica, el del juego que abras (se cambia con
  // config.estiloEnStable y estiloEnLazer). Solo el que se usa avisa a la ventana del programa.
  // ?cliente=stable fuerza el cliente (para probar con la demo).
  // ?aspecto=stable|lazer → el ejemplo, con ese aspecto aunque en los ajustes hayas elegido el otro
  // (los botones «osu! stable» y «osu!lazer» de la configuración).
  const aspectoForzado = parametros.get('aspecto');
  const clienteForzado = parametros.get('cliente') || aspectoForzado;
  const marcadorLazer = new Marcador(document.getElementById('marcador'), config);
  const marcadorStable = new MarcadorStable(document.getElementById('marcador-stable'), config);
  marcadorStable.avisa = false;
  let marcador = marcadorLazer;
  marcador.visible(false);
  const estado = document.getElementById('estado');
  let ultimoEstado = '';
  const mostrarEstado = (texto) => {
    ultimoEstado = texto;
    estado.textContent = `fuente: ${fuente} · ${texto}`;
  };

  // ------------------------- lugar y tamaño -------------------------

  let hud = null; // dónde dibuja lazer su marcador (GET /hud del grabador)
  let area = null; // el rectángulo del juego en la página (lo da la ventana encima del juego)
  let modo = 'mania';
  let cliente = 'lazer';
  let contraerSegunLazer = true;

  // ¿Qué estilo toca? El del juego que usas, salvo que hayas elegido siempre el mismo.
  function elegirEstilo() {
    const deStable = aspectoForzado ? aspectoForzado === 'stable'
      : cliente === 'stable' ? config.estiloEnStable !== 'lazer' : config.estiloEnLazer === 'stable';
    const nuevo = deStable ? marcadorStable : marcadorLazer;
    if (deStable && cliente !== 'stable') marcadorStable.cargarSkin(null, 'sin skin');
    if (nuevo === marcador) return;
    const seVeia = marcador.visibleAntes;
    marcador.avisa = false; // se apaga sin decirle a la ventana que se oculte…
    marcador.visible(false);
    marcador = nuevo; // …porque ahora se ve el otro
    marcador.avisa = true;
    recolocar();
    if (seVeia) {
      if (marcadorLazer.ultimaLista && !marcador.ultimaLista) marcador.mostrar(marcadorLazer.ultimaLista);
      marcador.visible(true);
    }
  }

  // PARA EL STREAM (la ventana para stream y la fuente de navegador de OBS) el marcador tiene su
  // propio recuadro fijo: arriba, a todo el ancho de la página, siempre expandido. No cambia con el
  // modo de juego, ni con dónde esté osu!, ni con la posición elegida para encima del juego (pedido
  // del usuario, 2026-12-03: "cualquier ventana para stream debe estar diseñada para ello"). En OBS
  // se coloca y se escala la fuente. Encima del juego (?ventana=1), como el juego.
  const paraStream = enVentanaStream || enNavegador;
  const MARGEN_STREAM = 6; // px alrededor del marcador, dentro de la página

  function recolocar() {
    if (paraStream) return colocarParaStream();
    const zona = area || { x: 0, y: 0, ancho: innerWidth, alto: innerHeight };
    if (marcador === marcadorStable) {
      marcadorStable.colocar(calcularPosicionStable(config, zona, modo));
      return;
    }
    // En stable no hay diseño que leer: siempre manual.
    const datos = cliente === 'stable' ? { ...config, posicion: 'manual' } : config;
    const p = calcularPosicion(datos, hud, modo, zona);
    contraerSegunLazer = p.contraer;
    marcador.colocar(p);
  }
  addEventListener('resize', recolocar);

  // El recuadro del marcador en el stream (en píxeles de la página), para el marco de la vista previa.
  let cajaStream = null;
  function colocarParaStream() {
    const m = MARGEN_STREAM;
    if (marcador === marcadorStable) {
      // Estilo stable: su ancho (con o sin fotos) llena la página; se ven 6 entradas como mucho
      // (la #1 y 5 alrededor de ti): 5 × 57.6 + 64.4 de alto.
      const ancho = MarcadorStable.ANCHO + (config.fotosEnStable ? 52 : 0);
      const u = Math.max(0.1, (innerWidth - 2 * m) / ancho);
      marcadorStable.colocar({ x: m, y: m, u, arriba: MarcadorStable.ALTO / 2 });
      cajaStream = { x: m, y: m, ancho: ancho * u, alto: (5 * MarcadorStable.ESPACIO + MarcadorStable.ALTO) * u, u };
    } else {
      // Estilo lazer: una caja del ancho de la página y del alto que quede; si las entradas no
      // caben, la lista se desplaza para dejarte a la vista (como lazer).
      const anchoCaja = MARGEN_IZQUIERDO + config.ancho;
      const escala = Math.max(0.1, (innerWidth - 2 * m) / anchoCaja);
      const altoCaja = Math.max(40, (innerHeight - 2 * m) / escala);
      const p = { x: m, y: m, escalaX: escala, escalaY: escala, margenIzquierdo: MARGEN_IZQUIERDO, anchoEntrada: config.ancho,
        anchoCaja, altoCaja, contraer: false };
      contraerSegunLazer = false;
      marcador.colocar(p);
      cajaStream = { x: m, y: m, ancho: anchoCaja * escala, alto: altoCaja * escala, u: escala };
    }
    colocarMarco();
  }

  // -------------------- vista previa (para colocarlo en OBS) --------------------
  // Fuera de la partida el marcador es invisible: no hay cómo ver dónde queda ni cuánto ocupa.
  // Con config.vistaPrevia (interruptor de la configuración) se muestra un marcador de ejemplo,
  // expandido, con un marco punteado: la caja del marcador (como lazer, lo que no cabe se
  // recorta) o, en posición manual, lo que ocupan las entradas de ejemplo. Al empezar una
  // partida manda la partida.
  // Solo en lo que va al stream (fuente de navegador y ventana para stream), no encima del juego
  // (pedido del usuario, 2026-12-01: es para colocarlo en OBS). El marco es el recuadro fijo del
  // marcador en el stream (cajaStream): hasta ahí llega. En la fuente de navegador también se
  // marca el borde de la página y su tamaño.
  let enVistaPrevia = false;
  const marco = document.createElement('div');
  marco.id = 'marco-vista-previa';
  marco.innerHTML = '<span></span>'; // (el texto, en colocarMarco)
  marco.hidden = true;
  document.body.append(marco);
  const bordePagina = document.createElement('div');
  bordePagina.id = 'borde-pagina';
  bordePagina.hidden = true;
  document.body.append(bordePagina);
  const quierePrevia = () => Boolean(config.vistaPrevia) && paraStream;
  function ponerBordePagina() {
    bordePagina.hidden = !(enVistaPrevia && enNavegador);
    bordePagina.innerHTML = `<span>${T('Fuente de navegador')} · ${innerWidth} × ${innerHeight}</span>`;
  }
  addEventListener('resize', ponerBordePagina);

  const PUNTAJES_DE_EJEMPLO = [981234, 957410, 934022, 889301, 861775, 830512, 798640];
  function entradasDeEjemplo() {
    const lista = [{
      id: 'ejemplo-tu', tipo: 'tu', nombre: T('Tú'), avatar: 0, // (ejemplo: sin tu nombre ni tu foto)
      puntaje: 912345, precision: 98.76, combo: 1234,
    }];
    PUNTAJES_DE_EJEMPLO.forEach((puntaje, i) => lista.push({
      id: `ejemplo-${i}`, tipo: 'fantasma', nombre: T('Ejemplo {n}', { n: i + 1 }), avatar: 0,
      puntaje, precision: 99.5 - i * 0.4, combo: 1500 - i * 90,
    }));
    return lista;
  }

  function colocarMarco() {
    const c = cajaStream;
    if (!c || marco.hidden) return;
    Object.assign(marco.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.ancho}px`, height: `${c.alto}px` });
    marco.querySelector('span').textContent =
      T('Vista previa · el marcador ocupa este recuadro ({ancho} × {alto} px)', { ancho: Math.round(c.ancho), alto: Math.round(c.alto) });
  }

  function mostrarVistaPrevia() {
    enVistaPrevia = true;
    marco.hidden = false;
    colocarMarco();
    ponerBordePagina();
    marcador.contraer(false);
    marcador.mostrar(entradasDeEjemplo());
    marcador.visible(true);
    avisarMotivo(T('visible: vista previa (marcador de ejemplo para colocarlo)'));
  }

  // Al apagar la vista previa (o al empezar una partida). Ocultar solo si no hay partida.
  function quitarVistaPrevia(ocultar) {
    if (!enVistaPrevia) return;
    enVistaPrevia = false;
    marco.hidden = true;
    ponerBordePagina();
    if (ocultar) marcador.visible(false);
  }

  // ¿Toca vista previa ahora? (fuera de la partida, y en resultados si no se muestra el marcador)
  function tocaVistaPrevia() {
    if (!quierePrevia()) return false;
    if (estadoAnterior === 'play') return false;
    if (estadoAnterior === 'resultScreen' && config.mostrarEnResultados && huboPartida) return false;
    return true;
  }

  // La ventana encima del juego avisa dónde está osu! (si no es pantalla completa).
  // null = toda la página.
  window.osuModArea = (x, y, ancho, alto) => {
    area = ancho > 0 && alto > 0 ? { x, y, ancho, alto } : null;
    recolocar();
  };

  // ---------------- ajustes y diseño de lazer (del grabador) ----------------

  const FONDOS = { verde: '#00ff00', negro: '#000000', transparente: 'transparent' };
  let ajustesAntes = '';
  let hudAntes = '';

  async function traerJson(ruta) {
    try {
      const respuesta = await fetch(config.direccionGrabador + ruta, { cache: 'no-store' });
      return respuesta.ok ? await respuesta.text() : null;
    } catch {
      return null; // grabador cerrado: se queda lo que había
    }
  }

  // Si cambian los archivos de la página (una actualización), recargarla sola fuera de la
  // partida: OBS mantiene la página abierta y si no seguiría con la versión vieja (pasó el
  // 2026-12-01: la vista previa no salía en la fuente de navegador).
  let versionPagina = null;
  async function revisarVersionPagina() {
    const texto = await traerJson('/version-pagina');
    let version = null;
    try {
      version = JSON.parse(texto || '{}').version || null;
    } catch {}
    if (!version) return;
    if (versionPagina === null) versionPagina = version;
    else if (version !== versionPagina && estadoAnterior !== 'play') location.reload();
  }
  setInterval(revisarVersionPagina, 5000);
  revisarVersionPagina();

  // Sin ningún juego abierto (el ejemplo, la vista previa): el que esté abierto ahora o, si no, el
  // que tengas instalado (stable, si están los dos).
  async function juegoProbable() {
    if (clienteForzado) return clienteForzado;
    try {
      const { juego, juegos } = JSON.parse((await traerJson('/estado')) || '{}');
      if (juego === 'stable' || juego === 'lazer') return juego;
      return juegos?.stable?.encontrado ? 'stable' : 'lazer';
    } catch {
      return 'lazer';
    }
  }

  async function actualizarAjustes() {
    const [ajustes, diseno] = await Promise.all([traerJson('/ajustes'), traerJson('/hud')]);
    let cambio = false;
    // Al cambiar los ajustes (o la primera vez), también los textos: puede ser otro idioma.
    if (ajustes && ajustes !== ajustesAntes) {
      try {
        ponerTextos(JSON.parse(await traerJson('/textos')));
      } catch {} // (sin ellos, en español)
    }
    if (fuente === 'demo') empezarDemo(await juegoProbable());
    else if (!llegoTosu) {
      const probable = await juegoProbable();
      if (!llegoTosu && probable !== cliente) {
        cliente = probable;
        cambio = true;
      }
    }
    if (ajustes && ajustes !== ajustesAntes) {
      ajustesAntes = ajustes;
      try {
        Object.assign(config, porDefecto, JSON.parse(ajustes));
        cambio = true;
      } catch {}
    }
    if (diseno && diseno !== hudAntes) {
      try {
        const leido = JSON.parse(diseno);
        if (leido.marcador) {
          hudAntes = diseno;
          hud = leido;
          cambio = true;
        }
      } catch {}
    }
    if (cambio) {
      // Números en el idioma de tu lazer ("198.816" y "89,58%" en español).
      marcadorLazer.ponerIdioma(config.idioma || hud?.idioma || '');
      if (enVentanaStream && !fondoFijo) ponerFondo(config.fondoStream);
      elegirEstilo();
      recolocar();
      mostrarEstado(ultimoEstado);
      if (tocaVistaPrevia()) mostrarVistaPrevia();
      else {
        quitarVistaPrevia(estadoAnterior !== 'play');
        // (con osu! cerrado tosu no manda nada: sin esto, la configuración se quedaba con el aviso anterior)
        if (!llegoTosu) avisarMotivo(T('oculto: osu! no está abierto'));
      }
    }
  }
  // Fondo de la ventana para stream. Sobre un color sólido (verde para el chroma key de
  // OBS, o negro) los paneles semitransparentes de lazer se teñirían de ese color: se les
  // pone una base oscura, como si estuvieran sobre el fondo oscurecido del mapa.
  // En Windows no hay "transparente" (la captura de ventana la ve negra): es "negro".
  function ponerFondo(nombre) {
    if (nombre === 'transparente' && window.chrome?.webview) nombre = 'negro';
    const solido = nombre !== 'transparente';
    document.body.style.background = FONDOS[nombre] || FONDOS.verde;
    document.body.classList.toggle('fondo-solido', solido);
  }
  recolocar();
  if (enVentanaStream && !fondoFijo) ponerFondo('verde');
  window.osuModRecargarAjustes = actualizarAjustes; // la ventana de configuración lo usa al cambiar algo

  // --------------------------- la partida ---------------------------

  let demo = null;
  let llegoTosu = false; // ¿ya mandó algo? (con osu! cerrado no manda nada)
  let fantasmas = [];
  let checksumPedido = null;
  let estadoAnterior = '';
  let cargando = false; // pantalla de carga antes de que empiece la canción
  let tiempoAlEntrar = 0;
  let huboPartida = false;
  // Multijugador: la partida empezó desde la sala o la selección de canción multijugador.
  // Solo cuenta si estuviste ahí al menos 1.5 s: tosu adivina la pantalla de lazer por la
  // memoria y en los cambios de pantalla puede decir "multijugador" por un instante.
  const PANTALLAS_MULTI = ['lobby', 'matchSetup', 'selectMulti'];
  let pantallaAntes = ''; // la última pantalla que no es partida ni resultados…
  let duracionPantallaAntes = 0; // …y cuánto tiempo estuviste en ella (ms)
  let inicioEstado = performance.now();
  let salidaDePartida = -Infinity; // cuándo dejó tosu de decir "play" por última vez
  let enMultijugador = false;
  // Replay: tosu lo dice en /json/sc (status 8 = viendo un replay). No está en /websocket/v2.
  let viendoReplay = false;
  let consultaReplay = null;
  // Fantasmas que resultan ser la misma partida del replay que estás viendo.
  let seguimiento = new Map(); // id → { suma, cuenta, ultimo }: cuánto se parece nota a nota
  let decididaPorParecido = null; // la partida del jugador que más se parece (ver esLaMismaDelReplay)
  // Al empezar un replay, tosu manda unos segundos el resultado final GUARDADO de esa partida.
  // lazer (Player.cs) deja en el puntaje del replay lo guardado (puntaje, precisión, combo
  // máximo y, a veces, los juicios) hasta juzgar la primera nota; tosu lo lee de ahí. El combo
  // ACTUAL sale del contador de lazer, que empieza en 0. Visto el 2026-11-30 (saragi, mania):
  // puntaje 999 856, combo 0 / máx. 1683, juicios en 0. En osu! (Waking Shadows) no se
  // reconoció: los juicios guardados vendrían llenos. Señal: puntaje > 0 con combo actual 0 y
  // combo máximo > 0, antes de la primera nota (en una partida real, el primer acierto ya da
  // combo). Sirve para saber cuál fantasma es.
  let puntajeGuardadoDelReplay = 0;
  let yaEmpezoElJuego = false; // ya hubo combo: lo que llega es la partida, no lo guardado

  let grupoDeFantasmas = '';
  let idsPorNombre = {};
  // Los que se preguntaron al grabador (GET /jugador): jugadores sin partidas en este mapa.
  const idsBuscados = {};
  const nombresPedidos = new Set();
  async function buscarId(nombre) {
    const clave = nombre.trim().toLowerCase();
    if (demo || nombresPedidos.has(clave)) return;
    nombresPedidos.add(clave);
    try {
      idsBuscados[clave] = JSON.parse((await traerJson(`/jugador/${encodeURIComponent(nombre)}`)) || '{}').id || 0;
    } catch {}
  }
  // Con stable y "según la tabla del juego": la tabla que muestra STABLE (no la de lazer). tosu da su
  // marcador propio (leaderboard): si trae a otros jugadores, es Global, País o Amigos → las partidas
  // de otros; si solo estás tú, Local → las tuyas. Se pregunta a tosu (/json/v2) al empezar la
  // partida (el marcador de stable aparece ya jugando), no en cada mensaje: es una lista larga.
  // tosu dice qué tabla muestra stable: settings.leaderboard.type.name ('local', 'global',
  // 'selectedmods', 'friends', 'country'; es el ajuste RankType de stable). Es lo que se usa.
  // (Antes se adivinaba por los nombres de su marcador: "hay alguien que no eres tú → Global".
  // Fallaba: la tabla Local de stable también trae los replays de otros que importaste — visto
  // el 2026-12-01 en Machinegun, Local con partidas de dos jugadores. Queda solo si tosu no lo da.)
  let tablaStable = null; // 'otros' | 'mias' | null (no se sabe todavía)
  let tablaStableDeTosu = null; // lo que dice tosu ('mias' | 'otros') o null si no lo da
  let quienJuegaAhora = ''; // play.playerName (tosu lo manda ya empezada la partida)
  function quienEnStable() {
    if (cliente !== 'stable' || (config.partidasQueMostrar || 'lazer') !== 'lazer') return undefined;
    return tablaStableDeTosu || tablaStable || 'mias';
  }
  // Al cambiar de pestaña en stable (también a mitad de partida), volver a pedir las partidas.
  function alCambiarTablaStable(tipo) {
    const nueva = !tipo ? null : tipo === 'local' ? 'mias' : 'otros';
    if (nueva === tablaStableDeTosu) return;
    tablaStableDeTosu = nueva;
    if (nueva && checksumPedido && cliente === 'stable' && !demo) {
      traerFantasmas(checksumPedido, ultimoPedido?.clienteJuego, ultimoPedido?.perfil);
    }
  }
  async function averiguarTablaStable(checksum, perfil, quienJuega) {
    if (demo || cliente !== 'stable' || (config.partidasQueMostrar || 'lazer') !== 'lazer' || tablaStableDeTosu) return;
    try {
      const base = config.direccionTosu.replace(/^ws/, 'http').replace(/\/websocket\/v2$/, '');
      const d = await (await fetch(`${base}/json/v2`, { cache: 'no-store' })).json();
      const nombres = (d.leaderboard || []).map((e) => (e.name || '').trim().toLowerCase()).filter(Boolean);
      if (!nombres.length || checksum !== checksumPedido) return; // todavía no lo muestra (o cambiaste de mapa)
      const tuyos = new Set([perfil?.name, quienJuega, ...(config.misNombres || [])].map((n) => (n || '').trim().toLowerCase()));
      const nueva = nombres.some((n) => !tuyos.has(n)) ? 'otros' : 'mias';
      if (nueva === tablaStable) return;
      tablaStable = nueva;
      traerFantasmas(checksum, ultimoPedido?.clienteJuego, ultimoPedido?.perfil);
    } catch {}
  }

  let versionFantasmas = 0; // la "version" que dio el grabador (cambia al llegar replays nuevos)
  let ultimoPedido = null;
  let modoPedido = null;
  async function traerFantasmas(checksum, clienteJuego, perfil) {
    // Otro mapa: fuera las del anterior ya, sin esperar la respuesta (con stable el grabador
    // tarda unos segundos: importa los replays antes de responder). Pasó el 2026-12-01: al pasar
    // de un replay a otro mapa se vieron unos segundos las partidas del mapa anterior.
    if (checksum !== checksumPedido) {
      fantasmas = [];
      idsPorNombre = {};
    }
    checksumPedido = checksum;
    modoPedido = modo;
    ultimoPedido = { clienteJuego, perfil };
    const datos = demo ? { partidas: demo.fantasmas } : await cargarFantasmas(config, checksum, clienteJuego, perfil, modo, quienEnStable());
    if (checksum !== checksumPedido || modoPedido !== modo) return; // cambiaste de mapa o de modo mientras tanto
    fantasmas = datos.partidas || [];
    versionFantasmas = Math.max(versionFantasmas, datos.version || 0);
    idsPorNombre = datos.ids || {}; // nombre → número de usuario (para las fotos)
    const grupos = { mias: T('tuyas'), otros: T('de otros jugadores'), todas: T('tuyas y de otros') };
    grupoDeFantasmas = datos.quien ? `${grupos[datos.quien] || datos.quien}${datos.tabla ? `, ${T('tabla {tabla} de lazer', { tabla: datos.tabla })}` : ''}` : '';
    mostrarEstado(describirPartidas());
  }

  // "Partidas anteriores en este mapa: 4 (tuyas)"
  const describirPartidas = () => T('partidas anteriores en este mapa: {n}', { n: fantasmas.length }) + (grupoDeFantasmas ? ` (${grupoDeFantasmas})` : '');

  // El top en línea se descarga al empezar la partida: la primera vez en un mapa llega unos
  // segundos tarde. Durante la partida se pregunta al grabador si hay replays nuevos y, si los
  // hay, se vuelven a pedir los fantasmas. Entran en su lugar aunque la canción ya haya
  // empezado, porque se compara por número de nota.
  async function revisarNovedades() {
    if (demo || estadoAnterior !== 'play' || !checksumPedido) return;
    const checksum = checksumPedido;
    const texto = await traerJson(`/novedades/${checksum}`);
    let version = 0;
    try {
      version = JSON.parse(texto || '{}').version || 0;
    } catch {}
    if (version > versionFantasmas && checksum === checksumPedido) {
      versionFantasmas = version;
      traerFantasmas(checksum, ultimoPedido?.clienteJuego, ultimoPedido?.perfil);
    }
  }
  setInterval(revisarNovedades, 2000);

  // ¿Contraer las entradas? Se elige por modo de juego (entradasPorModo):
  //   'lazer'      → como tu skin ("Collapse during gameplay"); si contrae, como 'jugando'
  //   'jugando'    → contraídas mientras juegas, expandidas en los momentos que elijas
  //                  (por defecto los mismos que lazer: Player.cs y BreakTracker.cs)
  //   'expandidas' / 'contraidas' → siempre así
  function entradasDelModo() {
    return config.entradasPorModo?.[modo] || config.entradas || 'lazer';
  }

  function contraidas(d, t) {
    if (paraStream) return false; // en el stream, siempre expandido (ver colocarParaStream)
    const entradas = entradasDelModo();
    if (entradas === 'contraidas') return true;
    if (entradas === 'expandidas') return false;
    if (entradas === 'lazer' && !contraerSegunLazer) return false;
    const tiempo = d.beatmap?.time || {};
    const antesDeLaPrimera = t === -Infinity || (typeof tiempo.firstObject === 'number' && t < tiempo.firstObject);
    const despuesDeLaUltima = typeof tiempo.lastObject === 'number' && tiempo.lastObject > 0 && t > tiempo.lastObject;
    if (config.expandirFueraDeNotas && (antesDeLaPrimera || despuesDeLaUltima)) return false;
    if (config.expandirEnDescansos && d.beatmap?.isBreak) return false;
    if (config.expandirEnPausa && d.game?.paused) return false;
    return true;
  }

  function alRecibir(d) {
    llegoTosu = true;
    const estadoJuego = d.state?.name || '';
    const checksum = d.beatmap?.checksum;
    const tiempo = d.beatmap?.time?.live ?? 0;
    if (d.play?.playerName) quienJuegaAhora = d.play.playerName;

    // El modo de juego (para usar el diseño del HUD de ese modo y pedir las partidas de ese
    // modo) y el cliente. settings.mode es el modo elegido en lazer: vale también para los mapas
    // convertidos. (play.mode vale "osu" durante la pantalla de carga.)
    const modoAhora = modoQueSeJuega(d, modo); // (fantasmas.js)
    const clienteAhora = clienteForzado || d.client || cliente;
    if (modoAhora !== modo || clienteAhora !== cliente) {
      modo = modoAhora;
      cliente = clienteAhora;
      elegirEstilo();
      recolocar();
    }
    // Con stable, las imágenes del marcador salen del skin activo (tosu las sirve).
    if (cliente === 'stable') {
      alCambiarTablaStable(d.settings?.leaderboard?.type?.name);
      const baseTosu = config.direccionTosu.replace(/^ws/, 'http').replace(/\/websocket\/v2$/, '');
      marcadorStable.cargarSkin(`${baseTosu}/files/skin/`, d.folders?.skin || '');
    }

    if (estadoJuego !== estadoAnterior) {
      const ahora = performance.now();
      if (estadoAnterior === 'play') salidaDePartida = ahora;
      if (estadoAnterior && estadoAnterior !== 'play' && estadoAnterior !== 'resultScreen') {
        pantallaAntes = estadoAnterior;
        duracionPantallaAntes = ahora - inicioEstado;
      }
      inicioEstado = ahora;
    }

    if (estadoJuego === 'play') {
      quitarVistaPrevia(false); // manda la partida
      // Volver a "play" menos de 1 s después de salir, en el mismo mapa, es la misma partida
      // (tosu dijo otra pantalla por un instante): no empezar de nuevo.
      const sigueLaMisma = checksum === checksumPedido && performance.now() - salidaDePartida < 1000;
      if (estadoAnterior !== 'play' && !sigueLaMisma) {
        // Empieza una partida: traer las anteriores (incluida la que acabas de terminar).
        traerFantasmas(checksum, d.client, d.profile);
        cargando = true;
        tiempoAlEntrar = tiempo;
        enMultijugador = PANTALLAS_MULTI.includes(pantallaAntes) && duracionPantallaAntes >= 1500;
        viendoReplay = false;
        seguimiento = new Map();
        decididaPorParecido = null;
        puntajeGuardadoDelReplay = 0;
        yaEmpezoElJuego = false;
        preguntarSiEsReplay();
        // Con stable: ¿qué tabla muestra? (su marcador aparece ya jugando)
        for (const espera of [2500, 7000]) {
          setTimeout(() => averiguarTablaStable(checksum, d.profile, quienJuegaAhora), espera);
        }
      } else if (checksum && (checksum !== checksumPedido || modo !== modoPedido)) {
        traerFantasmas(checksum, d.client, d.profile);
      }
      // Durante la carga, tosu todavía da el tiempo de la vista previa de la canción.
      // La partida empezó cuando el tiempo vuelve atrás o ya hay notas juzgadas. (Un puntaje sin
      // notas juzgadas es el resultado guardado que tosu manda al empezar un replay.)
      const combo = d.play?.combo || {};
      if ((combo.current || 0) > 0) yaEmpezoElJuego = true;
      const puntajeAhora = d.play?.score || 0;
      const lodelGuardado = !yaEmpezoElJuego && puntajeAhora > 0 && !(combo.current > 0) && (combo.max || 0) > 0;
      const juzgadas = lodelGuardado ? 0 : juiciosHechos(d.play?.hits); // lo guardado no son notas
      if (lodelGuardado || (juzgadas === 0 && puntajeAhora > 0)) puntajeGuardadoDelReplay = puntajeAhora;
      const yaHayNotas = juzgadas === null ? puntajeAhora > 0 : juzgadas > 0; // (la demo no da juicios)
      if (cargando && (tiempo < tiempoAlEntrar - 1000 || yaHayNotas)) cargando = false;

      // Si quien juega no eres tú (replay ajeno o espectando), según la configuración.
      // En multijugador, lazer ya tiene su propio marcador con los demás jugadores.
      // (Un replay nunca es una partida multijugador.)
      // (Tus nombres anteriores también cuentan como tú: ver "misNombres".)
      const quienJuega = d.play?.playerName;
      const esOtro = Boolean(quienJuega && d.profile?.name && !esMio(config, quienJuega, 0, d.profile));
      const ocultarPorMulti = enMultijugador && !viendoReplay && config.ocultarEnMultijugador;
      // tosu no dice quién juega durante la pantalla de carga: lo manda ~2 s después, al
      // empezar el juego. Se espera a saberlo para no mostrar un nombre y cambiarlo después.
      // (Por si algún cliente no lo diera nunca: tampoco se espera si ya hay notas o pasaron 6 s.)
      const sabemosQuien = Boolean(quienJuega) || (juzgadas || 0) > 0 || performance.now() - inicioEstado > 6000;
      // tosu sin la carpeta de canciones de lazer no lee las notas: saldrían todos con 0 puntos
      // (pasó el 2026-12-16). El programa de Windows lo vuelve a abrir (ver servicios/grabador.mjs).
      const tosuAtascado = d.client === 'lazer' && d.folders?.songs === '';
      if (tosuAtascado) {
        avisarMotivo(T('oculto: tosu no está leyendo las notas (hay que volver a abrirlo)'));
        marcador.visible(false);
      } else if (!sabemosQuien) {
        avisarMotivo(T('oculto: cargando la partida (tosu todavía no dice quién juega)'));
        marcador.visible(false);
      } else if (esOtro && !config.mostrarEnReplays) {
        avisarMotivo(T('oculto: el replay es de otro jugador («{otro}»; tu nombre: «{tuyo}»)', { otro: d.play.playerName, tuyo: d.profile.name }));
        marcador.visible(false);
      } else if (ocultarPorMulti) {
        avisarMotivo(T('oculto: partida multijugador'));
        marcador.visible(false);
      } else {
        const t = dibujar(d, cargando || lodelGuardado ? -Infinity : tiempo);
        marcador.contraer(contraidas(d, t));
        huboPartida = true;
        avisarMotivo(`${viendoReplay ? T('visible (replay)') : T('visible')}: ${describirPartidas()}`);
        marcador.visible(true);
      }
    } else if (estadoJuego === 'resultScreen') {
      // Por defecto se va (con un fundido): en resultados ya no hace falta. Si se elige
      // mostrarlo, se queda congelado como terminó la partida, expandido.
      dejarDePreguntarSiEsReplay();
      if (config.mostrarEnResultados && huboPartida) {
        marcador.contraer(entradasDelModo() === 'contraidas');
        marcador.visible(true);
        avisarMotivo(T('visible (resultados)'));
      } else if (quierePrevia()) {
        mostrarVistaPrevia();
      } else {
        marcador.visible(false);
        avisarMotivo(T('oculto: pantalla de resultados'));
      }
    } else if (performance.now() - inicioEstado >= 400 || !estadoJuego) {
      // Fuera de partida (con 0.4 s de margen: al cambiar de pantalla, tosu puede decir otra
      // cosa por un instante y el marcador parpadearía).
      huboPartida = false;
      dejarDePreguntarSiEsReplay();
      if (quierePrevia()) {
        mostrarVistaPrevia();
      } else {
        marcador.visible(false);
        avisarMotivo(estadoJuego ? T('oculto: fuera de partida («{pantalla}»)', { pantalla: estadoJuego }) : T('oculto: osu! no está abierto'));
      }
    }

    estadoAnterior = estadoJuego;
  }

  // Por qué se ve o no el marcador. La ventana de configuración lo muestra en "Estado".
  let motivoAntes = '';
  function avisarMotivo(texto) {
    if (demo) texto = T('mostrando el ejemplo: una partida inventada, como en {juego} (no hace falta tener el juego abierto)',
      { juego: marcador === marcadorStable ? 'osu! stable' : 'osu!lazer' });
    if (texto === motivoAntes) return;
    motivoAntes = texto;
    avisarAlPrograma('motivo:' + texto);
    if (parametros.has('debug')) console.log('[marcador]', texto);
  }

  // ¿Es un replay? Se pregunta a tosu ahora y cada 3 s mientras dure la partida (lo sabe
  // recién cuando la partida empezó, no en la pantalla de carga).
  function preguntarSiEsReplay() {
    if (demo) return;
    const direccion = config.direccionTosu.replace(/^ws/, 'http').replace(/\/websocket\/v2$/, '') + '/json/sc';
    const preguntar = async () => {
      try {
        const respuesta = await fetch(direccion, { cache: 'no-store' });
        if (respuesta.ok) viendoReplay = (await respuesta.json()).status === 8;
      } catch {}
    };
    clearInterval(consultaReplay);
    consultaReplay = setInterval(preguntar, 3000);
    setTimeout(preguntar, 1500);
  }

  function dejarDePreguntarSiEsReplay() {
    clearInterval(consultaReplay);
    consultaReplay = null;
  }

  // Viendo un replay, uno de los fantasmas suele ser esa misma partida. Solo puede serlo una
  // del mismo jugador que el replay: por número de usuario si se conocen los dos (tosu solo da
  // el nombre; el número sale de idsPorNombre), si no por nombre. Y se reconoce:
  //   1) por el resultado guardado que tosu manda al empezar el replay: el MISMO puntaje que
  //      guardó lazer, sin margen (es el mismo número). Las grabadas aquí no traen el de lazer:
  //      su final, ±0.05 %;
  //   2) solo si tosu no mandó ese resultado: porque sigue tu puntaje casi exacto (±0.1 %) con
  //      el mismo combo durante 150 notas seguidas.
  // Sin exigir el mismo jugador, en el top de un mapa (todos casi perfectos, a menos de 0.05 %
  // entre sí) se retiraban todos (visto el 2026-11-30 en EVERYTHING BLACK).
  // En tus partidas normales no se retira ninguno.
  // ¿Tiene esta partida el puntaje que tosu mandó al empezar el replay? (Exacto si trae el de
  // lazer; ±0.05 % si es una partida grabada aquí.)
  function tieneElPuntajeGuardado(partida) {
    if (!(puntajeGuardadoDelReplay > 0)) return false;
    const deLazer = partida.lazer?.puntaje > 0;
    const guardado = deLazer ? partida.lazer.puntaje : partida.final?.puntaje || 0;
    const margen = deLazer ? 0 : puntajeGuardadoDelReplay * 0.0005;
    return Math.abs(guardado - puntajeGuardadoDelReplay) <= margen;
  }

  // ¿Es este fantasma el replay que estás viendo? Solo en replays, y solo partidas del jugador
  // del replay (por id o por nombre: esDelJugador). En orden:
  //   1. tosu mandó el puntaje guardado y alguna de sus partidas lo tiene → esa (exacto);
  //   2. si no, y tiene UNA sola partida aquí → esa;
  //   3. si tiene varias → la que más se parece a lo que ves, medido de la nota 20 a la 170.
  //      Sin margen fijo: la simulación de osu! varía ±1–2 % a mitad de canción entre corridas
  //      (los juicios de cada nota, no el final), así que "coincidir al 0.1 %" no sirve.
  // `contexto`: { esReplay, hayGuardadoQueCoincide, delJugador } (calculado en dibujar).
  const NOTAS_PARA_DECIDIR = 170;
  function esLaMismaDelReplay(partida, id, valores, juicios, tuPuntaje, quienJuega, contexto) {
    if (!contexto.esReplay || !quienJuega || !esDelJugador(partida, quienJuega)) return false;
    if (contexto.hayGuardadoQueCoincide) return tieneElPuntajeGuardado(partida);
    if (contexto.delJugador === 1) return true;
    if (decididaPorParecido !== null) return decididaPorParecido === id;
    // Anotar cuánto se aleja tu puntaje del tramo de esta nota (ver valoresEn), una vez por nota.
    const s = seguimiento.get(id) || { suma: 0, cuenta: 0, ultimo: -1 };
    seguimiento.set(id, s);
    if (typeof juicios === 'number' && juicios >= 20 && juicios !== s.ultimo && tuPuntaje > 0) {
      const [a, b] = valores.rango.puntaje;
      const fuera = tuPuntaje < Math.min(a, b) ? Math.min(a, b) - tuPuntaje : tuPuntaje > Math.max(a, b) ? tuPuntaje - Math.max(a, b) : 0;
      s.suma += fuera / tuPuntaje;
      s.cuenta += 1;
      s.ultimo = juicios;
    }
    return false;
  }

  // La partida guardada del replay que estás viendo (la misma regla que esLaMismaDelReplay, pero
  // entre todas las de su jugador, no solo las que se muestran). null si no se sabe todavía.
  function partidaDelReplay(contexto, delJugador) {
    if (!contexto.esReplay) return null;
    if (contexto.hayGuardadoQueCoincide) return delJugador.find(tieneElPuntajeGuardado) || null;
    if (delJugador.length === 1) return delJugador[0];
    if (decididaPorParecido === null) return null;
    return delJugador.find((p) => (p.id || p.fecha) === decididaPorParecido) || null;
  }

  // Con varias partidas del jugador del replay, pasada la nota 170: la que menos se alejó.
  function decidirPorParecido(juicios, deljugador) {
    if (decididaPorParecido !== null || !(juicios >= NOTAS_PARA_DECIDIR) || deljugador.length < 2) return;
    let mejor = null;
    for (const p of deljugador) {
      const s = seguimiento.get(p.id || p.fecha);
      if (!s?.cuenta) continue;
      const media = s.suma / s.cuenta;
      if (!mejor || media < mejor.media) mejor = { id: p.id || p.fecha, media };
    }
    if (mejor) decididaPorParecido = mejor.id;
  }

  // Partidas con otros mods (config.compararMods, ver config.js). Con 'mismaVelocidad' llegan
  // hasta 50 por grupo y aquí se eligen las de tu velocidad, hasta cantidadMias y cantidadOtros.
  let elegidas = { fantasmas: null, velocidad: null, lista: [] };
  function fantasmasQueCompiten(d) {
    if (config.compararMods !== 'mismaVelocidad') return fantasmas;
    const velocidad = d.play?.mods?.rate || 1;
    if (elegidas.fantasmas !== fantasmas || elegidas.velocidad !== velocidad) {
      const misma = fantasmas.filter((p) => Math.abs((p.mods?.velocidad || 1) - velocidad) < 0.005);
      const mia = (p) => esMio(config, p.jugador?.nombre, p.jugador?.id, d.profile);
      const lista = [
        ...misma.filter(mia).slice(0, config.cantidadMias),
        ...misma.filter((p) => !mia(p)).slice(0, config.cantidadOtros),
      ];
      elegidas = { fantasmas, velocidad, lista };
    }
    return elegidas.lista;
  }

  // Con 'ajustar': el puntaje de la partida pasado a tus mods (÷ su multiplicador × el tuyo).
  // Si sus mods no son los tuyos, se muestran (apilados, junto al puntaje). Tu puntaje no
  // cambia: es el mismo que muestra lazer.
  function ajustarAMods(partida, valores, tu) {
    if (config.compararMods !== 'ajustar') return { valores, mods: [] };
    const siglas = siglasDeMods(null, partida.mods?.nombre);
    const velocidad = partida.mods?.velocidad || 1;
    const mods = firmaDeMods(siglas, velocidad) === tu.firma ? [] : modsParaMostrar(siglas, velocidad, config.idioma || hud?.idioma);
    // Solo en mania se sabe tu multiplicador en vivo: en los otros modos depende del mapa (en
    // osu!, HD vale distinto según el AR, por ejemplo). Ahí se muestran los mods sin ajustar.
    if (modo !== 'mania') return { valores, mods };
    const suyo = multiplicadorDePartida(partida);
    if (!(suyo > 0) || Math.abs(suyo - tu.multiplicador) < 1e-6) return { valores, mods };
    return { valores: { ...valores, puntaje: Math.round(valores.puntaje * tu.multiplicador / suyo) }, mods };
  }

  // ¿Es esta partida de ese jugador? Por número de usuario si se saben los dos (sirve aunque
  // haya cambiado de nombre); si no, por nombre.
  function esDelJugador(partida, nombre) {
    const clave = (nombre || '').trim().toLowerCase();
    const suId = partida.jugador?.id > 1 ? partida.jugador.id : 0;
    const idDelNombre = idsPorNombre[clave] || idsBuscados[clave] || 0;
    if (suId && idDelNombre) return suId === idDelNombre;
    return (partida.jugador?.nombre || '').trim().toLowerCase() === clave;
  }

  // El número de usuario de una partida (para su foto): el suyo o, si no lo trae, el que el
  // grabador conoce para su nombre. 0 = desconocido.
  function idDeLaPartida(partida) {
    if (partida.jugador?.id > 1) return partida.jugador.id;
    const clave = (partida.jugador?.nombre || '').trim().toLowerCase();
    return idsPorNombre[clave] || idsBuscados[clave] || 0;
  }

  // Tu foto en una partida tuya: la de tu sesión. Sin sesión en el juego (tosu no sabe tu número),
  // la del número de esa partida o el que el grabador averigua por su nombre.
  function miFoto(partida, perfil) {
    if (perfil?.id > 1) return perfil.id;
    const id = idDeLaPartida(partida);
    if (!id && partida.jugador?.nombre) buscarId(partida.jugador.nombre);
    return id;
  }

  // Dibuja el momento t de la partida y devuelve el t usado (-Infinity = antes de empezar).
  function dibujar(d, t) {
    // Antes de la primera nota no hay puntaje (al empezar un replay, tosu muestra
    // un momento el puntaje final guardado).
    const primeraNota = d.beatmap?.time?.firstObject;
    if (typeof primeraNota === 'number' && t < primeraNota - 200) t = -Infinity;
    const juicios = t === -Infinity ? 0 : juiciosHechos(d.play?.hits);
    // Antes de la primera nota juzgada tu entrada va en cero: al empezar un replay, tosu
    // manda unos segundos el resultado final guardado (ver puntajeGuardadoDelReplay).
    const antes = t === -Infinity || juicios === 0;
    const tuPuntaje = antes ? 0 : d.play?.score || 0;
    // En el replay de otro jugador, la entrada naranja es la suya (sin avatar: tosu no da su id).
    // Un replay tuyo con un nombre anterior cuenta como tuyo.
    const quien = d.play?.playerName;
    const esOtro = Boolean(quien && d.profile?.name && !esMio(config, quien, 0, d.profile));
    // Su foto: tosu no da su número de usuario, pero alguna partida guardada de este mapa con
    // su nombre puede tenerlo (los replays importados de lazer lo traen).
    const mismoNombre = (partida) => (partida.jugador?.nombre || '').trim().toLowerCase() === (quien || '').trim().toLowerCase();
    // (Si no está entre las que se muestran, por ejemplo con la tabla Local, el grabador manda
    // los números de todos los jugadores con partidas en este mapa: idsPorNombre.)
    // (Y si no hay ninguna, el grabador lo busca: buscarId.)
    // Sin sesión en lazer, tosu dice que tú eres "Guest": en un replay tuyo (p. ej. con un nombre
    // anterior) la entrada naranja lleva el nombre del replay, no "Guest". Con sesión, como siempre.
    const sinSesion = !d.profile?.name || d.profile.name.trim().toLowerCase() === 'guest';
    const conSuNombre = esOtro || (sinSesion && Boolean(quien) && quien.trim().toLowerCase() !== 'guest');
    const claveDelOtro = conSuNombre ? quien.trim().toLowerCase() : '';
    const idDelOtro = conSuNombre
      ? fantasmas.find((p) => mismoNombre(p) && p.jugador?.id > 1)?.jugador.id || idsPorNombre[claveDelOtro] || idsBuscados[claveDelOtro] || 0
      : 0;
    if (conSuNombre && !idDelOtro) buscarId(quien);
    const deLaNaranja = (partida) =>
      esOtro ? (partida.jugador?.nombre || '').trim().toLowerCase() === quien.trim().toLowerCase()
             : esMio(config, partida.jugador?.nombre, partida.jugador?.id, d.profile);

    const entradas = [
      {
        id: 'tu',
        tipo: 'tu',
        nombre: conSuNombre ? quien : d.profile?.name || T('Tú'),
        avatar: conSuNombre ? idDelOtro : d.profile?.id,
        puntaje: tuPuntaje,
        precision: antes ? 100 : d.play?.accuracy ?? 100,
        combo: antes ? 0 : d.play?.combo?.max || 0,
      },
    ];
    // Tus mods (los del replay, si ves uno): para ajustar los puntajes y, con 'ajustar', mostrarlos.
    const tusSiglas = siglasDeMods(d.play?.mods?.array, d.play?.mods?.name);
    const tu = { multiplicador: multiplicadorEnVivo(d.play?.mods, cliente), firma: firmaDeMods(tusSiglas, d.play?.mods?.rate || 1) };
    if (config.compararMods === 'ajustar' && siglasVisibles(tusSiglas).length) {
      entradas[0].mods = modsParaMostrar(tusSiglas, d.play?.mods?.rate || 1, config.idioma || hud?.idioma);
    }
    // ¿Cuál de los fantasmas es el replay que estás viendo? (ver esLaMismaDelReplay)
    // Solo si tosu confirma que es un replay (/json/sc): al reintentar, tosu puede mandar un
    // momento los números de la partida anterior, que parecerían "lo guardado".
    const delJugador = quien ? fantasmas.filter((p) => esDelJugador(p, quien)) : [];
    const contexto = {
      esReplay: viendoReplay,
      hayGuardadoQueCoincide: puntajeGuardadoDelReplay > 0 && delJugador.some(tieneElPuntajeGuardado),
      delJugador: delJugador.length,
    };
    if (contexto.esReplay && !contexto.hayGuardadoQueCoincide) decidirPorParecido(juicios, delJugador);
    // En un replay, la entrada naranja corregida como los fantasmas, para que termine con el
    // puntaje que muestra la lista del juego (ver corregirReplay).
    if (contexto.esReplay && !antes) {
      const ultima = d.beatmap?.time?.lastObject;
      const terminado = typeof ultima === 'number' && ultima > 0 && t > ultima;
      const vivo = { puntaje: entradas[0].puntaje, precision: entradas[0].precision, combo: entradas[0].combo };
      Object.assign(entradas[0], corregirReplay(vivo, partidaDelReplay(contexto, delJugador), juicios, puntajeGuardadoDelReplay, terminado));
    }
    for (const partida of fantasmasQueCompiten(d)) {
      const id = partida.id || partida.fecha;
      const simulados = valoresEn(partida, t, juicios);
      if (esLaMismaDelReplay(partida, id, simulados, juicios, tuPuntaje, quien, contexto)) continue;
      const { valores, mods } = ajustarAMods(partida, simulados, tu);
      entradas.push({
        id,
        tipo: 'fantasma',
        // Con la fecha si es del mismo jugador que la entrada naranja (tú, o el del replay).
        nombre: etiquetaFantasma(config, partida, deLaNaranja(partida)),
        mods,
        // Tu avatar en todas las tuyas (también con nombres anteriores). id 0 o 1 = desconocido:
        // entonces, el número que el grabador conoce para ese nombre (las partidas de stable solo
        // guardan el nombre; pasó el 2026-12-01 con _dev_ y --Pavin--).
        avatar: esMio(config, partida.jugador?.nombre, partida.jugador?.id, d.profile)
          ? miFoto(partida, d.profile)
          : idDeLaPartida(partida),
        ...valores,
      });
    }
    marcador.mostrar(entradas);
    return t;
  }

  // El ejemplo: con el juego que uses (si lo abres o cambias, empieza de nuevo con ese).
  //   ?cliente=stable|lazer · ?modo=mania (por defecto, osu! estándar)
  //   ?fantasmas=10 → más partidas anteriores (para ver el desplazamiento y los bordes)
  function empezarDemo(conCliente) {
    if (demo?.cliente === conCliente && demo.idioma === TEXTOS.idioma) return;
    demo?.parar();
    demo = crearDemo(alRecibir, {
      cliente: conCliente,
      modo: parametros.get('modo') || 'osu',
      idJugador: Number(parametros.get('id')) || 0,
      cantidad: Number(parametros.get('fantasmas')) || 4,
    });
    mostrarEstado(`modo demo (${conCliente})`);
  }
  actualizarAjustes(); // (con la demo, también la empieza)
  setInterval(actualizarAjustes, 2000);
  if (fuente !== 'demo') conectarTosuV2(config.direccionTosu, alRecibir, mostrarEstado);
})();
