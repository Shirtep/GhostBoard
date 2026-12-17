// El marcador con el estilo de osu! STABLE (el que se ve a la izquierda durante la partida). Se usa
// cuando juegas stable (ver principal.js: elegirEstilo). Mismas funciones que Marcador (marcador.js):
// visible, mostrar, colocar, contraer y ponerIdioma.
//
// Medidas y comportamiento tomados de danser-go (app/states/components/overlays/play/scoreboard.go y
// scoreboardentry.go), que replica el de stable; aquí se reescriben en HTML/CSS, sin copiar su
// código. Todo en "unidades de stable": una pantalla de 768 de alto (u = píxeles por unidad).
//   - Cada entrada: la parte derecha (229 px de la imagen) de menu-button-background del skin, al
//     62.5 % → 143 × 64; azul (31, 115, 153) para los demás y gris claro para ti, al 60 %.
//   - Puntaje con los números scoreentry del skin (14 de alto), abajo a la izquierda; combo en cian
//     abajo a la derecha; tu puesto, grande y casi transparente, arriba a la derecha; el nombre
//     arriba a la izquierda, blanco con sombra.
//   - Una cada 57.6. Se ven la #1 y hasta 5 más alrededor de ti. Al cambiar de puesto se mueven en
//     600 ms. Las de más abajo, un poco más transparentes.
// Las imágenes del skin las sirve tosu (/files/skin/<archivo>, solo con stable). Si el skin no las
// trae, stable usa las suyas (que no tenemos): aquí, un dibujo parecido con CSS y texto.
class MarcadorStable {
  static ESPACIO = 57.6; // entre entradas
  static VISIBLES = 6; // la #1 + 5 alrededor de ti
  static ANCHO = 143.1; // (699 − 470) × 0.625: lo que se ve del fondo
  static ALTO = 64.4; // 103 × 0.625
  static DERECHA = 132; // borde derecho del combo y del puesto
  static MOVER_MS = 600;

  constructor(contenedor, config) {
    this.contenedor = contenedor;
    this.config = config;
    this.entradas = new Map(); // id → { elemento, partes… }
    this.u = 1;
    this.centro = 384; // alto de la mitad del bloque (en unidades), lo fija colocar()
    this.arriba = null;
    this.ultimaLista = null;
    this.visibleAntes = false;
    this.avisa = true; // si avisa a la ventana del programa ("mostrar"/"ocultar")
    this.skin = { fondo: null, numeros: null }; // imágenes del skin (null = dibujo propio)
    this.contenedor.classList.add('oculto');
    this.formato = (n) => Math.round(n).toLocaleString('en-US'); // stable: "998,154" siempre
  }

  // Lugar y tamaño: { x, y, u, centro | arriba } (ver calcularPosicionStable en posicion.js).
  // También se llama al cambiar los ajustes (por ejemplo, las fotos).
  colocar(p) {
    this.u = p.u;
    this.centro = p.centro ?? 384; // el bloque, centrado en este alto…
    this.arriba = p.arriba ?? null; // …o la primera entrada en este alto
    this.contenedor.style.left = `${p.x}px`;
    this.contenedor.style.top = `${p.y}px`;
    this.contenedor.style.setProperty('--u', `${this.u}px`);
    this.contenedor.classList.toggle('con-fotos', Boolean(this.config.fotosEnStable));
    if (this.ultimaLista) this.mostrar(this.ultimaLista);
  }

  ponerIdioma() {} // stable escribe los números siempre igual
  contraer() {} // stable no se contrae

