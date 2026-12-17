# GhostBoard para Windows (el programa del marcador fantasma)

Lo mismo que `ventana/` en Linux: una **ventana de configuración** (la "padre") que, al abrirla,
abre también:

- tosu, si no estaba abierto;
- el grabador de partidas (`node servicios/grabador.mjs`);
- las ventanas que **dibujan** el marcador (encima del juego y ventana para stream), cada una
  según su interruptor.

**Al cerrar la ventana de configuración se cierra todo lo que abrió** (también un importador a
medio trabajo). Funciona con **osu! stable** y con **osu!lazer** (los detecta solo, con tosu).

Esto es para la versión de desarrollo (se compila desde el código). Para repartirla a otros: la
**versión empaquetada** (instalador y zip portable), más abajo.

"GhostBoard" es el nombre que se ve y el de las carpetas de datos. El proyecto y el ejecutable de
desarrollo se siguen llamando `osu_mod` / `osu-mod.exe`.

## Lo que hace falta (una sola vez)

1. **osu! stable u osu!lazer** (osu.ppy.sh) abierto al menos una vez.
2. **Node.js** (nodejs.org, versión LTS) para el grabador.
3. **SDK de .NET 10** para compilar: `winget install Microsoft.DotNet.SDK.10`.
4. **WebView2** (el Edge que muestra las páginas): ya viene con Windows 10 y 11 al día.

**tosu** no hay que bajarlo: el programa lo baja solo la primera vez, a
`%LOCALAPPDATA%\GhostBoard\tosu`. En Avanzado → Estado → tosu dice si se descargó, qué versión y dónde.

## Compilar y abrir

- **Abrir:** el acceso directo **"GhostBoard"** (escritorio o menú Inicio → GhostBoard).
- **Compilar** (cada vez que cambie el código; el programa lo avisa): el acceso directo
  **"Compilar GhostBoard"** (escritorio o menú Inicio → GhostBoard).
- Los dos accesos directos los crea `compilar.cmd` (con `accesos-directos.ps1`). La primera vez
  hay que ejecutarlo desde una terminal: `cmd /c <carpeta del proyecto>\ventana-windows\compilar.cmd`.
- **Desde la carpeta de red no se puede abrir nada con doble clic** (ni `iniciar.cmd` ni
  `compilar.cmd`): Windows dice "No tiene permiso para obtener acceso", porque el Samba de la PC
  no da permiso de ejecución. (Esto vale si el proyecto está en una carpeta de red compartida.) Desde una terminal (`cmd /c …`) sí funcionan, porque ahí solo se
  leen. En una computadora donde el proyecto esté en un disco local, `iniciar.cmd` sirve tal cual.

- Lo compilado va a `%LOCALAPPDATA%\GhostBoard\compilado\` (programa e importador), **no** a la
  carpeta del proyecto:
  - Windows no deja ejecutar programas desde la carpeta de red (el disco compartido de la PC
    con Linux: "Acceso denegado" al cargar la DLL);
  - así no se toca lo compilado en Linux (`herramientas\importador\bin`).
- Si el código cambió (por ejemplo, desde la otra computadora) y no lo recompilaste, la
  configuración lo avisa arriba en amarillo.
- El programa en sí: `%LOCALAPPDATA%\GhostBoard\compilado\bin\OsuMod\release\osu-mod.exe`. Se
  puede anclar a Inicio o hacer un acceso directo.

```
osu-mod.exe              abrir (o traer al frente si ya está abierto)
osu-mod.exe --alternar   ocultar/mostrar el marcador encima del juego
osu-mod.exe --salir      cerrar todo
osu-mod.exe --demo       empezar con una partida inventada
```

**Ver un ejemplo** (arriba, en la configuración): una partida inventada, sin abrir osu!. Empieza con el
aspecto que verías al jugar; con los botones «osu! stable» y «osu!lazer» se ve el otro, sin cambiar los ajustes.

Abrirlo dos veces no crea dos copias: la segunda trae al frente la que ya está (o le pasa
`--alternar` / `--salir`).

**Una tecla para ocultar y mostrar el marcador:** en la configuración, En el juego → "Tecla para
ocultarlo y mostrarlo". El programa solo mira si está pulsada; no se la quita a osu!.

## Dónde se ve

Igual que en Linux (ver `ventana/LEEME.md`), cada salida por separado:

- **Encima del juego:** una ventana transparente, siempre arriba, que deja pasar **todos** los
  clics y nunca toma el foco. Solo aparece durante la partida.
  - Con **"Solo sobre osu!"** se oculta si osu! está minimizado, en otro escritorio virtual o
    si pasas a otra ventana.
  - **Se ve en ventana, sin bordes y en pantalla completa** (probado por el usuario el
    2026-12-01 en Windows 11, con lazer y con stable). Aunque lazer dice que su pantalla
    completa es "exclusiva" (`LayoutSettings.cs`), Windows 11 la compone igual y la capa queda
    encima, sin inyectar nada en el juego.
  - Falta medir si la capa visible cambia la latencia del juego en pantalla completa (Windows
    deja de mandar el juego directo a la pantalla cuando hay algo encima). Si no necesitas verlo
    tú (solo en el stream), apaga "Encima del juego" y usa la fuente de navegador de OBS.
  - Si osu! está en una ventana, el marcador se coloca dentro de ella.
- **Fuente de navegador (OBS, la recomendada):** `http://127.0.0.1:24051/marcador-fantasma/`
  (la sirve el grabador). **No** la de tosu (`:24050`): ahí no está la página y sale vacía.
  Fondo transparente de verdad. Tamaño recomendado 400 × 1000, a 60 fps.
