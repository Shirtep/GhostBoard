// Se conecta a tosu y le pide solo el estado de las teclas.
// Si tosu no está abierto (o se cierra), vuelve a intentar solo.
function conectarTosu(direccion, alRecibirFoto, alCambiarEstado) {
  let espera = 1000;

  function abrir() {
    alCambiarEstado('conectando a tosu…');
    const socket = new WebSocket(direccion);

    socket.onopen = () => {
      espera = 1000;
      // tosu manda también todos los errores de golpe (una lista que crece toda
      // la partida). Le pedimos solo las teclas para que sea liviano.
      socket.send('applyFilters:["keys"]');
      alCambiarEstado('conectado a tosu');
    };

    socket.onmessage = (mensaje) => {
      let datos;
      try {
        datos = JSON.parse(mensaje.data);
      } catch {
        return;
      }
      if (datos && datos.keys) alRecibirFoto(datos.keys);
    };

    socket.onclose = () => {
      alCambiarEstado('sin conexión con tosu, reintentando…');
      setTimeout(abrir, espera);
      espera = Math.min(espera * 2, 10000);
    };
  }

  abrir();
}
