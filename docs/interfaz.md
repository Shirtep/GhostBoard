# Guía de la interfaz de GhostBoard

Para qué sirve cada botón y cada opción de la configuración, por qué es así y cómo está construida.

- **Parte 1:** qué hace cada cosa, en el mismo orden en que se ve.
- **Parte 2:** cómo está hecha por dentro y cómo agregar o cambiar una opción.

Es la interfaz del programa de Windows (2026-12-16). En Linux (experimental) es la misma página, con lo que cada
escritorio permite: ver [`ventana/LEEME.md`](../ventana/LEEME.md).

Los **por qué** salen casi todos de la revisión que hizo el usuario el 2026-12-15 (la lista `changes.md`,
que ya se aplicó entera y se reemplazó por esta guía). Antes de cambiar algo, mirar si tiene uno.

---

# Parte 1: qué hace cada cosa

## Arriba (siempre a la vista)

| Qué | Para qué sirve |
|---|---|
| **♥ Donar** | Abre la página de Ko-fi en el navegador. |
| **Idioma** | English, 日本語, 简体中文, Español o "Idioma de la computadora" (de fábrica). Cambia la configuración, el marcador y las ventanas. |
| **Versión** | La versión del programa (solo en la versión empaquetada). |
| **Aviso amarillo** | Solo en la versión de desarrollo: el código cambió y falta compilar. |

### Aviso de versión nueva

Aparece solo si en GitHub hay una versión más nueva. Nunca sale encima del juego y no instala nada.

| Botón | Qué hace |
|---|---|
| **Descargar** | Abre la página de la última versión en el navegador. |
| **Más tarde** | Lo quita y vuelve a avisar a los 3 días. |
| **Saltar esta versión** | No avisa más de esa versión; sí de la siguiente. |
| **No volver a avisar** | No avisa nunca más. Se vuelve a activar en Avanzado → Versiones nuevas. |

### El resumen

Una frase que dice si todo está listo y, si no, qué falta:

| Dice | Qué significa |
|---|---|
| **Listo · osu! stable / osu!lazer** | Todo bien: el marcador aparece al jugar o al ver un replay. |
| **Jugando en …** | Hay una partida en marcha y se está guardando. |
| **Abre osu!** | Falta abrir el juego. Detecta solo si es stable o lazer. |
| **Preparando (solo la primera vez)** | Está bajando lo que necesita (tosu y los componentes de ppy). |
| **Conectando con tosu…** | Espera a tosu, el programa que lee los datos de osu! sin tocarlo. |
| **Falta tosu / tosu no funciona** | Sale un botón para reintentar o descargarlo de nuevo. |
| **tosu no terminó de leer osu!lazer** | Pasa si lazer tarda en arrancar. GhostBoard vuelve a abrir tosu solo. |
| **GhostBoard no puede leer los datos de osu!lazer** | lazer se actualizó y cambió su base de una forma que GhostBoard no pudo adaptar (los cambios comunes sí los adapta solo), o la base está dañada: sin tus partidas, sin las descargadas y sin la posición de tu skin hasta actualizar GhostBoard. Solo si se juega lazer. |
| **Marcador oculto con tu tecla** | Se ocultó con la tecla elegida; se pulsa otra vez para mostrarlo. |
| **Mostrando un ejemplo** | Lo que se ve es la partida inventada. |
| **El grabador no responde** | Hay que cerrar el programa y volver a abrirlo. |

Con **"Encima del juego" apagado**, "Listo" y "Jugando en …" agregan la línea "No se dibuja encima del juego…". Sigue
diciendo "Listo" porque puede ser a propósito (quien solo lo quiere en OBS).

**Ver un ejemplo:** una partida inventada encima de todo, para ver y acomodar el marcador sin abrir osu!.

- Empieza con el aspecto que se vería al jugar. Los botones **osu! stable** y **osu!lazer** muestran el otro, sin
  cambiar los ajustes.
- Se quita con "Quitar el ejemplo" o sola, al empezar una partida de verdad.

**Por qué es así**

- **Idiomas:** la comunidad de osu! habla sobre todo inglés, japonés y chino. El español queda porque con él se
  desarrolla.
- **Donar está dentro del programa** y no solo en la página: si alguien lo reparte por su cuenta, quien lo reciba
  también lo ve. Es chico para no estorbar.
- **El ejemplo muestra stable** porque es el juego más usado. Antes solo salía como lazer, y quien juega stable no
  reconocía el marcador.
