// =====================================================================
//  CONFIGURACIÓN DE GHOSTBOARD (el marcador fantasma)
//
//  Todo texto que se ve va dentro de T('…') (o con data-t en index.html): así sale en el idioma
//  elegido. Las traducciones están en servicios/textos.json.
//
//  Lee y guarda los ajustes a través del grabador (GET/POST /ajustes), que los escribe en el
//  archivo de esta computadora. El marcador (también el de OBS) los lee cada 2 s.
//
//  Dentro del programa (Windows: WebView2, window.chrome.webview; Linux: WebKitGTK,
//  window.webkit.messageHandlers.configuracion) se habla además con él: le avisa de los cambios y
//  le pide cosas que una página no puede hacer (abrir la ventana para stream, el registro…); el
//  programa le manda su estado cada segundo.
//
//  Para qué sirve cada opción, por qué es así y cómo agregar una: docs/interfaz.md.
// =====================================================================
(function () {
  // El programa de Linux (ventana/osu-mod.py, WebKitGTK) no tiene window.chrome.webview: se le pone un
  // puente con la misma forma. Él contesta llamando a window.osuModMensaje(datos). En Windows no se usa.
  function puenteDeLinux() {
    const manejador = window.webkit?.messageHandlers?.configuracion;
    if (window.chrome?.webview || !manejador) return null;
    const oyentes = [];
    window.osuModMensaje = (datos) => oyentes.forEach((oyente) => oyente({ data: datos }));
    return {
      postMessage: (mensaje) => manejador.postMessage(JSON.stringify(mensaje)),
      addEventListener: (tipo, oyente) => tipo === 'message' && oyentes.push(oyente),
    };
  }
  const programa = window.chrome?.webview || puenteDeLinux(); // el programa, si es él quien la muestra
  const enPrograma = Boolean(programa);
  const enLinux = enPrograma && !window.chrome?.webview;
  const avisarAlPrograma = (mensaje) => programa?.postMessage(mensaje);
  const DIRECCION_OBS = `${location.origin}/marcador-fantasma/`;

  // (Sin «transparente»: la captura de ventana no respeta la transparencia y salía negro. 2026-12-15)
  const FONDOS = [['verde', T('Verde')], ['negro', T('Negro')]];
  const POSICIONES = [['lazer', T('Donde lo pone el juego')], ['manual', T('Manual (X, Y y escala)')]];
  // El aspecto: una sola opción para los dos ajustes (estiloEnStable y estiloEnLazer).
  const ASPECTOS = [['automatico', T('Según el juego que abras (recomendado)')], ['lazer', T('Siempre como el de lazer')],
    ['stable', T('Siempre como el de stable')]];
  const aspecto = (a) => (a.estiloEnStable === a.estiloEnLazer ? a.estiloEnStable : 'automatico');
  function ponerAspecto(valor) {
    cambiar('estiloEnStable', valor === 'automatico' ? 'stable' : valor);
    cambiar('estiloEnLazer', valor === 'automatico' ? 'lazer' : valor);
  }
  const ENTRADAS = [['lazer', T('Como tu skin de lazer')], ['jugando', T('Contraído mientras juegas')],
    ['expandidas', T('Siempre expandido')], ['contraidas', T('Siempre contraído')]];
  const MODOS_DE_JUEGO = [
    ['osu', 'osu!', T('Expandido puede tapar parte del juego.')],
    ['taiko', 'osu!taiko', T('Expandido no suele tapar la barra.')],
    ['fruits', 'osu!catch', T('Expandido puede tapar parte del juego.')],
    ['mania', 'osu!mania', T('Expandido no suele tapar las teclas.')],
  ];
  const ETIQUETAS = [['fecha', T('La fecha')], ['nombre', T('Tu nombre')]];
  const QUE_PARTIDAS = [['lazer', T('Según la tabla del juego (recomendado)')], ['mias', T('Solo las tuyas')],
    ['otros', T('Solo de otros jugadores')], ['todas', T('Tuyas y de otros')]];
  const COMPARAR_MODS = [['lazer', T('Tal cual (como el juego)')], ['ajustar', T('Ajustado a tus mods (solo mania)')],
    ['mismaVelocidad', T('Solo las de tu misma velocidad')]];
  const CUANDO_DESCARGAR = [['alJugar', T('Al empezar a jugar')], ['alElegir', T('Al elegir el mapa')]];
  const NOMBRES_DEL_JUEGO = { stable: 'osu! stable', lazer: 'osu!lazer' };
  const CLAVE_PAGINA = 'osu_mod.pagina'; // la página que quedó abierta la vez anterior
  const ANCLAJES = {
    TopLeft: T('arriba a la izquierda'), TopCentre: T('arriba al centro'), TopRight: T('arriba a la derecha'),
    CentreLeft: T('al centro a la izquierda'), Centre: T('al centro'), CentreRight: T('al centro a la derecha'),
    BottomLeft: T('abajo a la izquierda'), BottomCentre: T('abajo al centro'), BottomRight: T('abajo a la derecha'),
  };

  let ajustes = null; // todos los ajustes (con los valores por defecto donde falte algo)
  let hudDeLazer = null; // lo que dice tu skin de lazer (GET /hud)
  let estadoDelPrograma = null; // lo último que mandó el programa de Windows
  let claveApi = { id: false, secreto: false, comprobada: null }; // si está guardada y si osu! la aceptó (nunca cuál es)
  let cambiandoClave = false; // se pulsó «Cambiar»: mostrar el formulario aunque ya haya una
  let probandoClave = ''; // «Probando…» mientras responde osu!
  let errorDeClave = '';
  const filas = [];
  const porId = {};

  // ------------------------------ el grabador ------------------------------

  async function pedir(ruta, { metodo = 'GET', cuerpo, espera = 4000 } = {}) {
    try {
      const respuesta = await fetch(ruta, {
        method: metodo,
        cache: 'no-store',
        headers: cuerpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
        signal: AbortSignal.timeout(espera),
      });
      document.getElementById('sin-grabador').hidden = true;
      return respuesta.ok ? await respuesta.json() : null;
    } catch {
      document.getElementById('sin-grabador').hidden = false;
      return null;
    }
  }

  // Guardar un momento después del último cambio (al escribir un número llegan varios seguidos).
  let pendientes = {};
  let temporizadorGuardar = null;
  let guardando = 0; // guardados en camino
  let ediciones = 0; // sube con cada cambio y cada guardado (ver releerAjustes)
  function cambiar(clave, valor) {
    if (JSON.stringify(ajustes[clave]) === JSON.stringify(valor)) return;
    ediciones += 1;
    ajustes[clave] = valor;
    pendientes[clave] = valor;
    actualizarVisibilidad();
    clearTimeout(temporizadorGuardar);
    temporizadorGuardar = setTimeout(guardar, 300);
  }

  async function guardar() {
    const cambios = pendientes;
    pendientes = {};
    guardando += 1;
    const guardados = await pedir('/ajustes', { metodo: 'POST', cuerpo: cambios });
    guardando -= 1;
    ediciones += 1;
    if (!guardados) {
      pendientes = { ...cambios, ...pendientes }; // se reintenta con el próximo cambio
      return;
    }
    ajustes = { ...guardados, ...pendientes };
    avisarAlPrograma({ tipo: 'ajustes' }); // que el programa y sus ventanas los apliquen ya
  }

  // Si otro cambió los ajustes (el programa apaga "Ventana para stream" si la cierras a mano).
  // (Lo leído no vale si mientras tanto cambiaste o se guardó algo: sería lo de antes. Con el idioma,
  // además, la página se recargaba sin terminar de guardarlo.)
  async function releerAjustes() {
    if (Object.keys(pendientes).length || guardando) return;
    const antes = ediciones;
    const leidos = await pedir('/ajustes?completos=1');
    if (!leidos || ediciones !== antes) return;
    if (leidos.idiomaPrograma !== ajustes.idiomaPrograma) return location.reload(); // (cambiado en otra ventana)
    ajustes = leidos;
    mostrarValores();
    actualizarVisibilidad();
  }

  // ------------------------------ las filas ------------------------------

  const el = (etiqueta, clase, texto) => {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
  };

  function selector(opciones) {
    const s = el('select');
    for (const [valor, texto] of opciones) s.append(new Option(texto, valor));
    return s;
  }

  function crearFila(def) {
    const fila = el('div', 'fila');
    const textos = el('div', 'textos');
    const sub = el('div', 'sub' + (def.copiable ? ' copiable' : ''));
    textos.append(el('div', 'titulo', def.titulo), sub);
    const controles = el('div', 'controles');
    fila.append(textos, controles);
    const f = {
      def,
      fila,
      // tono: 'bien' (verde), 'mal' (rojo) o nada
      ponerSub(texto, tono = '') {
        sub.textContent = texto || '';
        sub.hidden = !texto;
        sub.classList.toggle('bien', tono === 'bien');
        sub.classList.toggle('mal', tono === 'mal');
      },
      mostrarValor() {},
    };
    if (def.subHtml) sub.innerHTML = def.subHtml; // (texto fijo de este archivo: los pasos de OAuth)
    else f.ponerSub(def.sub);
    const sinFoco = (control) => document.activeElement !== control; // no pisar lo que escribes

    if (def.tipo === 'interruptor') {
      const etiqueta = el('label', 'interruptor');
      const caja = el('input');
      caja.type = 'checkbox';
      caja.setAttribute('role', 'switch');
      caja.setAttribute('aria-label', def.titulo);
      etiqueta.append(caja, el('span'));
      caja.addEventListener('change', () => (def.clave ? cambiar(def.clave, caja.checked) : def.alCambiar(caja.checked)));
      f.mostrarValor = () => {
        if (def.clave) caja.checked = Boolean(ajustes[def.clave]);
        else if (def.valor) caja.checked = def.valor();
      };
      controles.append(etiqueta);
    } else if (def.tipo === 'opciones') {
      const s = selector(def.opciones);
      s.setAttribute('aria-label', def.titulo);
      s.addEventListener('change', () => (def.poner ? def.poner(s.value) : cambiar(def.clave, s.value)));
      f.mostrarValor = () => {
        const valor = def.leer ? def.leer(ajustes) : ajustes[def.clave];
        if (sinFoco(s)) s.value = def.opciones.some(([v]) => v === valor) ? valor : def.opciones[0][0];
      };
      controles.append(s);
    } else if (def.tipo === 'porModo') {
      // Expandido o contraído para un modo de juego (se guarda en entradasPorModo).
      const s = selector(ENTRADAS);
      s.setAttribute('aria-label', def.titulo);
      s.addEventListener('change', () => cambiar('entradasPorModo', { ...ajustes.entradasPorModo, [def.modo]: s.value }));
      f.mostrarValor = () => {
        if (sinFoco(s)) s.value = ajustes.entradasPorModo?.[def.modo] || 'lazer';
      };
      controles.append(s);
    } else if (def.tipo === 'numero') {
      const n = el('input');
      Object.assign(n, { type: 'number', min: def.min, max: def.max, step: def.paso });
      n.setAttribute('aria-label', def.titulo);
      n.addEventListener('change', () => {
        let valor = Number(n.value);
        if (!Number.isFinite(valor)) valor = ajustes[def.clave];
        valor = Math.min(def.max, Math.max(def.min, valor));
        valor = Number(valor.toFixed(def.decimales || 0));
        n.value = valor;
        cambiar(def.clave, valor);
      });
      f.mostrarValor = () => {
        if (sinFoco(n)) n.value = ajustes[def.clave];
      };
      controles.append(n);
    } else if (def.tipo === 'nombres') {
      // Tus nombres anteriores, separados por comas.
      const t = el('input');
      t.type = 'text';
      t.placeholder = T('nombre1, nombre2');
      t.setAttribute('aria-label', def.titulo);
      const aplicar = () => cambiar('misNombres', t.value.split(',').map((n) => n.trim()).filter(Boolean));
      t.addEventListener('keydown', (e) => e.key === 'Enter' && aplicar());
      const boton = el('button', '', T('Aplicar'));
      boton.addEventListener('click', aplicar);
      f.mostrarValor = () => {
        if (sinFoco(t)) t.value = (ajustes.misNombres || []).join(', ');
      };
      controles.append(t, boton);
    } else if (def.tipo === 'clave') {
      // El ID y el secreto de la aplicación OAuth: los dos campos y UN botón, que guarda y prueba
      // (pedido del usuario, 2026-12-15). Al guardar se vacían y nunca se vuelven a mostrar
      // (pensando en quien hace stream).
      fila.classList.add('con-formulario');
      const formulario = el('form', 'formulario');
      const campo = (nombre) => {
        const etiqueta = el('label', '', nombre);
        const t = el('input');
        t.type = 'password';
        t.autocomplete = 'off';
        t.spellcheck = false;
        t.setAttribute('aria-label', nombre);
        etiqueta.append(t);
        formulario.append(etiqueta);
        return t;
      };
      f.campoId = campo(T('ID de cliente'));
      f.campoSecreto = campo(T('Secreto de cliente'));
      f.boton = el('button', 'principal', T('Guardar y probar'));
      f.boton.type = 'submit';
      formulario.append(f.boton);
      formulario.addEventListener('submit', (e) => {
        e.preventDefault();
        guardarYProbar(f);
      });
      controles.append(formulario);
    } else if (def.tipo === 'tecla') {
      // Una tecla: un botón que dice la elegida; al pulsarlo, espera la nueva.
      const boton = el('button', 'tecla');
      boton.setAttribute('aria-label', def.titulo);
      const quitar = el('button', '', T('Quitar'));
      let esperando = false;
      const dejarDeEsperar = () => {
        esperando = false;
        boton.classList.remove('esperando');
        f.ponerSub(def.sub);
        f.mostrarValor();
      };
      boton.addEventListener('click', () => {
        esperando = true;
        boton.classList.add('esperando');
        boton.textContent = T('Pulsa la tecla…');
      });
      boton.addEventListener('blur', () => esperando && dejarDeEsperar());
      boton.addEventListener('keydown', (e) => {
        if (!esperando) return;
        e.preventDefault();
        if (e.key === 'Escape') return dejarDeEsperar();
        const { tecla, error } = leerTecla(e);
        if (error) f.ponerSub(error, 'mal');
        if (!tecla) return;
        cambiar(def.clave, tecla);
        dejarDeEsperar();
      });
      quitar.addEventListener('click', () => {
        cambiar(def.clave, '');
        f.mostrarValor();
      });
      f.mostrarValor = () => {
        quitar.hidden = !ajustes[def.clave];
        if (!esperando) boton.textContent = nombreDeTecla(ajustes[def.clave]) || T('Elegir tecla');
      };
      controles.append(boton, quitar);
    } else if (def.tipo === 'direccion') {
      const boton = el('button', '', T('Copiar dirección'));
      boton.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(def.direccion);
          boton.textContent = T('Copiada');
        } catch {
          boton.textContent = T('Cópiala a mano');
        }
        setTimeout(() => (boton.textContent = T('Copiar dirección')), 2000);
      });
      controles.append(boton);
    }

    for (const b of def.botones || []) {
      const boton = el('button', b.clase || '', b.texto);
      if (b.id) porId[b.id] = boton;
      boton.addEventListener('click', () => b.accion(boton, f));
      controles.append(boton);
    }
    if (!controles.children.length) controles.remove();
    // Bloqueada hasta que se cumpla algo: el control se apaga y el texto dice qué falta.
    f.bloquear = () => {
      if (!def.bloqueadaSi) return;
      const bloqueada = def.bloqueadaSi(ajustes);
      fila.classList.toggle('bloqueada', bloqueada);
      for (const c of controles.querySelectorAll('input, select')) c.disabled = bloqueada;
      f.ponerSub(bloqueada ? def.subBloqueada : def.sub);
    };
    if (def.id) porId[def.id] = f;
    filas.push(f);
    return f;
  }

  // La tecla que se acaba de pulsar, como la entiende el programa (Atajo.cs: nombres de Keys de
  // .NET): "F9", "Ctrl+Alt+M", "Ctrl+D5". Solo las que no estorban para jugar ni para escribir.
  const TECLAS_SOLAS = { Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    Pause: 'Pause', ScrollLock: 'Scroll' };
  function leerTecla(e) {
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return {}; // falta la otra
    const letra = /^Key([A-Z])$/.exec(e.code)?.[1];
    const numero = /^Digit(\d)$/.exec(e.code)?.[1];
    const sola = /^F\d{1,2}$/.test(e.code) ? e.code : TECLAS_SOLAS[e.code];
    const tecla = sola || letra || (numero && `D${numero}`);
    if (!tecla) return { error: T('Esa tecla no se puede usar. Prueba con F1–F12, Insert, Inicio, Fin, o con Ctrl o Alt y una letra.') };
    if (!sola && !e.ctrlKey && !e.altKey) return { error: T('Con una letra o un número, agrega Ctrl o Alt (solas se usan para jugar).') };
    if (e.altKey && tecla === 'F4') return { error: T('Alt+F4 cierra los programas: elige otra.') };
    return { tecla: [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', tecla].filter(Boolean).join('+') };
  }
  const nombreDeTecla = (texto) => (texto || '').replace(/\bD(\d)$/, '$1').split('+').join(' + ');

  function mostrarValores() {
    document.getElementById('idioma').value = ajustes.idiomaPrograma;
    for (const f of filas) f.mostrarValor();
  }

  function actualizarVisibilidad() {
    for (const f of filas) {
      const { soloPrograma, soloWindows, soloLinux, visibleSi } = f.def;
      f.fila.hidden = (soloPrograma && !enPrograma) || (soloWindows && enLinux) || (soloLinux && !enLinux)
        || (visibleSi && !visibleSi(ajustes));
      f.bloquear();
    }
    const contraen = modosQueSeContraen(ajustes).map((modo) => MODOS_DE_JUEGO.find(([m]) => m === modo)[1]);
    porId.cuandoExpandir.ponerSub(T('Para leer las entradas completas cuando no estás tocando notas. Solo cambia algo en los modos ' +
      'que se contraen mientras juegas; ahora: {modos}.', { modos: contraen.join(', ') }));
    // Una sección sin filas a la vista no se muestra (p. ej. «Top en línea» con la descarga apagada).
    for (const { elemento, suyas } of secciones) elemento.hidden = suyas.every((f) => f.fila.hidden);
  }

  // ------------------------------ las páginas ------------------------------
  //
  // Cuatro páginas con pestañas (pedido del usuario, 2026-12-14: con todo en una sola página
  // uno se pierde): General, En el juego, Stream y Avanzado. Cada página tiene sus secciones.

  const enLinea = (a) => Boolean(a.enLinea);
  // El escritorio de Linux, como lo manda el programa: { nombre, capa, foco } (ver ventana/escritorio.py).
  // En Windows, null: allí se puede todo.
  const escritorio = () => (enLinux ? estadoDelPrograma?.escritorio : null) || null;
  const nombreDelEscritorio = () => escritorio()?.nombre || T('tu escritorio');
  // No deja dibujar encima de otras ventanas (GNOME: no tiene el protocolo wlr-layer-shell).
  const sinCapaPosible = () => escritorio()?.capa === false;
  // Deja dibujar encima, pero no dice dónde está osu! ni si tiene el foco (ni Hyprland, ni KDE, ni Sway).
  const sinFoco = () => escritorio()?.capa === true && escritorio()?.foco === false;
  // La clave sirve: están el ID y el secreto, y osu! no los rechazó.
  const claveLista = () => claveApi.id && claveApi.secreto && claveApi.comprobada !== false;
  const pideClave = (a) => enLinea(a) && (!claveLista() || cambiandoClave);
  // ¿Se usa alguna vez el aspecto de lazer (o el de stable)?
  const usaAspectoLazer = (a) => aspecto(a) !== 'stable';
  const usaAspectoStable = (a) => aspecto(a) !== 'lazer';
  // Los modos que se contraen al jugar: los elegidos así, y los que siguen a tu skin si ella los contrae.
  const modosQueSeContraen = (a) => MODOS_DE_JUEGO.map(([modo]) => modo).filter((modo) => {
    const entradas = a.entradasPorModo?.[modo] || 'lazer';
    return entradas === 'jugando' || (entradas === 'lazer' && hudDeLazer?.marcador?.[modo]?.contraer !== false);
  });
  const algunoSeContrae = (a) => usaAspectoLazer(a) && modosQueSeContraen(a).length > 0;
  const conPosicionManual = (a) => a.posicion === 'manual' || a.estiloEnStable === 'lazer';
  const PAGINAS = {
    general: [
      {
        titulo: T('Contra quién compites'),
        descripcion: T('Cuantas más partidas elijas, más puede tardar el marcador en calcular sus puntajes cuando empiezas un mapa.'),
        filas: [
          { tipo: 'opciones', clave: 'partidasQueMostrar', titulo: T('Partidas anteriores'), opciones: QUE_PARTIDAS,
            sub: T('Según la tabla del juego: en Local, tus partidas; en Global, País o Amigos, las de otros jugadores.') },
          { tipo: 'numero', clave: 'cantidadMias', titulo: T('Cuántas tuyas'), sub: T('Las de mayor puntaje (hasta 50).'), min: 1, max: 50, paso: 1 },
          // Bloqueada hasta tener la clave (pedido del usuario, 2026-12-15): si no, parece que ya se
          // ven partidas en línea.
          { tipo: 'numero', clave: 'cantidadOtros', titulo: T('Cuántas de otros jugadores'), min: 1, max: 50, paso: 1,
            sub: T('Las del top en línea y los replays de otros que ya tengas en el juego (hasta 50).'),
            bloqueadaSi: (a) => !(enLinea(a) && claveLista()),
            subBloqueada: T('Para competir contra otros jugadores, primero completa «Top en línea», aquí abajo. ' +
              'Sin eso solo salen los replays de otros que ya tengas en el juego.') },
        ],
      },
      {
        titulo: T('Cuándo se muestra'),
        filas: [
          { tipo: 'interruptor', clave: 'mostrarEnResultados', titulo: T('Mostrar en la pantalla de resultados') },
          { tipo: 'interruptor', clave: 'mostrarEnReplays', titulo: T('Mostrar en replays de otros jugadores') },
          { tipo: 'interruptor', clave: 'ocultarEnMultijugador', titulo: T('Ocultar en multijugador'),
            sub: T('El juego ya muestra a los demás jugadores.') },
        ],
      },
      {
        titulo: T('Top en línea (opcional)'),
        filas: [
          { tipo: 'interruptor', clave: 'enLinea', titulo: T('Competir con el top del mapa'),
            sub: T('Con la tabla Global (o País, Amigos), descarga las mejores partidas del mapa para competir contra ' +
                 'ellas. Necesita una clave gratuita de tu cuenta de osu!.') },
          { tipo: 'texto', titulo: T('Cómo sacar la clave (un minuto)'), visibleSi: pideClave,
            // (Los nombres de los botones, como los llama osu.ppy.sh en cada idioma.)
            subHtml: T('1. Entra a {enlace} y pulsa «Nueva aplicación OAuth».\n' +
              '2. Nombre: el que quieras. Si pide una dirección de retorno (callback), pon http://localhost\n' +
              '3. Copia aquí abajo el ID y el secreto de cliente, y pulsa «Guardar y probar». No los compartas con nadie.\n' +
              'Solo lee datos públicos (no entra a tu cuenta) y lo descargado no se vuelve a pedir.',
            { enlace: '<a href="https://osu.ppy.sh/home/account/edit#oauth" target="_blank" rel="noopener">' +
              T('osu.ppy.sh → Configuración de tu cuenta → OAuth') + '</a>' }) },
          { tipo: 'clave', id: 'formularioClave', titulo: T('Escribe tu clave'), visibleSi: pideClave,
            sub: T('Se guarda solo en esta computadora y no se vuelve a mostrar.') },
          { tipo: 'texto', id: 'clave', titulo: T('Tu clave'), visibleSi: enLinea,
            botones: [{ id: 'probarClave', texto: T('Probar'), accion: probarClave },
              { id: 'cambiarClave', texto: T('Cambiar'), accion: cambiarClave },
              { id: 'borrarClave', texto: T('Borrar'), clase: 'peligro', accion: borrarClave }] },
          { tipo: 'numero', clave: 'descargarEnLinea', titulo: T('Cuántas descargar por mapa'), min: 1, max: 50, paso: 1, visibleSi: enLinea,
            sub: T('Las primeras de la tabla (hasta 50). Cuantas más, más tarda la primera vez que juegas cada mapa.') },
          { tipo: 'opciones', clave: 'cuandoDescargar', titulo: T('Cuándo descargar'), opciones: CUANDO_DESCARGAR, visibleSi: enLinea,
            sub: T('Al empezar a jugar: solo los mapas que juegas; la primera vez llegan unos segundos tarde. ' +
              'Al elegir: tras 2.5 s en un mapa; están listas antes, pero descarga también mapas que no juegas.') },
        ],
      },
    ],

    juego: [
      {
        titulo: T('Encima del juego'),
        filas: [
          { tipo: 'interruptor', clave: 'encimaDelJuego', titulo: T('Encima del juego'), soloPrograma: true,
            sub: T('Lo ves tú mientras juegas, sobre osu!. Los clics pasan al juego.'), visibleSi: () => !sinCapaPosible() },
          // (Linux: lo que el escritorio no deja hacer; el texto lo pone el estado del programa.)
          { tipo: 'texto', id: 'sinCapa', titulo: T('Encima del juego'), sub: '—', soloLinux: true, visibleSi: sinCapaPosible },
          { tipo: 'interruptor', clave: 'soloSobreOsu', titulo: T('Solo sobre osu!'), soloPrograma: true,
            sub: T('Se oculta si osu! está minimizado o si pasas a otra ventana.'), visibleSi: () => !sinCapaPosible() && !sinFoco() },
          { tipo: 'texto', id: 'sinFoco', titulo: T('Solo sobre osu!'), sub: '—', soloLinux: true, visibleSi: sinFoco },
          { tipo: 'tecla', clave: 'atajoOcultar', titulo: T('Tecla para ocultarlo y mostrarlo'), soloPrograma: true, soloWindows: true,
            sub: T('Funciona mientras juegas. osu! también recibe la tecla: elige una que no uses en el juego.') },
          // En Linux (Wayland) un programa no puede mirar el teclado de los demás: se usa un atajo del escritorio.
          { tipo: 'texto', titulo: T('Tecla para ocultarlo y mostrarlo'), soloLinux: true, visibleSi: () => !sinCapaPosible(),
            sub: T('En Linux, crea un atajo de teclado en tu escritorio que ejecute «osu-mod.py --alternar» (ver ventana/LEEME.md).') },
          { tipo: 'opciones', clave: 'posicion', titulo: T('Posición'), opciones: POSICIONES,
            sub: T('Donde lo pone el juego: en stable, a la altura que usa en cada modo; en lazer, donde lo pone tu skin.') },
          // (Con el aspecto de lazer en stable no hay diseño que leer: siempre manual.)
          { tipo: 'texto', titulo: T('Con el aspecto de lazer en stable'), sub: T('stable no tiene ese marcador, así que se usan X, Y y la escala de aquí abajo.'),
            visibleSi: (a) => a.posicion !== 'manual' && a.estiloEnStable === 'lazer' },
          { tipo: 'numero', clave: 'x', titulo: 'X', sub: T('Píxeles desde la izquierda, en una pantalla de 1920 × 1080 (en otras se adapta solo)'),
            min: 0, max: 1920, paso: 1, visibleSi: conPosicionManual },
          { tipo: 'numero', clave: 'y', titulo: 'Y', sub: T('Píxeles desde arriba, en una pantalla de 1920 × 1080 (en otras se adapta solo)'),
            min: 0, max: 1080, paso: 1, visibleSi: conPosicionManual },
          { tipo: 'numero', clave: 'escala', titulo: T('Escala'), sub: T('1.4 ≈ el tamaño del marcador del juego'),
            min: 0.3, max: 4, paso: 0.05, decimales: 2, visibleSi: conPosicionManual },
          { tipo: 'texto', titulo: T('Volver a la posición de fábrica'), sub: T('La que usa osu! estándar. Se adapta sola al tamaño de tu pantalla.'),
            visibleSi: conPosicionManual, botones: [{ texto: T('Restablecer'), accion: restablecerPosicion }] },
        ],
      },
      {
        titulo: T('Aspecto'),
        filas: [
          { tipo: 'opciones', titulo: T('Aspecto del marcador'), opciones: ASPECTOS, leer: aspecto, poner: ponerAspecto,
            sub: T('Como el marcador del propio juego: si abres stable, el de stable (con los colores y números de tu skin); ' +
                 'si abres lazer, el de lazer. En stable, oculta el marcador del juego con Tab para que no se encimen.') },
          { tipo: 'interruptor', clave: 'fotosEnStable', titulo: T('Fotos de los jugadores en el aspecto de stable'),
            sub: T('Como en el multijugador de stable. (El de lazer siempre las lleva.)'), visibleSi: usaAspectoStable },
          { tipo: 'opciones', clave: 'etiquetaFantasma', titulo: T('Nombre de tus partidas anteriores'), opciones: ETIQUETAS },
        ],
      },
      {
        titulo: T('Expandido o contraído (solo con el aspecto de lazer)'),
        descripcion: T('Contraído: cada entrada muestra solo su puesto y su foto, para tapar menos el juego. El marcador de ' +
          'stable no se contrae: si juegas con ese aspecto, esto no cambia nada. En el stream va siempre expandido.\n' +
          '«Como tu skin de lazer»: cada skin de lazer guarda si su marcador se contrae mientras juegas ' +
          '(«Collapse during gameplay» en su editor de skins).'),
        filas: [
          ...MODOS_DE_JUEGO.map(([modo, nombre, sub]) => ({ tipo: 'porModo', modo, titulo: nombre, sub, visibleSi: usaAspectoLazer })),
          { tipo: 'texto', id: 'hud', titulo: T('Lo que dice tu skin de lazer'), sub: '—', visibleSi: usaAspectoLazer },
        ],
      },
      {
        // (Aparte: antes eran tres interruptores sueltos y no se entendía a qué afectaban. 2026-12-15)
        titulo: T('Si se contrae, cuándo se vuelve a expandir'),
        filas: [
          { tipo: 'texto', id: 'cuandoExpandir', titulo: T('Mientras juegas está contraído, y se expande…'), visibleSi: algunoSeContrae },
          { tipo: 'interruptor', clave: 'expandirEnDescansos', titulo: T('…en los descansos'), sub: T('Las partes del mapa sin notas.'),
            visibleSi: algunoSeContrae },
          { tipo: 'interruptor', clave: 'expandirEnPausa', titulo: T('…en la pausa'), visibleSi: algunoSeContrae },
          { tipo: 'interruptor', clave: 'expandirFueraDeNotas', titulo: T('…al principio y al final'),
            sub: T('Antes de la primera nota y después de la última.'), visibleSi: algunoSeContrae },
        ],
      },
    ],

    stream: [
      {
        titulo: T('En OBS (recomendado)'),
        descripcion: T('En el stream el marcador va siempre arriba, a todo el ancho y expandido: no se mueve con el modo ' +
          'de juego. Se coloca y se escala en OBS, con fondo transparente.'),
        filas: [
          { tipo: 'direccion', titulo: T('Agregarlo a OBS'), direccion: DIRECCION_OBS, copiable: true,
            sub: T('1. En OBS: Fuentes → + → Navegador.\n' +
              '2. En URL pega esta dirección: {direccion}\n' +
              '3. Ancho 400 y alto 1000.\n' +
              '4. Marca «Usar frecuencia de imágenes personalizada» y pon 60, para que se mueva fluido.', { direccion: DIRECCION_OBS }) },
          { tipo: 'interruptor', clave: 'vistaPrevia', titulo: T('Vista previa para OBS'),
            sub: T('Muestra un marcador de ejemplo mientras no juegas, para acomodarlo en OBS. Se apaga sola al cerrar el programa.') },
        ],
      },
      {
        titulo: T('En otro programa de stream'),
        filas: [
          { tipo: 'interruptor', clave: 'ventanaStream', titulo: T('Ventana para stream'), soloPrograma: true,
            sub: T('Si tu programa no tiene fuente de navegador: abre una ventana aparte para capturarla con «Captura de ventana». ' +
                 'Al cerrar esa ventana, esta opción se apaga sola.') },
          { tipo: 'opciones', clave: 'fondoStream', titulo: T('Fondo de la ventana'), opciones: FONDOS, soloPrograma: true,
            leer: (a) => (a.fondoStream === 'verde' ? 'verde' : 'negro'),
            sub: T('El fondo se quita en tu programa de stream. Verde: con el filtro «Fondo croma» (lo normal). ' +
                 'Negro: con el filtro «Clave Luma», o déjalo así si te gusta.'),
            visibleSi: (a) => a.ventanaStream },
        ],
      },
    ],

    avanzado: [
      {
        titulo: T('Partidas'),
        filas: [
          { tipo: 'opciones', clave: 'compararMods', titulo: T('Partidas con otros mods'), opciones: COMPARAR_MODS,
            sub: T('Los mods cambian el puntaje. «Ajustado» pasa el de cada partida a los mods que usas ahora, y muestra los suyos ' +
                 'junto al nombre.') },
          { tipo: 'nombres', titulo: T('Tus nombres anteriores'), sub: T('Solo si cambiaste de nombre en osu!: separados por comas. ' +
            'Las partidas de stable solo guardan el nombre, y así se sabe que esas también son tuyas.') },
        ],
      },
      {
        titulo: T('Juegos detectados'),
        filas: [
          { tipo: 'texto', id: 'stable', titulo: 'osu! stable', sub: '—', copiable: true },
          { tipo: 'texto', id: 'lazer', titulo: 'osu!lazer', sub: '—', copiable: true },
        ],
      },
      {
        titulo: T('Versiones nuevas'),
        filas: [
          { tipo: 'interruptor', titulo: T('Avisar cuando haya una versión nueva'),
            valor: () => Boolean(ajustes.avisarVersionNueva), alCambiar: ponerAvisosDeVersion,
            sub: T('Aquí arriba, nunca encima del juego. Le pregunta a GitHub cuál es la última versión; no manda datos tuyos ' +
              'ni instala nada solo.') },
        ],
      },
      {
        titulo: T('Estado'),
        descripcion: T('Si algo no aparece, «Marcador» dice por qué.'),
        filas: [
          { tipo: 'texto', id: 'marcador', titulo: T('Marcador'), copiable: true,
            sub: enPrograma ? T('esperando datos de tosu') : T('sin el programa: solo la fuente de navegador (OBS)') },
          { tipo: 'texto', id: 'tosu', titulo: T('tosu (el programa que lee osu!)'), sub: '—', copiable: true },
          { tipo: 'texto', id: 'grabador', titulo: T('Grabador'), sub: '—', copiable: true },
          { tipo: 'texto', id: 'descarga', titulo: T('Top en línea'), sub: '—', copiable: true },
          { tipo: 'texto', titulo: T('Archivos'), soloPrograma: true, sub: T('El registro sirve para averiguar qué pasó si algo falla.'),
            botones: [
              { texto: T('Registro'), accion: () => avisarAlPrograma({ tipo: 'abrir', que: 'registro' }) },
              { texto: T('Partidas guardadas'), accion: () => avisarAlPrograma({ tipo: 'abrir', que: 'partidas' }) },
            ] },
        ],
      },
    ],
  };

  const secciones = []; // { elemento, suyas: [filas] }

  function armarSecciones(lista, contenedor) {
    for (const seccion of lista) {
      const s = el('section');
      s.append(el('h2', '', seccion.titulo));
      if (seccion.descripcion) s.append(el('p', 'descripcion', seccion.descripcion));
      const grupo = el('div', 'grupo');
      const suyas = seccion.filas.map(crearFila);
      for (const f of suyas) grupo.append(f.fila);
      s.append(grupo);
      contenedor.append(s);
      secciones.push({ elemento: s, suyas });
    }
  }

  // El idioma: las traducciones llegan al cargar la página, así que al cambiarlo se recarga.
  function armarIdiomas() {
    const { idioma, idiomas } = TEXTOS;
    document.documentElement.lang = idioma === 'zh' ? 'zh-Hans' : idioma;
    for (const e of document.querySelectorAll('[data-t]')) e.textContent = T(e.textContent.trim().replace(/\s+/g, ' '));
    document.getElementById('pestanas').setAttribute('aria-label', T('Páginas de la configuración'));
    const s = document.getElementById('idioma');
    s.append(new Option(T('Idioma de la computadora'), 'auto'), ...Object.entries(idiomas).map(([id, nombre]) => new Option(nombre, id)));
    s.disabled = true; // hasta leer los ajustes (ver armar)
  }

  function armar() {
    const idioma = document.getElementById('idioma');
    idioma.disabled = false;
    idioma.addEventListener('change', async () => {
      cambiar('idiomaPrograma', idioma.value);
      clearTimeout(temporizadorGuardar);
      await guardar();
      location.reload();
    });
    for (const [nombre, lista] of Object.entries(PAGINAS)) armarSecciones(lista, document.getElementById(`pagina-${nombre}`));

    // Las pestañas: se abre la página de la vez anterior (la primera vez, General).
    const pestanas = [...document.querySelectorAll('#pestanas [data-pagina]')];
    const mostrarPagina = (nombre) => {
      if (!PAGINAS[nombre]) nombre = 'general';
      for (const p of pestanas) {
        const esta = p.dataset.pagina === nombre;
        p.setAttribute('aria-selected', String(esta));
        p.tabIndex = esta ? 0 : -1;
        document.getElementById(`pagina-${p.dataset.pagina}`).hidden = !esta;
      }
      try {
        localStorage.setItem(CLAVE_PAGINA, nombre);
      } catch {} // sin almacenamiento: no se recuerda
    };
    let guardada = null;
    try {
      guardada = localStorage.getItem(CLAVE_PAGINA);
    } catch {}
    mostrarPagina(guardada);
    for (const p of pestanas) p.addEventListener('click', () => mostrarPagina(p.dataset.pagina));

    // La demo: un botón en el resumen de arriba (solo dentro del programa).
    const demo = document.getElementById('boton-demo');
    demo.hidden = !enPrograma;
    demo.addEventListener('click', () => avisarAlPrograma({ tipo: 'demo', activo: !estadoDelPrograma?.demo }));
    // Con el ejemplo puesto: verlo como en stable o como en lazer (no cambia los ajustes).
    for (const boton of document.querySelectorAll('#aspecto-demo button')) {
      boton.addEventListener('click', () => avisarAlPrograma({ tipo: 'demo', activo: true, como: boton.dataset.como }));
    }
    document.getElementById('boton-tosu').addEventListener('click', () => avisarAlPrograma({ tipo: 'reintentarTosu' }));
  }

  // ------------------------------ versiones nuevas y donaciones ------------------------------

  const DIAS_MAS_TARDE = 3;
  const avisoVersion = document.getElementById('aviso-version');
  let versionDelAviso = '';

  async function mirarVersion() {
    const v = await pedir('/version-nueva', { espera: 12000 });
    versionDelAviso = v?.nueva || '';
    avisoVersion.hidden = !versionDelAviso;
    if (!versionDelAviso) return;
    document.getElementById('aviso-version-titulo').textContent = T('Hay una versión nueva: {nueva}', { nueva: v.nueva });
    document.getElementById('aviso-version-detalle').textContent =
      T('Tienes la {actual}. Al actualizar se conservan tus ajustes y tus partidas.', { actual: v.actual });
    document.getElementById('version-descargar').href = v.enlace;
  }

  // El interruptor de Avanzado: al volver a activarlo se olvida lo que se había saltado.
  async function ponerAvisosDeVersion(activar) {
    cambiar('avisarVersionNueva', activar);
    if (activar) {
      cambiar('versionSaltada', '');
      cambiar('recordarVersion', 0);
    }
    clearTimeout(temporizadorGuardar);
    await guardar();
    mirarVersion();
  }

  function armarAvisoDeVersion() {
    const alPulsar = (id, accion) => document.getElementById(id).addEventListener('click', () => {
      accion();
      avisoVersion.hidden = true;
      mostrarValores();
    });
    alPulsar('version-luego', () => cambiar('recordarVersion', Date.now() + DIAS_MAS_TARDE * 24 * 3600 * 1000));
    alPulsar('version-saltar', () => cambiar('versionSaltada', versionDelAviso));
    alPulsar('version-nunca', () => cambiar('avisarVersionNueva', false));
    mirarVersion();
    setInterval(mirarVersion, 3600 * 1000);
  }

  async function ponerBotonDonar() {
    const enlace = (await pedir('/donaciones'))?.enlace;
    if (!enlace) return;
    const boton = document.getElementById('donar');
    boton.href = enlace;
    boton.title = T('GhostBoard es gratis. Si te sirve, puedes apoyar el proyecto.');
    boton.hidden = false;
  }

  // X, Y y escala de fábrica (los da el grabador: servicios/ajustes.mjs).
  async function restablecerPosicion() {
    const deFabrica = await pedir('/ajustes?porDefecto=1');
    if (!deFabrica) return;
    for (const clave of ['x', 'y', 'escala']) cambiar(clave, deFabrica[clave]);
    mostrarValores();
  }

  // ------------------------------ la clave de la API ------------------------------

  async function leerClave() {
    const leida = await pedir('/credenciales');
    if (leida) claveApi = leida;
    mostrarClave();
  }

  function mostrarClave() {
    const guardada = claveApi.id && claveApi.secreto;
    const [texto, tono] = probandoClave ? [probandoClave, '']
      : errorDeClave ? [errorDeClave, 'mal']
        : !guardada ? [T('Todavía no hay ninguna guardada.'), '']
          : claveApi.comprobada === false ? [T('Guardada, pero osu! no la acepta: el ID o el secreto no son válidos.'), 'mal']
            : claveApi.comprobada ? [T('Guardada y comprobada: osu! la acepta.'), 'bien']
              : [T('Guardada. Pulsa «Probar» para comprobar que osu! la acepta.'), ''];
    porId.clave.ponerSub(texto, tono);
    for (const id of ['probarClave', 'cambiarClave', 'borrarClave']) {
      porId[id].hidden = !guardada;
      porId[id].disabled = Boolean(probandoClave);
    }
    porId.cambiarClave.textContent = cambiandoClave ? T('Cancelar') : T('Cambiar');
    if (!claveLista()) porId.cambiarClave.hidden = true; // (el formulario ya está a la vista)
    porId.formularioClave.boton.disabled = Boolean(probandoClave);
    if (ajustes) actualizarVisibilidad(); // el formulario y lo que se bloquea sin clave
  }

  // «Guardar y probar»: guarda los dos valores y le pregunta a osu! si sirven.
  async function guardarYProbar({ campoId, campoSecreto }) {
    const clientId = campoId.value.trim();
    const clientSecret = campoSecreto.value.trim();
    errorDeClave = !clientId || !clientSecret ? T('Faltan datos: escribe el ID y el secreto.')
      : !/^\d+$/.test(clientId) ? T('El ID de cliente es un número (el texto largo es el secreto).') : '';
    if (errorDeClave) return mostrarClave();
    // Vaciar los campos: lo guardado no queda a la vista.
    campoId.value = '';
    campoSecreto.value = '';
    const guardada = await pedir('/credenciales', { metodo: 'POST', cuerpo: { clientId, clientSecret } });
    if (!guardada) {
      errorDeClave = T('No se pudo guardar: el grabador no responde.');
      return mostrarClave();
    }
    claveApi = guardada;
    cambiandoClave = false;
    await probarClave();
  }

  async function probarClave() {
    errorDeClave = '';
    probandoClave = T('Probando…');
    mostrarClave();
    const respuesta = await pedir('/en-linea/probar', { espera: 25000 });
    probandoClave = '';
    // Si osu! la rechazó, lo dice el grabador (comprobada: false). Aquí, los demás problemas.
    errorDeClave = respuesta?.ok ? '' : T('No se pudo comprobar: {error}.', { error: respuesta?.error || T('el grabador no responde') });
    const leida = await pedir('/credenciales');
    if (leida) claveApi = leida;
    if (claveApi.comprobada === false) errorDeClave = '';
    mostrarClave();
  }

  function cambiarClave() {
    cambiandoClave = !cambiandoClave;
    errorDeClave = '';
    mostrarClave();
  }

  async function borrarClave() {
    claveApi = (await pedir('/credenciales/borrar', { metodo: 'POST', cuerpo: {} })) || claveApi;
    cambiandoClave = false;
    errorDeClave = '';
    mostrarClave();
  }

  // ------------------------------ estado ------------------------------

  // 'Skin «X» (escala de interfaz 0.8)\nosu!, osu!taiko: al centro a la izquierda, contraído al jugar\n…'
  function describirHud(hud) {
    if (!hud?.marcador) {
      return ultimoEstado?.juegos?.lazer.encontrado ? T('Todavía no se leyó (se lee al abrir el programa).')
        : T('No hay lazer en esta computadora: se contrae al jugar, como viene de fábrica en lazer.');
    }
    const iguales = new Map(); // lo que dice de cada modo → los modos que dicen lo mismo
    for (const [modo, nombre] of MODOS_DE_JUEGO) {
      const m = hud.marcador[modo];
      if (!m) continue;
      const texto = `${ANCLAJES[m.anclaje] || m.anclaje}, ${m.contraer !== false ? T('contraído al jugar') : T('siempre expandido')}`;
      iguales.set(texto, [...(iguales.get(texto) || []), nombre]);
    }
    const lineas = [T('Skin «{nombre}» (escala de interfaz {escala})', { nombre: hud.skin?.nombre || '?', escala: hud.escalaInterfaz ?? 1 }),
      ...[...iguales].map(([texto, modos]) => `${modos.join(', ')}: ${texto}`)];
    if (!['Off', 'Gameplay', undefined].includes(hud.escalado?.modo)) lineas.push(T('Con «Screen scaling» activado.'));
    return lineas.join('\n');
  }

  // El resumen de arriba: si todo está listo y, si no, qué falta. Pensado para quien solo
  // quiere el marcador: una frase y, si hace falta, un botón.
  //   estado: lo de GET /estado (null si el grabador no responde).
  function resumir(estado) {
    if (!estado) {
      return { tipo: 'mal', titulo: T('El grabador no responde'),
        detalle: enPrograma ? T('Cierra el programa y vuelve a abrirlo. Si sigue igual, mira el registro (Avanzado → Estado).')
          : T('El grabador es parte del programa: ¿está abierto?') };
    }
    if (estadoDelPrograma?.demo) {
      // Empieza con el aspecto que verías al jugar; con los botones se ve el otro.
      const juego = estado.juego || (estado.juegos?.stable.encontrado ? 'stable' : 'lazer');
      const alJugar = (juego === 'stable' ? ajustes?.estiloEnStable : ajustes?.estiloEnLazer) || juego;
      const como = estadoDelPrograma.demoComo || alJugar;
      const lineas = [T('Una partida inventada encima de todo, con el aspecto de {juego}. Se quita sola al empezar una partida de verdad.',
        { juego: NOMBRES_DEL_JUEGO[como] })];
      if (alJugar !== juego || como !== alJugar) {
        lineas.push(T('Al jugar en {juego} verás el de {aspecto}: se elige en En el juego → Aspecto.',
          { juego: NOMBRES_DEL_JUEGO[juego], aspecto: NOMBRES_DEL_JUEGO[alJugar] }));
      }
      return { tipo: 'espera', titulo: T('Mostrando un ejemplo'), como, detalle: lineas.join('\n') };
    }
    // La versión empaquetada, la primera vez: baja tosu y lo que usa el importador.
    const preparando = estadoDelPrograma?.preparando;
    const fallo = estadoDelPrograma?.fallo;
    if (preparando) return { tipo: 'espera', titulo: T('Preparando (solo la primera vez)'), detalle: preparando };
    if (!estado.tosu) {
      const tosu = estadoDelPrograma?.tosu;
      const queEs = T('tosu es el programa que lee los datos de osu!, sin tocar el juego.');
      if (tosu?.estado === 'falta' && fallo) {
        return { tipo: 'mal', titulo: T('Falta tosu'), reintentar: T('Reintentar'), detalle: `${queEs} ${fallo} ${T('¿Hay internet?')}` };
      }
      if (tosu?.estado === 'fallo') {
        return { tipo: 'mal', titulo: T('tosu no funciona'), reintentar: T('Descargarlo de nuevo'),
          detalle: `${queEs} ${T('Problema: {problema}.', { problema: tosu.detalle })}` };
      }
      return { tipo: 'espera', titulo: T('Conectando con tosu…'),
        detalle: `${queEs} ${T('Si tarda, mira Avanzado → Estado.')}` };
    }
    if (!estado.juego) {
      return { tipo: 'espera', titulo: T('Abre osu!'), detalle: T('Stable o lazer: se detecta solo. El marcador aparece cuando juegas.') };
    }
    if (estado.tosuAtascado) { // (ver servicios/grabador.mjs)
      return { tipo: 'espera', titulo: T('tosu no terminó de leer osu!lazer'),
        detalle: `${T('Pasa cuando lazer tarda en arrancar.')} ${estadoDelPrograma?.tosu?.estado === 'abierto'
          ? T('GhostBoard lo vuelve a abrir solo: tarda unos segundos.')
          : T('Cierra GhostBoard (y tosu, si lo abriste aparte) y vuelve a abrirlo con lazer ya abierto.')}` };
    }
    // El importador no pudo leer la base de lazer: sin tus partidas ni tu skin (2026-12-17: lazer se
    // actualizó y cambió el formato de su base). Ver lazerIlegible en servicios/grabador.mjs.
    if (estado.lazerIlegible && estado.juego === 'lazer') {
      return { tipo: 'mal', titulo: T('GhostBoard no puede leer los datos de osu!lazer'), detalle: porQueNoSeLeeLazer(estado) };
    }
    const juego = NOMBRES_DEL_JUEGO[estado.juego] || 'osu!';
    // Con «Encima del juego» apagado, al jugar no se ve nada (solo en OBS): decirlo, para no
    // creer que falla (2026-12-17: lo había apagado para probar OBS y después no lo veía al jugar).
    // (En Linux, puede que el escritorio no lo deje: GNOME.)
    const sinCapa = !enPrograma || !ajustes ? ''
      : sinCapaPosible() ? `\n${T('En {escritorio} no se puede dibujar encima del juego: usa OBS o la ventana para stream.', { escritorio: nombreDelEscritorio() })}`
        : !ajustes.encimaDelJuego ? `\n${T('No se dibuja encima del juego: «Encima del juego» está apagado (pestaña En el juego).')}` : '';
    if (estado.grabando) {
      const mapa = estado.mapa || {};
      const nombre = `${mapa.artista || ''} - ${mapa.titulo || ''}${mapa.dificultad ? ` [${mapa.dificultad}]` : ''}`;
      return { tipo: 'bien', titulo: T('Jugando en {juego}', { juego }),
        detalle: T('Se guarda esta partida: {mapa}', { mapa: nombre }) + sinCapa };
    }
    if (estadoDelPrograma?.ocultoConAtajo) {
      return { tipo: 'espera', titulo: T('Marcador oculto con tu tecla'),
        detalle: T('Pulsa {tecla} otra vez para mostrarlo.', { tecla: nombreDeTecla(ajustes?.atajoOcultar) || T('la tecla') }) };
    }
    return { tipo: 'bien', titulo: T('Listo · {juego}', { juego }),
      detalle: T('El marcador aparece cuando juegas o ves un replay.') + sinCapa + (fallo ? `\n${T('Ojo: {problema}', { problema: fallo })}` : '') };
  }

  function mostrarResumen(estado) {
    const r = resumir(estado);
    const tarjeta = document.getElementById('resumen');
    tarjeta.className = r.tipo;
    document.getElementById('resumen-titulo').textContent = r.titulo;
    document.getElementById('resumen-detalle').textContent = r.detalle;
    const botonTosu = document.getElementById('boton-tosu');
    botonTosu.hidden = !(r.reintentar && enPrograma && !enLinux); // (en Linux el programa no baja tosu)
    botonTosu.textContent = r.reintentar || '';
    document.getElementById('aspecto-demo').hidden = !r.como;
    for (const boton of document.querySelectorAll('#aspecto-demo button')) boton.setAttribute('aria-pressed', boton.dataset.como === r.como);
    document.getElementById('boton-demo').textContent = estadoDelPrograma?.demo ? T('Quitar el ejemplo') : T('Ver un ejemplo');
  }

  // Las filas de Avanzado: [texto, 'bien' | 'mal' | ''].
  function describirTosu(estado) {
    const { estado: como, detalle, version, carpeta } = estadoDelPrograma?.tosu || {};
    const cual = version ? ` (${T('versión {version}', { version })})` : '';
    if (estadoDelPrograma?.preparando) return [estadoDelPrograma.preparando];
    if (como === 'aparte') return estado.tosu ? [T('Funciona: ya estaba abierto aparte, no lo abrió este programa.'), 'bien']
      : [T('No responde: ya estaba abierto aparte, no lo abrió este programa.'), 'mal'];
    if (como === 'falta') return [`${T('Todavía no se descargó.')} ${estadoDelPrograma.fallo || ''}`.trim(), 'mal'];
    if (como === 'fallo') return [T('No funciona: {problema}.', { problema: detalle }), 'mal'];
    if (!estado.tosu) return [como ? T('Descargado{version}; abriéndose…', { version: cual }) : T('No responde (¿está abierto?).')];
    return [como ? T('Descargado y funcionando{version}.\nEn {carpeta}', { version: cual, carpeta }) : T('Funciona.'), 'bien'];
  }

  function describirStable({ juegos, juego, stableAbierto }) {
    const s = juegos.stable;
    if (!s.encontrado) return [T('No se detectó. Si lo tienes en esta computadora, ábrelo una vez y aparece aquí.')];
    const problemas = [!s.datos && T('Falta osu!.db: abre stable una vez.'), !s.configuracion && T('Falta su archivo de configuración: abre stable una vez.')].filter(Boolean);
    const lineas = [T('Detectado en {carpeta}', { carpeta: s.carpeta }),
      ...(problemas.length ? problemas : [T('Configuración: bien. Replays guardados: {n}.', { n: s.replays })])];
    if (juego === 'stable') lineas.push(stableAbierto?.skin ? T('Abierto ahora, con la skin «{skin}».', { skin: stableAbierto.skin }) : T('Abierto ahora.'));
    return [lineas.join('\n'), problemas.length ? 'mal' : 'bien'];
  }

  function porQueNoSeLeeLazer(estado) {
    return estado.lazerIlegible === 'nueva'
      ? T('osu!lazer se actualizó y ahora guarda sus datos de una forma que esta versión de GhostBoard todavía no entiende. El marcador sale sin tus partidas anteriores y puede que no donde lo pone tu skin. Hace falta actualizar GhostBoard.')
      : T('No se pudo leer su base de datos (client.realm). El marcador sale sin tus partidas anteriores. Más detalles en el registro.');
  }

  function describirLazer({ juegos, juego, lazerIlegible }, hud) {
    if (!juegos.lazer.encontrado) return [T('No se detectó. Si lo tienes en esta computadora, ábrelo una vez y aparece aquí.')];
    if (lazerIlegible) {
      return [[T('Detectado en {carpeta}', { carpeta: juegos.lazer.carpeta }), porQueNoSeLeeLazer({ lazerIlegible })].join('\n'), 'mal'];
    }
    const lineas = [T('Detectado en {carpeta}', { carpeta: juegos.lazer.carpeta }),
      hud?.marcador ? T('Configuración: bien (skin «{skin}»).', { skin: hud.skin?.nombre || '?' }) : T('Configuración: todavía no se leyó.')];
    if (juego === 'lazer') lineas.push(T('Abierto ahora.'));
    return [lineas.join('\n'), hud?.marcador ? 'bien' : ''];
  }

  let ultimoEstado = null;

  async function actualizarEstado() {
    const [estado, hud] = await Promise.all([pedir('/estado'), pedir('/hud')]);
    ultimoEstado = estado;
    // Empezaste a jugar con el ejemplo puesto: quitarlo, para que se vea el marcador de verdad.
    if (estado?.grabando && estadoDelPrograma?.demo) avisarAlPrograma({ tipo: 'demo', activo: false });
    mostrarResumen(estado);
    if (estado) {
      porId.tosu.ponerSub(...describirTosu(estado));
      porId.stable.ponerSub(...describirStable(estado));
      porId.lazer.ponerSub(...describirLazer(estado, hud));
      const mapa = estado.mapa || {};
      let texto = estado.grabando ? T('Guardando: {mapa}', { mapa: `${mapa.artista || ''} - ${mapa.titulo || ''}` }) : T('Esperando una partida.');
      if (!estado.importador) texto += `\n${T('Falta el importador: tus replays no se usan.')}`;
      porId.grabador.ponerSub(texto, estado.importador ? '' : 'mal');
      porId.descarga.ponerSub(estado.enLinea || '—');
    }
    if (hud) {
      hudDeLazer = hud;
      porId.hud.ponerSub(describirHud(hud));
      if (ajustes) actualizarVisibilidad(); // (qué modos se contraen)
    }
  }

  // El programa de Windows manda su estado cada segundo.
  programa?.addEventListener('message', (evento) => {
    const datos = evento.data;
    if (datos?.tipo !== 'estado') return;
    const escritorioAntes = JSON.stringify(escritorio());
    estadoDelPrograma = datos;
    if (!ajustes) return; // (todavía no están las filas: en el próximo, dentro de 1 s)
    porId.marcador.ponerSub(datos.marcador || '—');
    if (JSON.stringify(escritorio()) !== escritorioAntes) { // (Linux: lo que deja hacer el escritorio)
      const nombre = nombreDelEscritorio();
      porId.sinCapa.ponerSub(T('En {escritorio} no se puede dibujar encima de otras ventanas. Usa la fuente de navegador de OBS o la ventana para stream (pestaña Stream).', { escritorio: nombre }));
      porId.sinFoco.ponerSub(T('En {escritorio}, GhostBoard no puede saber dónde está osu!: el marcador ocupa la pantalla entera y se ve durante la partida aunque pases a otra ventana. Juega con osu! en pantalla completa.', { escritorio: nombre }));
      actualizarVisibilidad();
    }
    const aviso = document.getElementById('aviso-programa'); // p. ej. "hay cambios sin compilar"
    aviso.textContent = datos.aviso || '';
    aviso.hidden = !datos.aviso;
    mostrarResumen(ultimoEstado); // (el botón de la demo y lo de tosu)
    const version = document.getElementById('version');
    version.textContent = datos.version ? T('versión {version}', { version: datos.version }) : '';
  });

  // ------------------------------ arranque ------------------------------

  // Las opciones se muestran cuando ya se leyeron los ajustes: si no, por un instante se podía pulsar
  // una que no se guardaba, y se veían todas (pasó el 2026-12-16, en las pruebas).
  async function empezar() {
    armarIdiomas();
    document.getElementById('aviso-navegador').hidden = enPrograma;
    let leidos = await pedir('/ajustes?completos=1');
    while (!leidos) {
      await new Promise((r) => setTimeout(r, 1500)); // el grabador todavía no responde
      leidos = await pedir('/ajustes?completos=1');
    }
    ajustes = leidos;
    armar();
    mostrarValores();
    actualizarVisibilidad();
    leerClave();
    armarAvisoDeVersion();
    ponerBotonDonar();
    actualizarEstado();
    setInterval(actualizarEstado, 2000);
    setInterval(releerAjustes, 3000);
    avisarAlPrograma({ tipo: 'lista' });
  }
  empezar();
})();
