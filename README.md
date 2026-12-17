<p align="center">
  <img src="servicios/configuracion/icono.svg" width="128" alt="GhostBoard icon">
</p>

<h1 align="center">GhostBoard for osu!</h1>

<p align="center">
  <b>Race your past self and the map's top players, live, note by note.</b><br>
  A ghost leaderboard for osu!stable and osu!lazer, in all four modes.
</p>

<p align="center">
  <a href="https://github.com/Shirtep/GhostBoard/releases/latest"><img src="https://img.shields.io/github/v/release/Shirtep/GhostBoard?style=for-the-badge&label=Download&color=7a1624" alt="Download"></a>
  <a href="https://ko-fi.com/shirtep"><img src="https://img.shields.io/badge/Ko--fi-Support%20GhostBoard-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support GhostBoard on Ko-fi"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/osu!-stable%20%7C%20lazer-FF66AA" alt="osu!stable and osu!lazer">
  <img src="https://img.shields.io/github/license/Shirtep/GhostBoard?color=blue" alt="MIT license">
</p>

<p align="center">
  <img src="docs/imagenes/marcador-osu.jpg" alt="GhostBoard over a replay in osu!lazer" width="100%">
  <br>
  <sub>Watching mrekk's replay in osu!lazer. The orange row is him, live; the others are the map's top plays, each one
  shown where it was at the same note.</sub>
</p>

## ✨ Features

- 👻 **Ghosts of your own plays:** your local scores in lazer, your replays in stable, and every play GhostBoard
  records while you play.
- 🏆 **The map's top players** *(optional)*: downloads the best replays of the map from osu! so you can race them.
- 🎯 **A fair race:** every ghost is replayed note by note, so you see where it was at the same moment, not just its
  final score. At the end, each one shows the same score as the game's own leaderboard.
- 🖥️ **Over the game,** in the style of lazer's leaderboard, or stable's if you play stable. It follows your lazer
  skin's layout, or goes where you put it.
- 🎥 **Ready for streaming:** an OBS browser source with a real transparent background, or a window for capture.
- 🎬 **Replays too:** watch any replay and see how it compares.
- 🤝 **Steps aside in multiplayer,** where the game already has its own leaderboard (optional).
- 🌐 **English, 日本語, 简体中文 and Español.**

## 🛡️ It never touches the game

GhostBoard does not modify, inject into or write to osu!, and it never sends keys or clicks. You play with the official,
unmodified client, so your scores submit as usual.

- Live data comes from [tosu](https://github.com/tosuapp/tosu), a widely used program for stream overlays that reads
  the game's memory without changing it. GhostBoard does **not** use tosu's in-game overlay (that one does inject into
  the game).
- Your scores, replays and skin layout are only read: the game's databases, from a copy. Nothing is ever written to
  the game's folders.

## 🚀 Getting started (Windows 10 / 11)

1. **Download** the installer or the portable zip from
   [Releases](https://github.com/Shirtep/GhostBoard/releases/latest).
2. **Open GhostBoard.** The first time, it downloads what it can't include:
   - tosu, from its GitHub releases;
   - two packages published by ppy on nuget.org, the Torus font and the BASS audio library, which can't be
     redistributed. The replay simulator uses them.
3. **Play.** GhostBoard detects stable or lazer on its own, and the settings explain every option.

Closing the settings window closes everything GhostBoard opened.

> **“Windows protected your PC”:** GhostBoard isn't code-signed, so Windows may warn you the first time you open it.
> Click **More info**, then **Run anyway**. With the portable version you can avoid it: before extracting the zip,
> right-click it → **Properties** → check **Unblock**.

### Racing the map's top players

Turn on **Compete with the beatmap's top scores** (in **Online ranking**). It needs a free osu! API key, which takes a
minute to create; the settings walk you through it. The key is kept only on your computer and is never shown again, in
case you're streaming.

### Streaming with OBS

Add a **Browser** source with `http://127.0.0.1:24051/marcador-fantasma/` (400 × 1000, 60 fps). The **Stream** tab of
the settings has everything else.

## ❓ FAQ

**Can I get banned for using it?**
GhostBoard only reads: it never modifies the game, injects into it or plays for you, and tosu is used by many streamers
for their overlays. Still, it's a third-party tool: use it at your own discretion.

**Does it work in fullscreen?**
Tested on Windows 11 in fullscreen, windowed and borderless. If it doesn't show up over the game on your system, try
borderless; for streaming, the OBS browser source always works.

**Why does it need tosu?**
osu! doesn't share live play data with other programs. tosu reads it and passes it on, without touching the game.

**Where are my plays stored?**
On your computer, in `%LOCALAPPDATA%\GhostBoard`. Updating or uninstalling doesn't delete them.

## 🔌 What it connects to

- **tosu**, on your own computer.
- **GitHub:** to download tosu and to check for a new GhostBoard version (at most every 12 hours). It only shows a
  notice and never installs anything; you can turn it off.
- **nuget.org:** the first time, the two ppy packages above.
- **a.ppy.sh:** the players' profile pictures.
- **osu.ppy.sh:** only with the online ranking turned on, using **your own** API key.

No analytics, no accounts. Nothing about you is sent anywhere.

## 🐧 Linux (experimental)

The Linux version (Python + GTK4, for Wayland desktops) is source code for people comfortable setting things up by
hand: there's no installer, tosu has to be downloaded manually, and the replay importer has to be built with the .NET
SDK. See [`ventana/LEEME.md`](ventana/LEEME.md) (in Spanish).

## 🛠️ Building from source

| Part | Where | Built with |
|---|---|---|
| Replay importer | `herramientas/importador` | C#, .NET 10 |
| Windows program | `ventana-windows` | C#, WinForms + WebView2 |
| Leaderboard and settings | `overlays`, `servicios` | HTML, CSS and JavaScript; Node.js with no dependencies |
| Installer and portable zip | `node herramientas/empaquetar.mjs` | .NET 10 SDK and Inno Setup 6 |

Tests: `node --test pruebas/`. The code and its comments are in Spanish.

## ❤️ Support

GhostBoard is free. If it makes your practice more fun, you can buy me a coffee:

<a href="https://ko-fi.com/shirtep"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support GhostBoard on Ko-fi"></a>

## 📄 License

[MIT](LICENSE). Some included files have their own license: the Figtree font
([SIL Open Font License](overlays/marcador-fantasma/fuentes/OFL.txt)) and the installer's Simplified Chinese translation
(MIT). The Windows package lists everything it includes in `THIRD-PARTY-NOTICES.txt`.

GhostBoard is a fan-made project, not affiliated with or endorsed by ppy. "osu!" is a trademark of ppy Pty Ltd.
