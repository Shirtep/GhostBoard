// Panel de KPS: una fila de cajas (conteo por tecla, MAX, AVG, CUR, TOT)
// y debajo una gráfica de cómo fue cambiando el KPS.
class PanelKps {
  constructor(contenedor, config) {
    this.o = config.kps;
    this.colores = config.colores;
    this.n = config.teclas.length;

    const fila = contenedor.querySelector('.fila');
    this.canvas = contenedor.querySelector('.caja-grafica canvas');

    // Tamaño de cada caja según el ancho total (los textos crecen con la caja).
    const espacio = 6;
    const cajas = this.n + 4;
    const tamCaja = (this.o.ancho - espacio * (cajas - 1)) / (cajas + 0.35);
    contenedor.style.width = this.o.ancho + 'px';
    contenedor.style.setProperty('--caja', tamCaja + 'px');

    this.cajasTecla = config.teclas.map((nombre) => this.crearCaja(fila, nombre, 'tecla'));
    const e = this.o.etiquetas;
    this.maximo = this.crearCaja(fila, e.maximo, 'separada');
    this.promedio = this.crearCaja(fila, e.promedio, '', 'chico');
    this.actual = this.crearCaja(fila, e.actual);
    this.total = this.crearCaja(fila, e.total, '', 'chico');

    this.anchoGrafica = this.o.ancho - 6; // menos el borde de 3 px a cada lado
    this.ctx = null;
  }

  crearCaja(fila, etiqueta, claseCaja = '', claseValor = '') {
    const caja = document.createElement('div');
    caja.className = `caja ${claseCaja}`;
    const textoEtiqueta = document.createElement('span');
    textoEtiqueta.className = 'etiqueta';
    textoEtiqueta.textContent = etiqueta;
    const valor = document.createElement('span');
    valor.className = `valor ${claseValor}`;
    valor.textContent = '0';
    caja.append(textoEtiqueta, valor);
    fila.append(caja);
    return { caja, valor };
  }

  ajustarTamano(factor) {
    this.ctx = prepararCanvas(this.canvas, this.anchoGrafica, this.o.altoGrafica, factor);
  }

  marcarTecla(columna, presionada) {
    const caja = this.cajasTecla[columna];
    if (caja) caja.caja.classList.toggle('presionada', presionada);
  }

  // Solo toca el texto si cambió (cambiar texto en cada cuadro es caro).
  poner(objeto, texto) {
    texto = String(texto);
    if (objeto.valor.textContent !== texto) objeto.valor.textContent = texto;
  }

  dibujar(ahora, est) {
    for (let i = 0; i < this.n; i++) this.poner(this.cajasTecla[i], est.conteo[i]);
    this.poner(this.maximo, est.maximo);
    this.poner(this.promedio, est.promedio.toFixed(2));
    this.poner(this.actual, est.actual);
    this.poner(this.total, est.total);
    this.dibujarGrafica(ahora, est);
  }

  dibujarGrafica(ahora, est) {
    const ctx = this.ctx;
    const ancho = this.anchoGrafica;
    const alto = this.o.altoGrafica;
    ctx.clearRect(0, 0, ancho, alto);

    const muestras = est.muestras;
    if (muestras.length < 2) return;

    const derecha = est.bordeDerechoGrafica(ahora);
    const ventana = this.o.segundosGrafica * 1000;

    // La altura de la gráfica se adapta al KPS más alto que se ve (mínimo 10).
    let mayor = 0;
    for (const m of muestras) mayor = Math.max(mayor, m.valor);
    const techo = Math.max(10, Math.ceil((mayor * 1.15) / 5) * 5);

    const margen = 6;
    const xDe = (tiempo) => ancho - ((derecha - tiempo) / ventana) * ancho;
    const yDe = (valor) => alto - margen - (valor / techo) * (alto - 2 * margen);

    const puntos = muestras.map((m) => [xDe(m.tiempo), yDe(m.valor)]);
    const ultimo = puntos[puntos.length - 1];
    puntos.push([xDe(derecha), ultimo[1]]); // estirar hasta el borde derecho

    // Relleno suave debajo de la línea.
    ctx.beginPath();
    ctx.moveTo(puntos[0][0], alto);
    for (const [x, y] of puntos) ctx.lineTo(x, y);
    ctx.lineTo(puntos[puntos.length - 1][0], alto);
    ctx.closePath();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = this.colores.grafica;
    ctx.fill();
    ctx.globalAlpha = 1;

    // La línea.
    ctx.beginPath();
    puntos.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.colores.grafica;
    ctx.stroke();

    // Línea punteada a la altura del promedio.
    if (est.promedio > 0) {
      const y = yDe(est.promedio);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(ancho, y);
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = this.colores.texto;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }
}
