// Dónde va el marcador y de qué tamaño, en píxeles de la página.
//
// En modo 'lazer' lo calcula igual que lazer (ScalingContainer.cs y el diseño del HUD
// de tu skin, que lee el importador): la interfaz de lazer se dibuja sobre un lienzo
// de 1024×768 agrandado hasta llenar la ventana del juego, por tu escala de interfaz.
// En el lienzo, el marcador se coloca con un punto de anclaje (p. ej. "centro a la
// izquierda"), una posición y una escala, como en el editor de skins.

// Margen que lazer deja a la izquierda de las entradas para la inclinación y el rebote
// de la animación (DrawableGameplayLeaderboard.cs: SHEAR_WIDTH + ELASTIC_WIDTH_LENIENCE).
const MARGEN_IZQUIERDO = 38 * 0.2 + 10;

// 'CentreLeft' → [0, 0.5] (fracción del ancho y del alto)
function fraccionDe(nombre) {
  const valor = { Top: 0, Left: 0, Centre: 0.5, Bottom: 1, Right: 1 };
  if (nombre === 'Centre') return [0.5, 0.5];
  const partes = /^(Top|Centre|Bottom)(Left|Centre|Right)$/.exec(nombre || '') || [null, 'Top', 'Left'];
  return [valor[partes[2]], valor[partes[1]]];
}

// Estilo de osu! stable (marcador-stable.js): stable dibuja su marcador sobre una pantalla de 768
// de alto, pegado a la izquierda. Devuelve { x, y, u, arriba } (u = píxeles por unidad de stable;
// arriba = alto de la primera entrada, en unidades). "Manual": x, y (esquina de arriba a la
// izquierda) y escala sobre 1920 × 1080; escala 1.4 ≈ el tamaño de stable en 1080p (1080 / 768).
// La primera entrada va FIJA (no centrada: con 5 entradas, centrado quedaba media entrada más abajo),
// a una altura que depende del modo. Medido en las capturas del usuario del 2026-12-01 (pantalla de
// 1366 × 768; "arriba" = línea de arriba de la #1 + 27):
//   - osu!: línea a 321 → 348 (lo mismo que usa danser);
//   - taiko: línea a 415 → 442 (debajo de la pista de taiko);
//   - catch: línea a 153 → 180;
//   - mania: línea a 209 → 236 (igual en Machinegun y en Lancelot).
const ARRIBA_STABLE = { osu: 348, taiko: 442, fruits: 180, mania: 236 };

function calcularPosicionStable(config, area, modo) {
  if (config.posicion === 'manual') {
    const s = Math.min(area.ancho / 1920, area.alto / 1080);
    return { x: area.x + config.x * s, y: area.y + config.y * s, u: config.escala * s, arriba: 32.2 };
  }
  return { x: area.x, y: area.y, u: area.alto / 768, arriba: ARRIBA_STABLE[modo] ?? 348 };
}

// area: el rectángulo del juego dentro de la página { x, y, ancho, alto }.
// modo: 'osu' | 'taiko' | 'fruits' | 'mania'.
function calcularPosicion(config, hud, modo, area) {
  const pieza = config.posicion === 'lazer' ? hud?.marcador?.[modo] : null;

  if (!pieza) {
    // Manual: x, y y escala sobre una pantalla de 1920×1080.
    const s = Math.min(area.ancho / 1920, area.alto / 1080);
    // Si las entradas no caben hasta el borde de abajo, la lista se desplaza para dejarte a la
    // vista (como en lazer). Con pocas no cambia nada. Como poco, el alto de 4 entradas.
    const alto = (area.alto - config.y * s) / (config.escala * s) - 6;
    return {
      x: area.x + config.x * s,
      y: area.y + config.y * s,
      escalaX: config.escala * s,
      escalaY: config.escala * s,
      margenIzquierdo: 0,
      anchoEntrada: config.ancho,
      anchoCaja: null, // sin recorte
      altoCaja: Math.max(alto, 4 * 40.5),
      contraer: hud?.marcador?.[modo]?.contraer ?? true,
    };
  }

  // "Screen scaling" de lazer (Ajustes → Pantalla): si achica el juego, el HUD también.
  let a = area;
  const escalado = hud.escalado;
  if (escalado && (escalado.modo === 'Everything' || escalado.modo === 'ExcludeOverlays')) {
    const ancho = a.ancho * escalado.ancho;
    const alto = a.alto * escalado.alto;
    a = { x: a.x + (a.ancho - ancho) * escalado.x, y: a.y + (a.alto - alto) * escalado.y, ancho, alto };
  }

  // Píxeles por unidad de lazer.
  const r = Math.min(a.ancho / 1024, a.alto / 768) * (hud.escalaInterfaz || 1);
  const lienzo = [a.ancho / r, a.alto / r];

  const [anclaX, anclaY] = fraccionDe(pieza.anclaje);
  const [puntoX, puntoY] = fraccionDe(pieza.punto);
  const x = anclaX * lienzo[0] + pieza.x - puntoX * pieza.ancho * pieza.escalaX;
  const y = anclaY * lienzo[1] + pieza.y - puntoY * pieza.alto * pieza.escalaY;

  return {
    x: a.x + x * r,
    y: a.y + y * r,
    escalaX: r * pieza.escalaX,
    escalaY: r * pieza.escalaY,
    // Como en lazer: las entradas empiezan un poco a la derecha y la caja recorta lo que sobra.
    margenIzquierdo: MARGEN_IZQUIERDO,
    anchoEntrada: pieza.ancho,
    anchoCaja: pieza.ancho,
    altoCaja: pieza.alto,
    contraer: pieza.contraer,
  };
}
