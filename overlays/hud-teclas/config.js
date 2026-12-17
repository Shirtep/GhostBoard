// =====================================================================
//  CONFIGURACIÓN DEL HUD DE TECLAS
//
//  Este es el único archivo que necesitas tocar. Cambia un valor,
//  guarda, y recarga la fuente de navegador en OBS (o la página).
//
//  Las posiciones (x, y) son en píxeles sobre una pantalla de
//  1920 × 1080, contando desde la esquina superior izquierda.
// =====================================================================

window.CONFIG_HUD = {
  // De dónde salen las teclas:
  //   'tosu' → del juego, a través de tosu.
  //            En lazer da hasta 4 teclas (perfecto para 4K).
  //            En stable, tosu NO da teclas en mania (limitación de tosu).
  //   'demo' → teclas inventadas, para probar el diseño sin jugar.
  // También puedes forzarlo desde la dirección: index.html?fuente=demo
  fuente: 'tosu',

  // Dirección de tosu. Normalmente no hace falta cambiarla.
  direccionTosu: 'ws://127.0.0.1:24050/websocket/v2/precise',

  // Nombre de cada tecla, de izquierda a derecha (columna 1, 2, 3, 4).
  teclas: ['S', 'D', 'K', 'L'],

  colores: {
    borde: '#19c8ff',
    fondo: 'rgba(0, 18, 28, 0.55)',
    texto: '#e8faff',
    teclaPresionada: 'rgba(25, 200, 255, 0.45)',
    // Color de la lluvia, uno por tecla (en el mismo orden que "teclas").
    lluvia: [
      'rgba(25, 200, 255, 0.80)',
      'rgba(25, 200, 255, 0.80)',
      'rgba(25, 200, 255, 0.80)',
      'rgba(25, 200, 255, 0.80)',
    ],
    grafica: '#19c8ff',
  },

  // Lluvia de teclas: cada pulsación es una barra que sale del cuadro
  // de la tecla; su largo es cuánto tiempo la mantuviste presionada.
  lluvia: {
    mostrar: true,
    x: 30,
    y: 520,
    anchoTecla: 80,     // tamaño del cuadro de cada tecla
    separacion: 16,     // espacio entre teclas
    alto: 420,          // largo del recorrido de la lluvia
    velocidad: 700,     // qué tan rápido sube, en píxeles por segundo
    direccion: 'arriba' // 'arriba' o 'abajo'
  },

  // Panel de KPS (teclas por segundo) con su gráfica.
  kps: {
    mostrar: true,
    x: 1300,
    y: 740,
    ancho: 580,
    altoGrafica: 140,
    segundosGrafica: 20, // cuántos segundos de historia muestra la gráfica
    etiquetas: { maximo: 'MAX', promedio: 'AVG', actual: 'CUR', total: 'TOT' },
  },

  // Agranda o achica todo a la vez (1 = tamaño normal, 1.5 = 50 % más grande).
  escala: 1,
};