- **El resumen dice "Mostrando un ejemplo"** porque antes, con todo cerrado, Estado decía "visible: 4 partidas": era
  el ejemplo, que se había quedado puesto.
- **El resumen avisa si "Encima del juego" está apagado** porque el 2026-12-17 se jugó con esa opción apagada (desde
  una prueba de OBS) y no se veía el marcador, mientras el resumen decía que todo estaba bien.

## Página General

### Contra quién compites

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **Partidas anteriores** | Cuáles salen en el marcador: según la tabla elegida en el juego (en Local, tus partidas; en Global, País o Amigos, las de otros), solo las tuyas, solo de otros, o todas. | Según la tabla del juego |
| **Cuántas tuyas** | Las de mayor puntaje, de 1 a 50. | 20 |
| **Cuántas de otros jugadores** | Las del top en línea y los replays de otros que ya estén en el juego, de 1 a 50. Bloqueada (🔒) hasta completar "Top en línea". | 10 |

### Cuándo se muestra

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **Mostrar en la pantalla de resultados** | Que siga a la vista al terminar el mapa. | No |
| **Mostrar en replays de otros jugadores** | Que salga también al ver el replay de otra persona. | Sí |
| **Ocultar en multijugador** | El juego ya muestra ahí a los demás jugadores. | Sí |

### Top en línea (opcional)

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **Competir con el top del mapa** | Descarga las mejores partidas del mapa para competir contra ellas. Necesita una clave gratuita de osu!. | No |
| **Cómo sacar la clave (un minuto)** | Los tres pasos, con el enlace. Solo se ve mientras falte la clave. | |
| **Escribe tu clave** | El ID y el secreto de cliente. **Guardar y probar** los guarda y le pregunta a osu! si sirven. | |
| **Tu clave** | Dice si hay una guardada y si osu! la acepta. **Probar** lo comprueba otra vez, **Cambiar** vuelve a mostrar los campos y **Borrar** la quita de la computadora. | |
| **Cuántas descargar por mapa** | Las primeras de la tabla, de 1 a 50. | 5 |
| **Cuándo descargar** | *Al empezar a jugar:* solo los mapas que se juegan; la primera vez llegan unos segundos tarde. *Al elegir el mapa:* están listas antes, pero descarga también mapas que no se juegan. | Al empezar a jugar |

**Por qué es así**

- **"Cuántas de otros jugadores" está bloqueada sin clave** porque, si no, parece que ya se ven partidas en línea.
- **Un solo botón para el ID y el secreto:** con uno para cada uno, al guardar el primero siempre salía un error.
- **La clave nunca se vuelve a mostrar,** pensando en quien hace stream. Se guarda solo en esa computadora.
- **No hay una fila "Descarga":** volvía a decir "desactivado" al rato y no se entendía. Lo útil pasó a "Probar" (en Tu
  clave) y a Avanzado → Estado → Top en línea.
- **Los avisos de que tarda más** están porque cada partida se simula nota por nota: cuantas más haya, más demora la
  primera vez.

## Página En el juego

### Encima del juego

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **Encima del juego** | El marcador sobre osu!, mientras se juega. Los clics pasan al juego. | Sí |
| **Solo sobre osu!** | Se oculta si osu! está minimizado o si se pasa a otra ventana. | Sí |
| **Tecla para ocultarlo y mostrarlo** | Se pulsa el botón y luego la tecla. Esc cancela; **Quitar** la borra. Una letra o un número necesita Ctrl o Alt. | Ninguna |
| **Posición** | *Donde lo pone el juego:* en stable, a la altura que usa en cada modo; en lazer, donde lo pone la skin (si no dice nada para ese modo, donde lo pone lazer de fábrica: en taiko y osu!, encima del combo). *Manual:* con X, Y y escala. | Donde lo pone el juego |
| **X, Y, Escala** | Solo en manual. Sobre una pantalla de 1920 × 1080; en otras se adapta solo. | 10, 444 y 1.4 |
| **Volver a la posición de fábrica** | **Restablecer** vuelve a los X, Y y escala de fábrica. | |

Si se elige el aspecto de lazer para jugar en stable, se usan siempre X, Y y escala: stable no tiene ese marcador, así que
no hay un lugar que copiar.