  // Las imágenes del skin activo (tosu las sirve en /files/skin/). Se prueban al cambiar de skin.
  // base null: sin skin de stable (este aspecto con lazer): el fondo y los números propios.
  async cargarSkin(base, nombreSkin) {
    if (this.skinCargado === nombreSkin) return;
    this.skinCargado = nombreSkin;
    const v = encodeURIComponent(nombreSkin || '');
    const existe = (archivo) => new Promise((resolver) => {
      if (!base) return resolver(null);
      const img = new Image();
      img.onload = () => resolver(`${base}${archivo}?skin=${v}`);
      img.onerror = () => resolver(null);
      img.src = `${base}${archivo}?skin=${v}`;
    });
    const fondo = (await existe('menu-button-background@2x.png')) || (await existe('menu-button-background.png'));
    const dosX = await existe('scoreentry-0@2x.png');
    const unoX = dosX ? null : await existe('scoreentry-0.png');
    // Los números: los del skin; si no los trae, los de reserva (numeros/, propios, dibujados con
    // DejaVu Sans por herramientas/numeros-marcador.mjs), como hace stable con los suyos.
    const sufijo = dosX ? '@2x.png' : '.png';
    const desde = dosX || unoX ? (nombre) => `${base}scoreentry-${nombre}${sufijo}?skin=${v}`
      : (nombre) => `numeros/scoreentry-${nombre}@2x.png`;
    const numeros = {};
    for (const c of '0123456789') numeros[c] = desde(c);
    numeros[','] = desde('comma');
    numeros.x = desde('x');
    // El alto de cada imagen (no miden todas lo mismo: la coma baja más), en unidades: las @2x, a
    // la mitad. Como en stable, van alineadas arriba, cada una con su alto.
    const mitad = Boolean(dosX) || !unoX;
    const alturas = {};
    await Promise.all(Object.entries(numeros).map(([c, url]) => new Promise((resolver) => {
      const img = new Image();
      img.onload = () => {
        alturas[c] = img.naturalHeight / (mitad ? 2 : 1);
        resolver();
      };
      img.onerror = resolver;
      img.src = url;
    })));
    this.skin = { fondo, numeros, alturas };
    this.contenedor.classList.toggle('con-fondo-del-skin', Boolean(fondo));
    this.contenedor.style.setProperty('--fondo-skin', fondo ? `url("${fondo}")` : 'none');
    for (const e of this.entradas.values()) this.rellenar(e, e.datos, true);
  }

