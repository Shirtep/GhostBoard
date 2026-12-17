// Calcula los números del panel de KPS: teclas por segundo actuales (CUR),
// máximo (MAX), promedio (AVG), total (TOT), conteo por tecla y la
// historia que dibuja la gráfica.
class Estadisticas {
  constructor(cantidadTeclas, segundosGrafica) {
    this.cantidadTeclas = cantidadTeclas;
    this.segundosGrafica = segundosGrafica;
    this.msEntreMuestras = 100; // cada cuánto se agrega un punto a la gráfica
    this.reiniciar();
  }

  reiniciar() {
    this.conteo = new Array(this.cantidadTeclas).fill(0);
    this.total = 0;
    this.actual = 0;
    this.maximo = 0;
    this.promedio = 0;
    this.presionesRecientes = []; // momentos de las pulsaciones del último segundo
    this.muestras = [];           // puntos de la gráfica: { tiempo, valor }
    this.sumaActiva = 0;
    this.muestrasActivas = 0;
    this.proximaMuestra = undefined; // cuándo toca el siguiente punto de la gráfica
    this.congelada = false;
    this.congeladaEn = 0;
  }

  // Se presionó una tecla.
  presion(columna, tiempo) {
    // La primera pulsación después de terminar una partida empieza una nueva.
    if (this.congelada) this.reiniciar();
    this.conteo[columna] += 1;
    this.total += 1;
    this.presionesRecientes.push(tiempo);
  }

  // Si nos conectamos a mitad de partida, partimos de lo que ya lleva el juego.
  fijarConteos(conteos) {
    for (let i = 0; i < this.cantidadTeclas; i++) this.conteo[i] = conteos[i] || 0;
    this.total = this.conteo.reduce((suma, valor) => suma + valor, 0);
  }

  // Terminó la partida: los números se quedan quietos (para la pantalla de
  // resultados) hasta que vuelvas a presionar una tecla.
  finDePartida(tiempo) {
    this.congelada = true;
    this.congeladaEn = tiempo;
    this.actual = 0;
  }

  // Se llama en cada cuadro de animación.
  actualizar(ahora) {
    if (this.congelada) return;

    // Puntos de la gráfica, uno cada 100 ms. Se calculan por tiempo y no por
    // cuadro: si la pantalla se traba un momento, no se pierde ningún punto.
    const ventana = this.segundosGrafica * 1000;
    if (this.proximaMuestra === undefined || ahora - this.proximaMuestra > ventana) {
      this.proximaMuestra = Math.max(this.proximaMuestra ?? ahora, ahora - ventana);
    }
    while (this.proximaMuestra <= ahora) {
      this.agregarMuestra(this.proximaMuestra, this.contarSegundoAnterior(this.proximaMuestra));
      this.proximaMuestra += this.msEntreMuestras;
    }

    // Olvidar las pulsaciones de hace más de 1 segundo (ya no cuentan para nada).
    while (this.presionesRecientes.length > 0 && this.presionesRecientes[0] <= ahora - 1000) {
      this.presionesRecientes.shift();
    }
    this.actual = this.presionesRecientes.length;
    if (this.actual > this.maximo) this.maximo = this.actual;
  }

  // Cuántas teclas se presionaron en el segundo anterior al momento t.
  contarSegundoAnterior(t) {
    let cantidad = 0;
    for (const momento of this.presionesRecientes) {
      if (momento > t - 1000 && momento <= t) cantidad += 1;
    }
    return cantidad;
  }

  agregarMuestra(tiempo, valor) {
    this.muestras.push({ tiempo, valor });
    if (valor > this.maximo) this.maximo = valor;

    // El promedio solo cuenta los momentos en que estabas tocando,
    // así los descansos del mapa no lo bajan.
    if (valor > 0) {
      this.sumaActiva += valor;
      this.muestrasActivas += 1;
      this.promedio = this.sumaActiva / this.muestrasActivas;
    }

    // Tirar los puntos que ya salieron de la gráfica.
    const limite = tiempo - this.segundosGrafica * 1000;
    while (this.muestras.length > 2 && this.muestras[1].tiempo < limite) this.muestras.shift();
  }

  // Hasta qué momento llega la gráfica: "ahora", o el final de la partida si está congelada.
  bordeDerechoGrafica(ahora) {
    return this.congelada ? this.congeladaEn : ahora;
  }
}