- **Ventana para stream:** ventana normal para "Captura de ventana" en OBS u otros programas,
  con fondo verde (en OBS, el filtro «Fondo croma») o negro (el filtro «Clave Luma»).
- En el stream (las dos), el marcador va **arriba, a todo el ancho y siempre expandido**: no se
  mueve con el modo de juego. Se coloca y se escala en OBS. Para verlo fuera de la partida:
  "Vista previa" en la configuración (marca el recuadro que ocupa).
- Al cerrar a mano la ventana para stream, se apaga su interruptor.

## La configuración

Para qué sirve cada opción: [`docs/interfaz.md`](../docs/interfaz.md).

Es una página (`servicios/configuracion/`, la sirve el grabador en
`http://127.0.0.1:24051/configuracion/`), la misma para Windows y Linux. Dentro del programa
aparecen además las opciones de sus ventanas y algunos botones (abrir el registro, ver un ejemplo). Los ajustes se guardan en `%APPDATA%\GhostBoard\ajustes.json` (de cada
computadora) y el ID/secreto de la API de osu! en `%APPDATA%\GhostBoard\credenciales.json`.

**Idioma:** arriba a la derecha: English, 日本語, 简体中文 o Español; por defecto, el de Windows (y si
no es ninguno de esos, inglés). Cambia la configuración, el marcador y las ventanas del programa. El
registro (`osu-mod.log`) queda siempre en español. Las traducciones están en
`servicios/textos.json`, una línea por texto; si se cambia, hay que compilar (el programa la lleva adentro).

## Si algo falla

- **Registro:** `%LOCALAPPDATA%\GhostBoard\osu-mod.log` (botón "Registro" en Avanzado → Estado). Incluye lo
  que escriben tosu y el grabador. El de la vez anterior queda como `osu-mod.anterior.log`.
- El **resumen de arriba** de la configuración dice si todo está listo o qué falta (tosu, abrir osu!).
- **Avanzado → Estado → Marcador** dice por qué se ve o no el marcador.
- **Versiones nuevas:** la configuración avisa arriba si hay una en GitHub; no instala nada sola. Se instala encima
  (o se descomprime el portable nuevo) y encuentra tus ajustes y partidas. Se apaga en Avanzado → Versiones nuevas.
- **Con lazer, "tosu no terminó de leer osu!lazer":** pasa si lazer tarda en arrancar. El programa vuelve a abrir
  tosu solo, en unos segundos. Si tosu estaba abierto aparte, ciérralo y vuelve a abrirlo con lazer ya abierto.

## Archivos

- `Programa.cs`: el arranque y la "una sola copia" (las otras copias mandan sus opciones por
  una tubería con nombre, solo de tu usuario).
- `Configuracion.cs`: la ventana padre (la página de configuración) y sus ventanas hijas.
- `CapaEncimaDelJuego.cs`: la capa encima del juego (WebView2 con DirectComposition: fondo
  transparente por píxel; `WS_EX_LAYERED | WS_EX_TRANSPARENT` para que pasen los clics).
- `VentanaDeOsu.cs`: dónde está la ventana de osu! y si tiene el foco (solo lee).
- `VentanaStream.cs`: la ventana para stream.
- `Servicios.cs`: abre tosu y el grabador (en un "trabajo" de Windows que los cierra al salir)
  y el registro.
- `Ajustes.cs`: lee los ajustes (y cambia los pocos que toca el programa).
- `Atajo.cs`: la tecla para ocultar y mostrar el marcador.
- `Textos.cs`: los textos en el idioma elegido (de `servicios/textos.json`).
- `Paquete.cs`: lo propio de la versión empaquetada y la descarga de tosu.
- `icono.ico`: el icono. Lo arma `node herramientas/icono.mjs` con
  `servicios/configuracion/icono.svg` y, para 16–24 px, `icono-chico.svg` (más simple).
