// Pequeñas funciones que usan varios archivos.

// Prepara un <canvas> para dibujar nítido: el lienzo interno tiene más
// píxeles que su tamaño en pantalla cuando la pantalla o la escala lo piden.
function prepararCanvas(canvas, anchoLogico, altoLogico, factor) {
  canvas.width = Math.round(anchoLogico * factor);
  canvas.height = Math.round(altoLogico * factor);
  canvas.style.width = anchoLogico + 'px';
  canvas.style.height = altoLogico + 'px';
  const ctx = canvas.getContext('2d');
  // A partir de aquí dibujamos en "píxeles lógicos" y el canvas se encarga del resto.
  ctx.setTransform(factor, 0, 0, factor, 0, 0);
  return ctx;
}

// Número al azar entre dos valores: azarEntre([10, 20]) → algo entre 10 y 20.
function azarEntre([minimo, maximo]) {
  return minimo + Math.random() * (maximo - minimo);
}
