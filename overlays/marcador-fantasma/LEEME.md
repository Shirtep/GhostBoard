# Marcador fantasma

Un marcador como el del multijugador de lazer, pero contra **tus propias
partidas anteriores del mismo mapa**. Compara tu puntaje con el que tenía
cada partida anterior **después del mismo número de notas** (o en el mismo
momento de la canción, si la partida guardada es antigua) y reordena las
posiciones con animación.

Comparar por notas hace que la comparación sea justa aunque tosu entregue
tu puntaje con algo de retraso: si juegas igual que una partida anterior,
van empatados.

Solo **lee** datos a través de tosu: no toca el juego ni tus inputs.

## Cómo funciona

1. El **grabador** (`servicios/grabador.mjs`) escucha a tosu mientras juegas
   y, cuando terminas un mapa (llegas a resultados), guarda cómo fue tu
   puntaje a lo largo de la canción en `datos/partidas/`.
   - No guarda partidas abandonadas ni falladas.
2. El **overlay** (esta carpeta), al empezar una partida, le pide al
   grabador tus mejores partidas de ese mapa y arma el marcador en vivo.

Además, tus replays que ya están guardados en lazer se importan solos (ver abajo).

### Tus replays de lazer (automático)

Con el grabador abierto, al **elegir un mapa** en lazer se importan solos tus
mejores replays de ese mapa (los 10 mejores, ~1–3 s). No hace falta verlos:
se simulan con las reglas de lazer (`herramientas/importador`, necesita .NET).

El puntaje de cada fantasma es el que lazer calcula al **reproducir** el
replay, la misma escala que tu partida en vivo. En partidas que vienen de
stable puede diferir ~1 % del número que muestra la tabla de lazer (ese es una
conversión del puntaje de stable).

### Traer partidas viejas o de otros jugadores (viendo el replay)

Con el grabador abierto, **mira el replay hasta el final** (puedes acelerarlo
desde el panel de reproducción de lazer). Al llegar a resultados queda
guardado como fantasma:
- tus replays viejos → aparecen con su fecha (no se duplican si ya estaban);
- replays de otros jugadores (top, amigos) → aparecen con su nombre
  (sin avatar por ahora).

## Usarlo (Linux)

1. Abre osu!lazer.
2. Desde la carpeta del proyecto: `./iniciar.sh`. Abre la ventana de configuración, que a su
   vez abre tosu (si hace falta), el grabador y el marcador encima del juego
   (ver `ventana/LEEME.md`). Al cerrarla se cierra todo.
3. Para OBS: ver "En el stream (OBS)" más abajo.
4. Para que no se encime con el del juego: en lazer, *Ajustes → Gameplay → HUD →
   "Always show gameplay leaderboard"* apagado; en lazer y en stable, **Tab** durante la partida.

## Usarlo (Windows)

1. Abre osu! (stable o lazer; en ventana o "sin bordes" si quieres verlo encima del juego,
   aunque en Windows 11 también se ve en pantalla completa).
2. El acceso directo "GhostBoard" (escritorio o menú Inicio; lo crea
   `ventana-windows\compilar.cmd`, ver `ventana-windows/LEEME.md`).
3. Para OBS: ver "En el stream (OBS)". Lo demás, igual que en Linux.

## En el stream (OBS)

**Fuente de navegador (recomendada):** **http://127.0.0.1:24051/marcador-fantasma/**
(la sirve el grabador, en Windows y en Linux).
- **No** uses `:24050` (es tosu): en Windows ahí no está la página y la fuente sale vacía.
- Tamaño recomendado: **400 × 1000**. El marcador llena el ancho de la fuente, arriba, y lo
  que sobra queda transparente: no hace falta chroma key.
- A 60 fps: «Usar frecuencia de imágenes personalizada» (por defecto va a 30).
- Fuera de la partida no se ve nada. Para colocarla, enciende **"Vista previa"** en la
  configuración: sale un marcador de ejemplo con el recuadro que ocupa y el borde de la fuente.
- `?debug=1` al final muestra el estado (conexión, cuántas partidas hay).

**Ventana para stream** (del programa): para "Captura de ventana" u otros programas. Su fondo
es verde (o negro): en OBS, filtro **"Chroma key"** con color verde.

En el stream el marcador tiene su propio lugar fijo: **arriba, a todo el ancho, siempre
expandido**. No se mueve con el modo de juego ni con dónde esté osu!. Lo colocas y lo escalas
en OBS. Usa el aspecto del juego que juegas (el de stable con stable, si lo elegiste) y, con
stable, las fotos si las activaste.

