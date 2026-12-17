// Dibuja la "lluvia" de teclas: cada pulsación es una barra que nace en el
// cuadro de su tecla y se aleja; el largo de la barra es el tiempo que la
// tecla estuvo presionada.
class Lluvia {
  constructor(contenedor, config) {
    this.canvas = contenedor.querySelector('canvas');
    this.o = config.lluvia;
    this.colores = config.colores;
    this.nombres = config.teclas;
    this.n = config.teclas.length;
    this.fuente = getComputedStyle(document.getElementById('escenario')).fontFamily;

    this.barras = Array.from({ length: this.n }, () => []); // por tecla: { inicio, fin }
    this.presionada = new Array(this.n).fill(false);

    this.ancho = this.n * this.o.anchoTecla + (this.n - 1) * this.o.separacion;
    this.alto = this.o.alto + this.o.separacion + this.o.anchoTecla;
    this.ctx = null;
  }

  ajustarTamano(factor) {
    this.ctx = prepararCanvas(this.canvas, this.ancho, this.alto, factor);
  }

  presionar(columna, t) {
    this.barras[columna].push({ inicio: t, fin: null });
    this.presionada[columna] = true;
  }

  soltar(columna, t) {
    const lista = this.barras[columna];
    const ultima = lista[lista.length - 1];
    if (ultima && ultima.fin === null) ultima.fin = t;
    this.presionada[columna] = false;
  }

  // Convierte "distancia desde la tecla" en la altura dentro del canvas.
  yDesdeDistancia(distancia) {
    if (this.o.direccion === 'abajo') return this.o.anchoTecla + this.o.separacion + distancia;
    return this.o.alto - distancia;
  }

  dibujar(ahora) {
    const ctx = this.ctx;
    const o = this.o;
    const pxPorMs = o.velocidad / 1000;
    const largoMinimo = 6; // los toques muy cortos igual se ven
    const margen = 4;

    ctx.clearRect(0, 0, this.ancho, this.alto);

    // 1) Las barras.
    for (let c = 0; c < this.n; c++) {
      const x = c * (o.anchoTecla + o.separacion);
      const lista = this.barras[c];
      ctx.fillStyle = this.colores.lluvia[c] || this.colores.lluvia[0];

      for (const barra of lista) {
        const fin = barra.fin === null ? ahora : barra.fin;
        const cerca = (ahora - fin) * pxPorMs;        // extremo más nuevo
        let lejos = (ahora - barra.inicio) * pxPorMs; // extremo más viejo
        if (cerca > o.alto) {
          barra.salio = true;
          continue;
        }
        if (lejos - cerca < largoMinimo) lejos = cerca + largoMinimo;
        lejos = Math.min(lejos, o.alto);

        const y1 = this.yDesdeDistancia(cerca);
        const y2 = this.yDesdeDistancia(lejos);
        ctx.fillRect(x + margen, Math.min(y1, y2), o.anchoTecla - 2 * margen, Math.abs(y2 - y1));
      }

      // Las más viejas están al principio: tirar las que ya salieron.
      while (lista.length > 0 && lista[0].salio) lista.shift();
    }

    // 2) Desvanecer las barras al final del recorrido.
    const yCerca = this.yDesdeDistancia(0);
    const yLejos = this.yDesdeDistancia(o.alto);
    const degradado = ctx.createLinearGradient(0, yCerca, 0, yLejos);
    degradado.addColorStop(0, 'rgba(0, 0, 0, 0)');
    degradado.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    degradado.addColorStop(1, 'rgba(0, 0, 0, 1)');
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out'; // "borra" según el degradado
    ctx.fillStyle = degradado;
    ctx.fillRect(0, Math.min(yCerca, yLejos), this.ancho, o.alto);
    ctx.restore();

    // 3) Los cuadros de las teclas.
    const yTecla = o.direccion === 'abajo' ? 0 : o.alto + o.separacion;
    const lado = o.anchoTecla;
    for (let c = 0; c < this.n; c++) {
      const x = c * (o.anchoTecla + o.separacion);

      ctx.beginPath();
      ctx.roundRect(x + 1.5, yTecla + 1.5, lado - 3, lado - 3, 4);
      ctx.fillStyle = this.presionada[c] ? this.colores.teclaPresionada : this.colores.fondo;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = this.colores.borde;
      ctx.stroke();

      ctx.fillStyle = this.colores.texto;
      ctx.font = `700 ${Math.round(lado * 0.42)}px ${this.fuente}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.nombres[c], x + lado / 2, yTecla + lado / 2 + 1);
    }
  }
}
