// tosu no avisa "se presionó la tecla"; cada ~10 ms manda una "foto" con,
// por cada tecla, si está presionada y cuántas veces se presionó en total.
// Este traductor compara cada foto con la anterior y la convierte en
// eventos: presionar, soltar, fin de partida.
//
// El destino tiene que tener: presionar(columna, t), soltar(columna, t),
// conteosIniciales(conteos) y finDePartida(t).

// Nombres que usa tosu para las 4 teclas, en orden de columna.
const NOMBRES_TOSU = ['k1', 'k2', 'm1', 'm2'];

class TraductorDeFotos {
  constructor(cantidadTeclas, destino) {
    this.cantidad = cantidadTeclas;
    this.destino = destino;
    this.anterior = null;                              // la foto anterior
    this.abierta = new Array(cantidadTeclas).fill(false); // ¿hay una pulsación sin soltar?
  }

  // "foto" puede venir de tosu ({ k1: {...}, k2: {...}, ... }) o de la demo (una lista).
  procesar(foto, t) {
    const actual = this.normalizar(foto);

    if (this.anterior === null) {
      // Primera foto: no sabemos qué pasó antes, solo tomamos los conteos como punto de partida.
      this.anterior = actual;
      if (actual.some((tecla) => tecla.count > 0)) {
        this.destino.conteosIniciales(actual.map((tecla) => tecla.count));
      }
      return;
    }

    // Si algún conteo bajó, el juego empezó de cero: terminó la partida (o reintentaste).
    if (actual.some((tecla, i) => tecla.count < this.anterior[i].count)) {
      this.soltarTodas(t);
      this.destino.finDePartida(t);
      this.anterior = actual;
      return;
    }

    for (let i = 0; i < this.cantidad; i++) {
      const nuevas = actual[i].count - this.anterior[i].count;
      const sigueApretada = actual[i].isPressed;

      if (nuevas > 0) {
        // Si había una pulsación abierta, ya terminó (empezó otra).
        if (this.abierta[i]) this.soltar(i, t);

        // Pulsaciones muy rápidas que empezaron y terminaron entre dos fotos.
        const toquesCortos = sigueApretada ? nuevas - 1 : nuevas;
        for (let k = 0; k < toquesCortos; k++) {
          this.presionar(i, t);
          this.soltar(i, t);
        }

        if (sigueApretada) this.presionar(i, t);
      } else if (this.abierta[i] && !sigueApretada) {
        this.soltar(i, t);
      }
    }

    this.anterior = actual;
  }

  normalizar(foto) {
    const lista = Array.isArray(foto) ? foto : NOMBRES_TOSU.map((nombre) => foto[nombre]);
    const resultado = [];
    for (let i = 0; i < this.cantidad; i++) {
      const tecla = lista[i] || {};
      resultado.push({ isPressed: Boolean(tecla.isPressed), count: Number(tecla.count) || 0 });
    }
    return resultado;
  }

  presionar(i, t) {
    this.abierta[i] = true;
    this.destino.presionar(i, t);
  }

  soltar(i, t) {
    this.abierta[i] = false;
    this.destino.soltar(i, t);
  }

  soltarTodas(t) {
    for (let i = 0; i < this.cantidad; i++) if (this.abierta[i]) this.soltar(i, t);
  }
}