## Encima del juego: lugar, tamaño y entradas contraídas

Lo que sigue es para el marcador que ves **sobre osu!** (no el del stream).

**Con stable** (aspecto de stable): va donde stable dibuja el suyo, a la altura que usa en cada
modo (medida en capturas de stable). No se contrae, como el de stable.

**Con lazer** (o con el aspecto de lazer). Con **Posición: como en el juego** (por defecto), el
marcador copia el de tu lazer:

- **Lugar y tamaño:** el diseño del HUD de tu skin (anclaje, posición, escala, ancho y alto
  del marcador) y tu escala de interfaz. Lo lee el importador y lo entrega el grabador en
  `GET /hud`.
- **Contraído o expandido:** si tu skin tiene "Collapse during gameplay" (por defecto, sí),
  las entradas muestran solo la posición y el avatar mientras juegas. Se expanden antes de la
  primera nota, en los descansos, en pausa y después de la última nota.
  - En la configuración, grupo **"Aspecto de lazer: expandido o contraído"**: siempre
    expandido, siempre contraído, contraído mientras juegas o como tu skin de lazer; y en qué
    momentos se expande. (Es una opción de las skins de lazer: el marcador de stable no se contrae.)
- Si hay más entradas de las que caben, la lista se desplaza para dejar la tuya al centro, y
  las que asoman por los bordes se difuminan, como en lazer. Arriba no se difumina si estás
  al principio, ni abajo si estás al final.
- **Números** como en tu lazer: en español, "198.816" y "89,58%".
- **Letra:** lazer usa Torus, que no se puede repartir (licencia comercial). Se usa Figtree
  (`fuentes/`, licencia libre OFL), la más parecida, ajustada al tamaño de Torus.
- Aparece y desaparece con un fundido. En la pantalla de resultados se va (como lazer),
  salvo que se active "Mostrar en la pantalla de resultados".

Lo que no se puede copiar: mantener Ctrl para ver el marcador expandido (tosu no informa esa tecla).

**Expandido o contraído, por modo de juego.** Por defecto:
- mania y taiko: siempre expandido, porque no tapa las teclas ni la barra de taiko;
- osu! y catch: como tu skin, porque expandido taparía el juego.

## Qué partidas anteriores

Por defecto, **según la tabla que tengas elegida en el juego** (stable o lazer; si la cambias
a mitad de partida, el marcador cambia también):
- **Local:** solo las tuyas, también las de tus nombres anteriores.
- **Global, País o Amigos:** solo las de otros jugadores (el top): los replays de otros que
  tengas en el juego o los de la tabla en línea.

También se puede elegir "solo las tuyas", "solo de otros jugadores" o "todas", y cuántas de
cada grupo (hasta 50). El juego no las distingue: su tabla Local muestra todo lo que hay en el
equipo, también los replays de otros que descargaste.

## Los números de las partidas anteriores

- Cada partida anterior **termina con los números que guarda lazer**, los mismos de sus
  resultados, así el orden final coincide con el de lazer. Durante la canción sigue la curva
  simulada, ajustada para llegar a ese final.
  - Las partidas de stable tienen en lazer un puntaje convertido, hasta ~1.5 % distinto del simulado.
- **Viendo un replay tuyo,** la partida de ese replay no compite contra sí misma: se reconoce
  porque sigue tu puntaje casi exacto y se retira (tras unas 150 notas).
- **En multijugador** no se muestra: lazer ya tiene su marcador con los demás jugadores.
- La fecha va sin hora ("28/11"), o solo el año si la partida tiene más de un año.

## Probar sin jugar

`index.html?fuente=demo&fondo=%23222` (agrega `&id=TU_ID_DE_OSU` para ver tu avatar).
La demo tiene un descanso a los 30 s: ahí se ve el marcador expandirse. Con `&fantasmas=10`
no caben todas y se ven el desplazamiento y los bordes difuminados.

## Configurar

Desde la **ventana de configuración** (`ventana/osu-mod.py`). Sus ajustes se guardan en
`~/.config/osu_mod/ajustes.json` y mandan sobre **`config.js`**, que solo tiene los valores
por defecto (y los colores). La página los vuelve a leer cada 2 s.

## Ten en cuenta

- Se comparan los puntajes tal como los muestra lazer. Si cambias en lazer
  el modo de puntaje (*standardised* ↔ *classic*), las partidas guardadas
  antes y después no se pueden comparar bien.
- Por ahora solo cuenta partidas jugadas con el grabador abierto. Usar tus
  replays viejos o los del ranking global es una fase posterior.