  // Aparecer y desaparecer con un fundido, como el de lazer (ver Marcador.visible).
  visible(mostrar) {
    if (mostrar === this.visibleAntes) return;
    this.visibleAntes = mostrar;
    clearTimeout(this.temporizadorOcultar);
    const avisar = (m) => this.avisa && avisarAlPrograma(m);
    if (mostrar) {
      avisar('mostrar');
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (this.visibleAntes) this.contenedor.classList.remove('oculto');
      }));
    } else {
      this.contenedor.classList.add('oculto');
      this.temporizadorOcultar = setTimeout(() => avisar('ocultar'), 350);
    }
  }

  // lista: [{ id, tipo: 'tu' | 'fantasma', nombre, puntaje, combo, … }] (como Marcador.mostrar)
  mostrar(lista) {
    this.ultimaLista = lista;
    const ordenada = [...lista].sort((a, b) => b.puntaje - a.puntaje || (a.tipo === 'tu') - (b.tipo === 'tu'));
    const n = ordenada.length;
    const tuyo = Math.max(0, ordenada.findIndex((e) => e.tipo === 'tu'));
    // Cuáles se ven (como stable): la #1 y las 5 anteriores a ti (o las primeras 6).
    const desde = tuyo > MarcadorStable.VISIBLES - 1 ? tuyo - (MarcadorStable.VISIBLES - 1) : 0;
    const visibles = ordenada.map((e, i) => i === 0 || (i > desde && i <= desde + MarcadorStable.VISIBLES - 1));
    const cuantas = visibles.filter(Boolean).length;
    const arriba = this.arriba ?? this.centro - ((cuantas - 1) * MarcadorStable.ESPACIO) / 2;

    const presentes = new Set();
    let lugar = 0;
    // Con fondo sólido (ventana para stream con chroma key), las visibles opacas: semitransparentes,
    // el verde se mezclaba con ellas.
    const solido = document.body.classList.contains('fondo-solido');
    ordenada.forEach((datos, i) => {
      presentes.add(datos.id);
      let e = this.entradas.get(datos.id);
      const nueva = !e;
      if (nueva) {
        e = this.crear();
        this.entradas.set(datos.id, e);
        this.contenedor.append(e.elemento);
      }
      this.rellenar(e, { ...datos, puesto: i + 1 });
      // Las que no se ven van al lugar siguiente (como stable y danser): justo debajo del bloque, o
      // detrás de la #2 si quedan entre la #1 y las tuyas; ahí se desvanecen, por debajo de las demás.
      const y = arriba + lugar * MarcadorStable.ESPACIO;
      if (visibles[i]) lugar++;
      // Las de más abajo, un poco más transparentes (tú siempre igual).
      const opacidad = !visibles[i] ? 0 : solido ? 1 : datos.tipo === 'tu' ? 0.8 : 0.8 - (0.3 * i) / Math.max(1, n);
      if (nueva) e.elemento.classList.add('sin-animar'); // la primera vez, directo a su lugar
      e.elemento.style.transform = `translateY(calc(${y} * var(--u)))`;
      e.elemento.style.opacity = opacidad;
      e.elemento.style.zIndex = !visibles[i] ? 0 : datos.tipo === 'tu' ? 2 : 1;
      if (nueva) requestAnimationFrame(() => e.elemento.classList.remove('sin-animar'));
    });
    for (const [id, e] of this.entradas) {
      if (presentes.has(id)) continue;
      e.elemento.remove();
      this.entradas.delete(id);
    }
  }

  crear() {
    const elemento = document.createElement('div');
    elemento.className = 'entrada-stable';
    elemento.innerHTML =
      '<div class="fondo-stable"></div><img class="foto-stable" alt=""><div class="puesto-stable"></div>' +
      '<div class="nombre-stable"></div><div class="puntaje-stable"></div><div class="combo-stable"></div>';
    const [fondo, foto, puesto, nombre, puntaje, combo] = elemento.children;
    // Si la foto no carga (sin conexión, usuario borrado), el cuadro queda vacío, como en stable.
    foto.onerror = () => (foto.style.visibility = 'hidden');
    return { elemento, fondo, foto, puesto, nombre, puntaje, combo, datos: null, texto: {} };
  }

  rellenar(e, datos, forzar = false) {
    e.datos = datos;
    e.elemento.classList.toggle('tu', datos.tipo === 'tu');
    // La foto (opcional, ajuste fotosEnStable): la de osu! de su número de usuario. Sin número
    // (0 o 1 = desconocido), sin foto.
    const idFoto = this.config.fotosEnStable && datos.avatar > 1 ? datos.avatar : 0;
    if (e.idFoto !== idFoto) {
      e.idFoto = idFoto;
      e.foto.style.visibility = idFoto ? 'visible' : 'hidden';
      if (idFoto) e.foto.src = `https://a.ppy.sh/${idFoto}`;
    }
    this.poner(e, 'nombre', datos.nombre || '', forzar, (el, t) => (el.textContent = t));
    this.poner(e, 'puntaje', this.formato(datos.puntaje), forzar, (el, t) => this.numeros(el, t));
    this.poner(e, 'combo', `${this.formato(datos.combo || 0)}x`, forzar, (el, t) => this.numeros(el, t));
    // El puesto: con letra (no con los números scoreentry, como dibuja danser): así lo escribe stable
    // (visto en las capturas del 2026-12-01). Tamaño y lugar en estilo.css.
    this.poner(e, 'puesto', datos.puesto <= 50 ? String(datos.puesto) : '', forzar, (el, t) => (el.textContent = t));
  }

  // Solo tocar el DOM si el texto cambió.
  poner(e, parte, texto, forzar, escribir) {
    if (!forzar && e.texto[parte] === texto) return;
    e.texto[parte] = texto;
    escribir(e[parte], texto);
  }

  // Los números: con las imágenes scoreentry (del skin o las de reserva), cada una con su alto y un
  // poco encimadas (2.5, como stable). Con texto mientras no se cargaron las imágenes.
  numeros(el, texto, escala = 1) {
    const { numeros: n, alturas } = this.skin;
    if (!n) {
      el.textContent = texto;
      el.classList.remove('con-imagenes');
      return;
    }
    el.classList.add('con-imagenes');
    el.replaceChildren(...[...texto].map((c, i) => {
      const img = document.createElement('img');
      img.src = n[c] || '';
      img.alt = c;
      img.style.height = `calc(${(alturas?.[c] ?? 14) * escala} * var(--u))`;
      if (i > 0) img.style.marginLeft = `calc(${-2.5 * escala} * var(--u))`;
      return img;
    }));
  }
}
