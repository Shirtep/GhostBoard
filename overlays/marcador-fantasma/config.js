// =====================================================================
//  CONFIGURACIÓN DEL MARCADOR FANTASMA (valores por defecto)
//
//  Un marcador como el del multijugador, pero contra tus propias
//  partidas anteriores del mismo mapa.
//
//  Lo normal es cambiar los ajustes desde la ventana de configuración
//  (ventana/osu-mod.py): esos ajustes se guardan aparte y mandan sobre
//  los de aquí. Este archivo solo da los valores de partida.
// =====================================================================

window.CONFIG_MARCADOR = {
  // 'tosu' → datos reales del juego · 'demo' → partida inventada para probar
  // (también: index.html?fuente=demo)
  fuente: 'tosu',

  direccionTosu: 'ws://127.0.0.1:24050/websocket/v2',
  direccionGrabador: 'http://127.0.0.1:24051',

  // Qué partidas anteriores mostrar:
  //   'lazer' → según la tabla que tengas elegida en lazer: Local → las tuyas; Global, País,
  //             Amigos… → las de otros jugadores (el top), como hace lazer
  //   'mias'  → solo las tuyas · 'otros' → solo las de otros jugadores · 'todas'
  // "Tuyas" = con tu número de usuario, o con tu nombre o uno anterior (ver misNombres).
  // Las de otros jugadores son los replays que descargaste en lazer o de la tabla en línea.
  partidasQueMostrar: 'lazer',
  cantidadMias: 20, // cuántas tuyas (las de mayor puntaje; hasta 50, como la tabla de lazer)
  cantidadOtros: 10, // cuántas de otros jugadores (hasta 50)
  // Partidas con otros mods (HT, EZ, otra velocidad…):
  //   'lazer'          → el puntaje tal cual, como lazer (por defecto);
  //   'ajustar'        → el puntaje de cada una pasado a tus mods: ÷ su multiplicador × el tuyo
  //                      (HT 0.75x = 0.3, EZ = 0.5, DT = 1…). Llevan sus mods junto al nombre;
  //   'mismaVelocidad' → solo las jugadas a tu misma velocidad.
  compararMods: 'lazer',

  // Solo comparar con partidas del mismo cliente (lazer con lazer, stable con stable).
  soloMismoCliente: true,

  // Dónde y de qué tamaño:
  //   'lazer'  → en el mismo lugar y tamaño que el marcador de lazer (lo lee de tu
  //              skin y de tu escala de interfaz)
  //   'manual' → con x, y y escala de aquí abajo
  // (en stable con el estilo de lazer, siempre manual; con el estilo de stable, 'lazer' = donde
  // stable dibuja el suyo)
  posicion: 'lazer',

  // El aspecto con cada juego: 'stable' → como el marcador de stable (con las imágenes de tu skin,
  // si juegas stable) · 'lazer' → como el de lazer. De fábrica, el del juego que abras.
  estiloEnStable: 'stable',
  estiloEnLazer: 'lazer',
  // Con el estilo de stable: la foto de cada jugador a la izquierda (como en el multijugador de
  // stable). Las entradas se corren a la derecha lo que mide la foto.
  fotosEnStable: false,

  // Para 'manual': esquina superior izquierda, en píxeles de una pantalla de 1920 × 1080 (en otras
  // se adapta solo). Por defecto, donde stable pone su marcador en osu! estándar.
  x: 10,
  y: 444,
  // Tamaño general en 'manual'. 1.4 ≈ el marcador de lazer en una pantalla 1080p.
  escala: 1.4,
  // Ancho de cada entrada en 'manual', en unidades de lazer (lazer usa 260; un poco
  // más para que quepan las fechas).
  ancho: 300,

  // Entradas:
  //   'lazer'      → como tu skin de lazer ("Collapse during gameplay"): si contrae, es
  //                  igual que 'jugando'
  //   'jugando'    → contraídas mientras juegas (solo la posición y el avatar) y
  //                  expandidas en los momentos elegidos aquí abajo
  //   'expandidas' → siempre con nombre, puntaje, precisión y combo
  //   'contraidas' → siempre contraídas
  // (cada modo de juego tiene su propia opción, aquí abajo)
  entradasPorModo: { osu: 'lazer', taiko: 'lazer', fruits: 'lazer', mania: 'lazer' },
  // Con 'lazer' o 'jugando', expandirlas… (los tres en true = igual que lazer)
  expandirEnDescansos: true,
  expandirEnPausa: true,
  expandirFueraDeNotas: true, // antes de la primera nota y después de la última

  // Idioma de los números ('es' → "198.816" y "89,58%"). Vacío = el de tu lazer.
  idioma: '',

  // Cómo se llaman las partidas anteriores en el marcador:
  //   'fecha'  → "28/11" (o solo el año, "2023", si tiene más de un año)
  //   'nombre' → tu nombre, como en lazer
  etiquetaFantasma: 'fecha',

  // Colores (los mismos de lazer).
  colores: {
    primero: '#99eb47', // el que va primero
    tu: '#ebc247',      // tu partida en curso
    otros: '#2e576b',   // el resto
  },

  // Seguir mostrando el marcador en la pantalla de resultados (lazer no lo hace).
  mostrarEnResultados: false,

  // No mostrarlo en partidas multijugador (lazer ya muestra a los demás jugadores).
  ocultarEnMultijugador: true,

  // Tus nombres anteriores de osu!: las partidas y replays con esos nombres son tuyos (las
  // partidas de stable solo guardan el nombre, no el número de usuario).
  misNombres: [],

  // Mostrar también cuando ves el replay de otro jugador (o lo espectas). La entrada
  // naranja lleva su nombre. Tus propios replays siempre se muestran.
  mostrarEnReplays: true,

  // Vista previa: fuera de la partida muestra un marcador de ejemplo con un marco punteado
  // (dónde va y cuánto ocupa), para colocarlo y ajustar su tamaño en OBS. Lo enciende la
  // ventana de configuración y se apaga solo al cerrarla.
  vistaPrevia: false,
};