- `instalador.iss` y `ChineseSimplified.isl`: el instalador y sus textos en chino (Inno Setup no los
  trae; son de github.com/kira-96/Inno-Setup-Chinese-Simplified-Translation, licencia MIT).
- `Win32.cs`: funciones de Windows (ventanas, monitores, DirectComposition).

## Probado (2026-11-30, laptop con Windows 11, sin osu! abierto)

- La capa en demo: transparente de verdad, encima de todo, los clics pasan a la ventana de
  abajo y nunca toma el foco.
- `--alternar`, `--salir` (cierra programa, grabador y WebView2 en ~1 s), segunda copia sin
  duplicar, ventana para stream (al cerrarla a mano se apaga su interruptor).
- Consumo con la demo visible y la configuración abierta (i5-1035G1): ~22 % de un núcleo y
  ~580 MB entre todo.
- **Falta:** con lazer y tosu de verdad (lazer en "borderless"), una partida, un replay y la
  importación de tus replays.

## Versión empaquetada (instalador y portable)

Para repartirla: "descargo, ejecuto y empiezo a usar". No hace falta instalar Node, .NET ni bajar
tosu a mano.

- **Armarla:** `node herramientas/empaquetar.mjs` (en esta computadora hace falta el SDK de .NET 10
  e Inno Setup 6: `winget install JRSoftware.InnoSetup`). La versión sale de `version.txt`. Deja en
  `%LOCALAPPDATA%\GhostBoard\paquete`:
  - `GhostBoard-<versión>-setup.exe` (~110 MB): se instala para tu usuario, sin permisos de
    administrador, en `%LOCALAPPDATA%\Programs\GhostBoard`, con su acceso directo y su
    desinstalador, en inglés, japonés, chino o español (el de Windows);
  - `GhostBoard-<versión>-portable.zip` (~140 MB): descomprimir y abrir `GhostBoard.exe`.
- **Qué lleva:** `GhostBoard.exe` (el programa, un solo archivo con .NET adentro),
  `importador\` (con .NET adentro), `node\node.exe` (Node.js LTS oficial), `servicios\`,
  `overlays\`, `paquete.json`, `LICENSE.txt` y los avisos de terceros, en inglés
  (`THIRD-PARTY-NOTICES.txt` y `licenses\`, que el script arma solo a partir de cada librería).
- **La primera vez** el programa baja, de su fuente oficial y comprobando su huella SHA-256
  (`Paquete.cs`); el avance sale arriba en la configuración ("Preparando (solo la primera vez)"):
  - tosu, de sus "releases" de GitHub, a la carpeta `tosu\` **del programa** (así, si mueves la
    carpeta entera, tosu va con ella). Usa siempre ese, no otro que tengas, salvo que ya haya un
    tosu abierto. Después tosu se actualiza solo. (Si la carpeta
    del programa está en OneDrive, donde tosu no arranca, lo baja a `%LOCALAPPDATA%\GhostBoard\tosu`.)
  - de ppy, en nuget.org: `osu.Game.Resources` (trae la letra Torus, que no se puede repartir) y
    `osu.Framework.NativeLibs` (BASS, gratis solo sin fines comerciales), a la carpeta
    `importador\`. Solo los usa el importador para osu! y taiko.
- **Dónde guarda** (igual el instalador y el portable): tus partidas en
  `%LOCALAPPDATA%\GhostBoard\datos` (no en la carpeta del programa: actualizar no las borra); los
  ajustes, como siempre, en `%APPDATA%\GhostBoard`.
- **Al desinstalar** pregunta si borrar también esos datos (por defecto, no). Son solo los del
  programa (ajustes, partidas guardadas, replays bajados del top, fantasmas calculados): nunca
  toca osu! ni tus replays. Sin ventanas (`/VERYSILENT`) no los borra, salvo con `/BORRARDATOS=si`.
- **Abierto desde dentro del zip** (Windows saca solo el `.exe` a una carpeta temporal): avisa
  que hay que descomprimir primero. La versión empaquetada no anota la carpeta del proyecto
  (`-p:Empaquetado=true`).
- La versión de desarrollo y la empaquetada no se abren a la vez (son "el mismo programa").
- **Sin firma digital (por ahora):** al abrirlo, Windows puede mostrar "Windows protegió tu PC" y, si el
  "Control inteligente de aplicaciones" está activo, no dejarlo abrir.
