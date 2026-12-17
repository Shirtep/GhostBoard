// Dibuja el marcador con el estilo de lazer y anima los cambios de lugar.
//
// Todas las medidas están en "unidades de lazer" y se multiplican por `u` (píxeles por
// unidad). Se dibuja a tamaño real, sin agrandar con transform: scale(): así el navegador
// no baja la calidad mientras se mueven las entradas.
class Marcador {
  constructor(contenedor, config) {
    this.contenedor = contenedor; // la "caja" del marcador (recorta lo que no cabe)
    this.lista = document.createElement('div'); // las entradas (se desplaza si no caben)
    this.lista.className = 'lista';
    contenedor.append(this.lista);
    this.config = config;
    this.entradas = new Map(); // id → partes de la entrada en pantalla
    this.altoEntrada = 38;
    this.espacio = 2.5;
    this.u = 1;
    this.anchoEntrada = config.ancho;
    this.altoCaja = null;
    this.ultimaLista = null;
    this.desplazamiento = 0;
    this.hayQueDesplazar = false;
    this.ponerIdioma('');
  }

  // Lugar y tamaño (ver posicion.js).
  colocar(p) {
    this.u = p.escalaX;
    const s = this.contenedor.style;
    s.left = `${p.x}px`;
    s.top = `${p.y}px`;
    s.setProperty('--u', `${this.u}px`);
    s.width = p.anchoCaja ? `${p.anchoCaja * this.u}px` : '';
    s.height = p.altoCaja ? `${p.altoCaja * this.u}px` : '';
    this.contenedor.classList.toggle('recortada', Boolean(p.anchoCaja));
    this.lista.style.left = `${p.margenIzquierdo * this.u}px`;
    this.altoCaja = p.altoCaja;
    this.anchoEntrada = p.anchoEntrada;
    for (const entrada of this.entradas.values()) this.ajustarAncho(entrada.elemento);
    if (this.ultimaLista) this.mostrar(this.ultimaLista); // lugares con el tamaño nuevo
  }

