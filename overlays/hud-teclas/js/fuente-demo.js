// Modo demo: inventa pulsaciones parecidas a una partida de mania y las
// manda con el mismo formato que tosu (una "foto" cada 10 ms). Sirve para
// ver y ajustar el diseño sin tener que jugar.
function iniciarDemo(cantidadTeclas, alRecibirFoto) {
  const teclas = Array.from({ length: cantidadTeclas }, () => ({
    isPressed: false,
    count: 0,
    soltarEn: 0,
  }));

  // Secciones que se repiten en bucle. nps = notas por segundo.
  const secciones = [
    { tipo: 'stream', duracion: 8000, nps: 13, mantener: [35, 65] },
    { tipo: 'jumptrill', duracion: 6000, nps: 8, mantener: [40, 80] },
    { tipo: 'descanso', duracion: 2500, nps: 0 },
    { tipo: 'jacks', duracion: 5000, nps: 9, mantener: [30, 60] },
    { tipo: 'notas largas', duracion: 5000, nps: 3, mantener: [300, 900] },
    { tipo: 'fin de partida', duracion: 3000, nps: 0 },
  ];

  let indice = 0;
  let inicioSeccion = performance.now();
  let proximaNota = inicioSeccion;
  let columnaAnterior = 0;
  let paso = 0;

  function elegirColumnas(tipo) {
    paso += 1;
    if (tipo === 'jumptrill') {
      // Dos teclas a la vez, alternando mitad izquierda y mitad derecha.
      const mitad = Math.floor(cantidadTeclas / 2);
      const izquierda = [...Array(mitad).keys()];
      const derecha = [...Array(cantidadTeclas - mitad).keys()].map((i) => i + mitad);
      return paso % 2 === 0 ? izquierda : derecha;
    }
    if (tipo === 'jacks') {
      // La misma tecla 3 veces seguidas, luego otra.
      if (paso % 3 === 0) columnaAnterior = Math.floor(Math.random() * cantidadTeclas);
      return [columnaAnterior];
    }
    // stream y notas largas: cualquier tecla distinta de la anterior.
    let columna;
    do {
      columna = Math.floor(Math.random() * cantidadTeclas);
    } while (columna === columnaAnterior && cantidadTeclas > 1);
    columnaAnterior = columna;
    return [columna];
  }

  setInterval(() => {
    const ahora = performance.now();
    let seccion = secciones[indice];

    if (ahora - inicioSeccion > seccion.duracion) {
      indice = (indice + 1) % secciones.length;
      seccion = secciones[indice];
      inicioSeccion = ahora;
      proximaNota = ahora;
      if (seccion.tipo === 'fin de partida') {
        // Igual que tosu al salir de la partida: todo vuelve a cero.
        for (const tecla of teclas) {
          tecla.isPressed = false;
          tecla.count = 0;
        }
      }
    }

    for (const tecla of teclas) {
      if (tecla.isPressed && ahora >= tecla.soltarEn) tecla.isPressed = false;
    }

    if (seccion.nps > 0) {
      while (ahora >= proximaNota) {
        for (const columna of elegirColumnas(seccion.tipo)) {
          const tecla = teclas[columna];
          if (tecla.isPressed) continue;
          tecla.isPressed = true;
          tecla.count += 1;
          tecla.soltarEn = ahora + azarEntre(seccion.mantener);
        }
        proximaNota += (1000 / seccion.nps) * azarEntre([0.8, 1.2]);
      }
    }

    alRecibirFoto(teclas.map((tecla) => ({ isPressed: tecla.isPressed, count: tecla.count })));
  }, 10);
}