**En Linux depende del escritorio** (2026-12-17; el programa lo dice en su estado, ver "Lo que se dicen la página y el
programa"):

- **Sin capas (GNOME):** no se puede dibujar encima de otras ventanas. En lugar de "Encima del juego" sale una fila que lo
  explica y manda a OBS o a la ventana para stream; "Solo sobre osu!" y el atajo se ocultan, y el resumen de arriba lo
  dice.
- **Con capas, pero sin saber dónde está osu!** (los que no son Hyprland, Sway ni KDE: niri, COSMIC, Wayfire…): en lugar
  de "Solo sobre osu!" sale una fila que explica que el marcador ocupa la pantalla entera y se ve durante la partida
  aunque pases a otra ventana (conviene osu! en pantalla completa).
- **Hyprland, Sway y KDE:** todo como en Windows.

### Aspecto

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **Aspecto del marcador** | Según el juego que se abra, siempre como el de lazer o siempre como el de stable. | Según el juego |
| **Fotos de los jugadores en el aspecto de stable** | Como en el multijugador de stable. El de lazer siempre las lleva. | No |
| **Nombre de tus partidas anteriores** | Con la fecha o con el nombre. | La fecha |

En stable conviene ocultar el marcador del juego con Tab, para que no se encimen.

### Expandido o contraído (solo con el aspecto de lazer)

Contraído, cada entrada muestra solo el puesto y la foto, para tapar menos el juego.

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **osu!, osu!taiko, osu!catch, osu!mania** | Para cada modo: como la skin de lazer, contraído mientras se juega, siempre expandido o siempre contraído. | Como tu skin de lazer |
| **Lo que dice tu skin de lazer** | No es un control: muestra lo que se leyó de la skin. | |
| **…en los descansos / en la pausa / al principio y al final** | Si se contrae al jugar, cuándo se vuelve a expandir para poder leerlo. El texto de arriba dice a qué modos afecta ahora. | Los tres, sí |

**Por qué es así**

- **X, Y y escala de fábrica** son el lugar donde stable pone su marcador en osu! estándar, el modo más jugado.
- **Una sola opción de aspecto, "según el juego que abras":** así no hay que configurar nada al cambiar de juego.
- **El título dice "solo con el aspecto de lazer"** porque el marcador de stable no se contrae. Con "siempre como el de
  stable" estas opciones desaparecen.
- **Los tres interruptores van en su propia sección** porque, sueltos debajo de los modos, no se entendía a qué
  afectaban.
- **La tecla no se le quita a osu!:** el programa solo mira si está pulsada. Por eso hay que elegir una que no se use
  para jugar.

## Página Stream

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **Agregarlo a OBS** | Los cuatro pasos y la dirección, con **Copiar dirección**. Es la forma recomendada: fondo transparente de verdad. | |
| **Vista previa para OBS** | Un marcador de ejemplo mientras no se juega, para acomodarlo en OBS. No sale encima del juego. Se apaga sola al cerrar el programa. | No |
| **Ventana para stream** | Para programas sin fuente de navegador: abre una ventana aparte, para "Captura de ventana". Al cerrarla, la opción se apaga sola. | No |
| **Fondo de la ventana** | Verde (se quita con "Fondo croma") o negro (con "Clave Luma"). Solo se ve con la ventana activada. | Verde |

En el stream el marcador va siempre arriba, a todo el ancho y expandido. Se coloca y se escala en OBS.

**Por qué es así**

- **Los 60 fps son un paso de las instrucciones** (el 4). Antes era una fila aparte que parecía una opción y no lo era.
- **No hay fondo transparente:** la captura de ventana de Windows lo ve negro, así que era igual que "Negro".
- **No hay botón para volver a abrir la ventana:** basta con activar otra vez su interruptor.
- **La vista previa dice "Tú" y "Ejemplo 1":** ningún ejemplo ni valor de fábrica lleva nombres reales.

## Página Avanzado

| Opción | Para qué sirve | De fábrica |
|---|---|---|
| **Partidas con otros mods** | *Tal cual:* su puntaje, como en el juego. *Ajustado a tus mods:* pasa el puntaje a los mods de ahora (solo mania). *Solo las de tu misma velocidad:* quita las demás. | Tal cual |
| **Tus nombres anteriores** | Solo para quien cambió de nombre en osu!, separados por comas. Las partidas de stable solo guardan el nombre. | Vacío |
| **Juegos detectados** | stable y lazer por separado: en qué carpeta están, si se encontró su configuración y cuál está abierto. | |
| **Avisar cuando haya una versión nueva** | El aviso de arriba. Al volver a activarlo se olvida lo que se había saltado. | Sí |

### Estado (para cuando algo no va bien)

| Fila | Qué dice |
|---|---|
| **Marcador** | Si se ve y, si no, **por qué**. Es lo primero que hay que mirar. |
| **tosu** | Si se descargó, si funciona, qué versión es y dónde está. |
| **Grabador** | Si está guardando una partida o esperando. |
| **Top en línea** | Qué está descargando o qué le falta para hacerlo. |
| **Archivos** | **Registro** abre el archivo donde queda anotado todo lo que pasó; **Partidas guardadas** abre su carpeta. |

**Por qué es así**

- **No se elige `tosu.exe`:** el programa baja el suyo. En su lugar, la fila de tosu dice si se logró descargar.
- **Juegos detectados** está para comprobar de un vistazo que encontró el juego correcto en la carpeta correcta.

---

# Parte 2: cómo está construida

## Las piezas

```
 Ventana del programa (Windows: ventana-windows/Configuracion.cs · Linux: ventana/osu-mod.py)
   └─ muestra una página web:  http://127.0.0.1:24051/configuracion/
        ├─ index.html          lo fijo: cabecera, aviso de versión, resumen y las 4 pestañas
        ├─ configuracion.js    las opciones, los botones y los textos
        └─ estilo.css          los colores y la forma
             │  pide y guarda datos
             ▼
 Grabador (servicios/grabador.mjs)  ──►  ajustes.json (de cada computadora)
             ▲
             │  los lee cada 2 s
 Marcador (overlays/marcador-fantasma/): encima del juego, ventana para stream y OBS
```

- **La ventana solo enmarca la página,** en los dos sistemas (en Linux desde el 2026-12-16; antes era una ventana GTK
  con sus propias filas). Por eso un cambio en `servicios/configuracion/` se ve con volver a abrir el programa, sin
  compilar. Solo hay que compilar si cambia `ventana-windows/` o, en `servicios/textos.json`, un texto de las
  ventanas del programa (los lleva adentro).
- **La página también abre en un navegador normal,** pero ahí se ocultan las opciones que necesitan al programa (las que
  llevan `soloPrograma: true`).

## Las opciones: una lista, no páginas escritas a mano

En `configuracion.js`, el objeto `PAGINAS` describe todo:

```
PAGINAS → página (general, juego, stream, avanzado) → secciones (título) → filas (una opción cada una)
```

Cada fila es una línea con su tipo, el ajuste que cambia y sus textos. Por ejemplo:

```js
{ tipo: 'interruptor', clave: 'mostrarEnResultados', titulo: T('Mostrar en la pantalla de resultados') },
```

`crearFila()` la convierte en lo que se ve. Los tipos que hay:

| Tipo | Qué dibuja |
|---|---|
| `interruptor` | Sí o no. |
| `opciones` | Una lista para elegir. |
| `numero` | Un número con mínimo, máximo y paso. |
| `texto` | Solo información y, si hace falta, botones. |
| `porModo` | La lista de expandido o contraído de un modo de juego. |
| `nombres` | Los nombres anteriores, separados por comas. |
| `clave` | El ID y el secreto de osu!, con su botón. |
| `tecla` | Espera una tecla y la guarda. |
| `direccion` | Una dirección con su botón para copiar. |

Y lo que se le puede agregar a cualquiera:

| Campo | Para qué |
|---|---|
| `sub` | La explicación chica de abajo. |
| `visibleSi` | Cuándo se ve. Una sección sin filas a la vista también se oculta. |
| `bloqueadaSi` + `subBloqueada` | Cuándo está bloqueada y qué falta para desbloquearla. |
| `soloPrograma` | Solo dentro del programa, no en un navegador. |
| `soloWindows` / `soloLinux` | Solo en el programa de ese sistema (p. ej. la tecla para ocultarlo: en Windows se elige; en Linux se explica el atajo del escritorio). |
| `leer` / `poner` | Si la opción no es un ajuste tal cual (el aspecto son dos: `estiloEnStable` y `estiloEnLazer`). |
| `botones` | Botones al lado, cada uno con su acción. |
| `id` | Para cambiarle el texto después (las filas de Estado). |

## Los ajustes

- La lista completa, con su valor de fábrica y qué es cada uno, está en `servicios/ajustes.mjs` (`POR_DEFECTO`).
  `ventana/ajustes.py` tiene una copia para Linux y `overlays/marcador-fantasma/config.js` la de lo que usa el
  marcador. Una prueba avisa si no coinciden.
- Al cambiar algo, la página espera 0.3 s y lo guarda. No hay botón "Guardar". El marcador lo nota en unos 2 s, también
  en OBS.
- La página vuelve a leer los ajustes cada 3 s, por si los cambió otro (el programa apaga "Ventana para stream" al
  cerrarla).
- El ID y el secreto de osu! van en otro archivo, `credenciales.json`. La página solo puede saber **si** están, no
  cuáles son.

## Lo que se dicen la página y el programa

Una página no puede abrir ventanas ni archivos, así que se lo pide al programa. En Windows se hablan por
`window.chrome.webview` (WebView2). En Linux, por `window.webkit.messageHandlers.configuracion` (la página le manda texto
JSON) y el programa contesta llamando a `window.osuModMensaje(…)`; `puenteDeLinux()`, al principio de `configuracion.js`,
le da la misma forma que el de Windows, así que el resto de la página no distingue. Los mensajes son los mismos:

| De la página al programa | Para qué |
|---|---|
| `lista` | Terminó de cargar. |
| `ajustes` | Se guardó algo: aplicarlo ya. |
| `demo` | Poner o quitar el ejemplo, y con qué aspecto. |
| `reintentarTosu` | Descargar tosu otra vez. |
| `abrir` | Abrir el registro o la carpeta de partidas. |

El programa le manda su `estado` cada segundo: si el marcador se ve y por qué, cómo está tosu, si hay un ejemplo
puesto, el avance de la descarga y la versión. (En Linux no hay descarga ni versión: el programa no baja tosu, y la versión
de desarrollo no la muestra.)

Solo en Linux, el estado lleva además `escritorio: { nombre, capa, foco }` (`ventana/escritorio.py`): el nombre del
escritorio, si se puede dibujar encima del juego (`capa`: hace falta el protocolo wlr-layer-shell, que GNOME no tiene) y si
se sabe dónde está osu! (`foco`: Hyprland, Sway y KDE). Con eso la página cambia las filas de "Encima del juego" (ver la
Parte 1). En Windows no llega, y la página hace como siempre.

Lo demás se lo pregunta al grabador: `/ajustes`, `/estado` (cada 2 s), `/hud` (la skin de lazer), `/credenciales`,
`/en-linea/probar`, `/version-nueva`, `/donaciones` y `/textos.js`.

## Los textos y los idiomas

- El código se escribe en español y todo texto que se ve va dentro de `T('…')` (en `index.html`, con `data-t`).
- Su línea en `servicios/textos.json` lo dice en inglés, japonés y chino:

  ```json
  "Cuántas tuyas": { "en": "How many of yours", "ja": "自分のプレイ数", "zh": "自己的成绩数量" }
  ```

- Para corregir una traducción basta con editar esa línea. Si cambia el texto en español, hay que cambiarlo también ahí.

## Receta: agregar una opción

1. **El ajuste:** en `POR_DEFECTO` de `servicios/ajustes.mjs` y de `ventana/ajustes.py` (y en `config.js`, si lo usa el
   marcador).
2. **La fila:** una línea en la sección que le toque de `PAGINAS`, con una `sub` que diga para qué sirve.
3. **Los textos:** su línea en `servicios/textos.json`, en los tres idiomas. `node pruebas/textos.test.mjs --faltan` dice
   cuáles faltan.
4. **Que haga algo:** en el marcador (`principal.js`), el grabador o el programa, según la opción.
5. **Una prueba** en `pruebas/configuracion.test.mjs`, y correr `node --test pruebas/`.
6. **Anotarlo:** aquí (qué hace y por qué).

Para cambiar el enlace de donar o el repositorio: `servicios/proyecto.json`. Para verla sin el programa, con el
grabador abierto: http://127.0.0.1:24051/configuracion/.

## Criterios (para que siga siendo simple)

- Cada opción dice **para qué sirve**, no cómo funciona por dentro.
- De fábrica, todo funciona sin tocar nada.
- Si algo no se puede usar todavía, se bloquea y se dice qué falta.
- Si algo no es una opción, no debe parecerlo: va en las instrucciones o en Estado.
- Lo que casi nadie toca va en Avanzado.
- Nada de nombres reales en ejemplos ni en valores de fábrica.