  // Números como en tu lazer: en español, "198.816" y "89,58%".
  ponerIdioma(idioma) {
    let grupo = ',';
    let decimal = '.';
    try {
      const partes = new Intl.NumberFormat(idioma || undefined).formatToParts(1234567.5);
      grupo = partes.find((p) => p.type === 'group')?.value ?? grupo;
      decimal = partes.find((p) => p.type === 'decimal')?.value ?? decimal;
    } catch {}
    this.formatoEntero = (n) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, grupo);
    this.formatoPorcentaje = (n) => n.toFixed(2).replace('.', decimal) + '%';
  }

  // Como lazer con "Collapse during gameplay": mientras juegas, solo la posición y el avatar.
  contraer(si) {
    this.contenedor.classList.toggle('contraida', si);
  }

  // Aparecer y desaparecer con un fundido (300 ms, en estilo.css).
  visible(mostrar) {
    if (mostrar === this.visibleAntes) return;
    this.visibleAntes = mostrar;
    clearTimeout(this.temporizadorOcultar);
    // La ventana encima del juego (el programa de Linux o el de Windows) se oculta entera fuera
    // de la partida. En OBS o el navegador no hace nada.
    // (conexiones.js) Si no es el estilo que se usa (ver elegirEstilo en principal.js), no avisa.
    const avisar = (mensaje) => this.avisa !== false && avisarAlPrograma(mensaje);
    if (mostrar) {
      avisar('mostrar'); // primero aparece la ventana (todavía transparente)…
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (this.visibleAntes) this.contenedor.classList.remove('oculto'); // …y luego el fundido
        })
      );
    } else {
      this.contenedor.classList.add('oculto');
      this.temporizadorOcultar = setTimeout(() => avisar('ocultar'), 350); // al terminar el fundido
    }
  }

  // lista: [{ id, tipo: 'tu' | 'fantasma', nombre, avatar, puntaje, precision, combo }]
  mostrar(lista) {
    this.ultimaLista = lista;
    // Mayor puntaje arriba. En empate, tu partida en curso va debajo (como en lazer).
    const ordenada = [...lista].sort(
      (a, b) => b.puntaje - a.puntaje || (a.tipo === 'tu') - (b.tipo === 'tu')
    );
    const presentes = new Set();
    let yTuya = 0;

    ordenada.forEach((datos, indice) => {
      const posicion = indice + 1;
      const y = indice * (this.altoEntrada + this.espacio);
      if (datos.tipo === 'tu') yTuya = y;
      const entrada = this.entradas.get(datos.id) || this.crear(datos.id, y);
      presentes.add(datos.id);

      entrada.y = y;
      entrada.elemento.style.transform = `translateY(${y * this.u}px)`;

      const colores = this.config.colores;
      const color = posicion === 1 ? colores.primero : datos.tipo === 'tu' ? colores.tu : colores.otros;
      if (entrada.color !== color) {
        entrada.color = color;
        const s = entrada.elemento.style;
        s.setProperty('--fondo-izquierda', `linear-gradient(${rgba(color, 0.2)}, ${rgba(color, 0.5)})`);
        s.setProperty('--fondo-derecha', `linear-gradient(${rgba(color, 0.1)}, ${rgba(color, 0.3)})`);
        s.setProperty('--borde', rgba(color, 0.75));
      }
      // El primero y tu partida tienen la parte izquierda más ancha.
      entrada.elemento.classList.toggle('ancha', posicion === 1 || datos.tipo === 'tu');

      poner(entrada.posicion, `#${posicion}`);
      poner(entrada.nombre, datos.nombre);
      poner(entrada.puntaje, this.formatoEntero(datos.puntaje));
      this.ponerMods(entrada, datos.mods || []);
      // Antes de la primera nota tosu da 0 % de precisión; lazer muestra 100 %.
      const precision = datos.puntaje === 0 && !datos.precision ? 100 : Number(datos.precision);
      poner(entrada.precision, this.formatoPorcentaje(precision));
      poner(entrada.combo, `${datos.combo}x`);

      if (entrada.idAvatar !== datos.avatar) {
        entrada.idAvatar = datos.avatar;
        entrada.imagen.style.visibility = 'visible';
        if (datos.avatar) entrada.imagen.src = `https://a.ppy.sh/${datos.avatar}`;
        else entrada.imagen.style.visibility = 'hidden';
      }
    });

    // Quitar las que ya no están.
    for (const [id, entrada] of this.entradas) {
      if (!presentes.has(id)) {
        entrada.elemento.remove();
        this.entradas.delete(id);
      }
    }

    // Si no caben todas, desplazar la lista para que tu entrada quede al centro (como lazer).
    this.altoTotal = ordenada.length * (this.altoEntrada + this.espacio) - this.espacio;
    this.hayQueDesplazar = Boolean(this.altoCaja && this.altoTotal > this.altoCaja);
    let desplazamiento = 0;
    if (this.hayQueDesplazar) {
      desplazamiento = yTuya + this.altoEntrada / 2 - this.altoCaja / 2;
      desplazamiento = Math.max(0, Math.min(desplazamiento, this.altoTotal - this.altoCaja));
    }
    this.desplazamiento = desplazamiento;
    this.lista.style.transform = `translateY(${-desplazamiento * this.u}px)`;
    this.vigilarBordes();
  }

  // ---------- Difuminado de los bordes (DrawableGameplayLeaderboard.Update) ----------
  // Solo cuando la lista no cabe. Las entradas que asoman por el borde de arriba o de
  // abajo se desvanecen en una entrada de alto. El borde de arriba no se difumina si la
  // lista está al principio, ni el de abajo si está al final. Se recalcula en cada cuadro
  // mientras haya movimiento, con las posiciones animadas de ese momento.

  vigilarBordes() {
    if (!this.hayQueDesplazar) {
      if (this.conBordes) {
        this.conBordes = false;
        for (const entrada of this.entradas.values()) ponerMascara(entrada, '');
      }
      return;
    }
    this.conBordes = true;
    this.bordesHasta = performance.now() + 600; // lo que duran las animaciones, y un poco más
    if (!this.cuadroPedido) {
      this.cuadroPedido = true;
      requestAnimationFrame(() => this.difuminarBordes());
    }
  }

  difuminarBordes() {
    this.cuadroPedido = false;
    if (!this.conBordes) return;
    const alto = this.altoEntrada;
    const actual = -yActual(this.lista) / this.u; // desplazamiento en este instante
    const alPrincipio = actual <= 1;
    const alFinal = actual >= this.altoTotal - this.altoCaja - 1;
    const arriba = actual + alto - (alPrincipio ? alto : 0);
    const abajo = actual + this.altoCaja - (alFinal ? 0 : alto);

    for (const entrada of this.entradas.values()) {
      const y = yActual(entrada.elemento) / this.u;
      const fin = y + alto;
      const difuminarArriba = y <= arriba;
      const difuminarAbajo = fin >= abajo;
      // Opacidad arriba y abajo de la entrada. Como lazer: se limita a 1 por arriba, pero no
      // a 0 por abajo, así la entrada del borde llega a transparente justo en el límite.
      let mascara = '';
      if (!difuminarArriba && !difuminarAbajo) mascara = '';
      else if (y > abajo + alto || fin < arriba - alto) mascara = degradado(0, 0);
      else if (difuminarAbajo) mascara = degradado(Math.min(1, 1 - (y - abajo) / alto), Math.min(1, 1 - (fin - abajo) / alto));
      else mascara = degradado(Math.min(1, 1 - (arriba - y) / alto), Math.min(1, 1 - (arriba - fin) / alto));
      ponerMascara(entrada, mascara);
    }
    if (performance.now() < this.bordesHasta) {
      this.cuadroPedido = true;
      requestAnimationFrame(() => this.difuminarBordes());
    }
  }

  // Los mods de una partida (solo con "ajustado a tus mods"), como las pastillas pequeñas de
  // lazer (ModSwitchTiny): la sigla sobre el color de su tipo y, si la velocidad no es la de
  // fábrica, una extensión oscura con ella ("0,8x").
  ponerMods(entrada, mods) {
    const clave = mods.map((m) => `${m.sigla}${m.extra}`).join(' ');
    if (clave === entrada.clavesMods) return;
    entrada.clavesMods = clave;
    // Cuánto se ve de cada una bajo la siguiente: 9 unidades, menos si son muchas (la pila mide
    // como mucho 52 + la extensión de la velocidad).
    entrada.mods.style.setProperty('--paso', mods.length > 1 ? Math.min(9, (52 - 24.3) / (mods.length - 1)) : 9);
    entrada.mods.replaceChildren(...mods.map((m) => {
      const pastilla = document.createElement('span');
      pastilla.className = `mod ${m.tipo}${m.extra ? ' con-extra' : ''}`;
      const sigla = document.createElement('span');
      sigla.className = 'sigla';
      sigla.textContent = m.sigla;
      pastilla.append(sigla);
      if (m.extra) {
        const extra = document.createElement('span');
        extra.className = 'extra';
        extra.textContent = m.extra;
        pastilla.prepend(extra);
      }
      return pastilla;
    }));
  }

  crear(id, y) {
    const elemento = document.createElement('div');
    elemento.className = 'entrada nueva';
    elemento.style.transform = `translateY(${y * this.u}px)`; // nace en su lugar, sin deslizarse
    elemento.innerHTML = `
      <div class="panel">
        <div class="izquierda"><span class="lugar t14"></span></div>
        <div class="avatar"><div class="marco"><img alt=""></div></div>
        <div class="derecha"><div class="textos">
          <div class="fila arriba"><span class="nombre t14"></span><span class="precision t12"></span></div>
          <div class="fila abajo"><span class="puntaje t16"></span><span class="mods"></span><span class="combo t12"></span></div>
        </div></div>
      </div>`;
    this.ajustarAncho(elemento);
    this.lista.append(elemento);
    requestAnimationFrame(() => requestAnimationFrame(() => elemento.classList.remove('nueva')));

    const imagen = elemento.querySelector('img');
    imagen.onerror = () => (imagen.style.visibility = 'hidden');

    const entrada = {
      elemento,
      imagen,
      panel: elemento.querySelector('.panel'),
      posicion: elemento.querySelector('.lugar'),
      nombre: elemento.querySelector('.nombre'),
      puntaje: elemento.querySelector('.puntaje'),
      precision: elemento.querySelector('.precision'),
      combo: elemento.querySelector('.combo'),
      mods: elemento.querySelector('.mods'),
      clavesMods: '',
      color: null,
      idAvatar: undefined,
      mascara: '',
      y,
    };
    this.entradas.set(id, entrada);
    return entrada;
  }

  // Ancho de la entrada y de su parte derecha (lazer: ancho − 77 − 19). Como en lazer,
  // si la parte derecha es angosta se esconden la precisión y el combo (< 150), y luego
  // el nombre y el puntaje (< 50).
  ajustarAncho(elemento) {
    const derecha = Math.max(0, this.anchoEntrada - 96);
    elemento.style.width = `${this.anchoEntrada * this.u}px`;
    elemento.style.setProperty('--ancho-derecha', derecha);
    elemento.classList.toggle('sin-precision', derecha < 150);
    elemento.classList.toggle('sin-textos', derecha < 50);
  }
}

// La posición vertical de un elemento en este instante (también a mitad de una animación).
function yActual(elemento) {
  const transformacion = getComputedStyle(elemento).transform;
  if (!transformacion || transformacion === 'none') return 0;
  return new DOMMatrixReadOnly(transformacion).m42;
}

// Máscara que va de la opacidad `a` (arriba de la entrada) a `b` (abajo), en línea recta.
// 1 = se ve entera, 0 = invisible. Los valores pueden salirse de 0–1 (como en lazer): se
// ponen los puntos donde la recta cruza 1 y 0, aunque caigan fuera de la entrada.
function degradado(a, b) {
  if (a >= 0.999 && b >= 0.999) return ''; // se ve entera: sin máscara
  if (Math.abs(b - a) < 1e-6) return `linear-gradient(rgba(0,0,0,${Math.max(0, a).toFixed(3)}), rgba(0,0,0,${Math.max(0, a).toFixed(3)}))`;
  const donde = (valor) => (((valor - a) / (b - a)) * 100).toFixed(2) + '%'; // dónde vale `valor`
  return a > b
    ? `linear-gradient(rgba(0,0,0,1) ${donde(1)}, rgba(0,0,0,0) ${donde(0)})`
    : `linear-gradient(rgba(0,0,0,0) ${donde(0)}, rgba(0,0,0,1) ${donde(1)})`;
}

// La máscara va en el panel, no en la entrada: el panel inclinado sobresale de la caja recta
// de la entrada, y una máscara en la entrada le cortaría la esquina de abajo a la izquierda.
function ponerMascara(entrada, mascara) {
  if (entrada.mascara === mascara) return;
  entrada.mascara = mascara;
  entrada.panel.style.webkitMaskImage = mascara;
  entrada.panel.style.maskImage = mascara;
}

// Cambiar un texto solo si es distinto (tocar la página en cada mensaje es caro).
function poner(elemento, texto) {
  if (elemento.textContent !== texto) elemento.textContent = texto;
}

// '#ebc247' + 0.5 → 'rgba(235, 194, 71, 0.5)'
function rgba(hex, alfa) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
}
