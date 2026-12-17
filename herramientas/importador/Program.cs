// =====================================================================
//  IMPORTADOR DE REPLAYS → fantasmas para el marcador
//
//  Lee tus puntajes de lazer (de una COPIA de su base de datos), simula
//  cada replay con las reglas de lazer y guarda cómo fue el puntaje a lo
//  largo de la canción en datos/partidas/<mapa>/, igual que el grabador.
//    - mania: con el simulador propio (Simulador.cs), en milisegundos;
//    - osu! estándar, taiko y catch: con el código de lazer, sin ventana (SinVentana.cs).
//
//  Uso (desde la carpeta del proyecto):
//    dotnet herramientas/importador/bin/Release/net10.0/Importador.dll [opciones]
//      --mapa <md5>     solo ese mapa (el "checksum" que muestra tosu)
//      --max <n>        cuántos puntajes por mapa (los mejores). Por defecto 10
//      --validar        no guarda nada: solo compara la simulación con lazer
//      --lazer <dir>    carpeta de lazer (por defecto %APPDATA%\osu en Windows, ~/.local/share/osu
//                       en Linux). Si moviste sus datos, se sigue lo que dice su storage.ini
//      --salida <dir>   dónde guardar (por defecto datos/partidas del proyecto)
//      --hud <archivo>  además, guarda ahí dónde dibuja lazer su marcador (skin, escala…)
//      --solo-hud       solo eso: no importa replays
//      --en-linea <dir> también importa los replays descargados de internet que estén en
//                       <dir>/<md5>/ (los descarga el grabador: <idPuntaje>.osr + .json)
//      --forzar         vuelve a simular aunque ya estuviera importado
//      --stable <dir>   osu! STABLE (no hace falta lazer): los replays de <dir>\Data\r, juzgados como
//                       stable y con su puntaje (ScoreV1). Por ahora solo mania. Ver Stable.cs.
//                       Con --mapa <md5> (y --archivo-mapa <.osu>, si se sabe), solo ese mapa;
//                       con --validar, compara con lo que guardó stable en cada replay
//      --yo <id> --nombres <a,b>  quién eres (tu número de usuario y tus nombres, actual y
//                       anteriores): con --max-otros <n>, se importan hasta --max tuyas y
//                       hasta --max-otros de otros jugadores (si no, las --max mejores de todos)
// =====================================================================
using System.Text.Json;
using System.Text.Json.Nodes;
using Importador;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.Formats;
using osu.Game.IO;
using osu.Game.Rulesets;
using osu.Game.Rulesets.Judgements;
using osu.Game.Rulesets.Catch;
using osu.Game.Rulesets.Mania;
using osu.Game.Rulesets.Mania.Replays;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu;
using osu.Game.Rulesets.Taiko;
using osu.Game.Rulesets.Scoring;
using osu.Game.Scoring;
using osu.Game.Scoring.Legacy;

var opciones = LeerOpciones(args);
string carpetaLazer = opciones.GetValueOrDefault("lazer") ?? LectorLazer.BasePorDefecto();
string carpetaSalida = opciones.GetValueOrDefault("salida") ?? Path.Combine(BuscarRaizProyecto(), "datos", "partidas");
string? soloMapa = opciones.GetValueOrDefault("mapa");
int maximoPorMapa = int.Parse(opciones.GetValueOrDefault("max") ?? "10");
bool soloValidar = opciones.ContainsKey("validar");
bool silencioso = opciones.ContainsKey("silencioso");
bool forzar = opciones.ContainsKey("forzar");
string? carpetaEnLinea = opciones.GetValueOrDefault("en-linea");
// Rutas completas: el lazer sin ventana (SinVentana.cs) cambia la carpeta de trabajo.
carpetaLazer = Path.GetFullPath(carpetaLazer);
carpetaSalida = Path.GetFullPath(carpetaSalida);
if (carpetaEnLinea != null) carpetaEnLinea = Path.GetFullPath(carpetaEnLinea);

// Trabajo de fondo: que el sistema le dé siempre preferencia al juego.
try
{
    System.Diagnostics.Process.GetCurrentProcess().PriorityClass = System.Diagnostics.ProcessPriorityClass.Idle;
}
catch
{
    // sin permiso para cambiarla: sigue igual
}

// Para las pruebas: una base de lazer "del futuro" (pruebas/importador.test.mjs).  --crear-base-del-futuro <carpeta>
if (opciones.GetValueOrDefault("crear-base-del-futuro") is string carpetaFuturo)
{
    LectorLazer.CrearBaseDelFuturo(Path.GetFullPath(carpetaFuturo));
    return;
}

// Prueba sin lazer instalado: dónde pondría lazer su marcador con un skin al estilo de stable que
// está en una carpeta (alto del combo y posición de fábrica de cada modo).  --probar-skin <carpeta>
if (opciones.GetValueOrDefault("probar-skin") is string probarSkin)
{
    Console.WriteLine(JsonSerializer.Serialize(DisenoHud.ProbarSkin(Path.GetFullPath(probarSkin))));
    return;
}

// Prueba sin lazer instalado: simular un replay suelto sobre su mapa y mostrar el resultado
// (no guarda nada).  --probar-mapa <archivo.osu> --probar-replay <archivo.osr>
if (opciones.GetValueOrDefault("probar-mapa") is string probarMapa && opciones.GetValueOrDefault("probar-replay") is string probarReplay)
{
    probarMapa = Path.GetFullPath(probarMapa);
    probarReplay = Path.GetFullPath(probarReplay);
    void Mostrar(ResultadoSimulacion r, Score replay)
    {
        var final = r.Muestras.Count > 0 ? r.Muestras[^1] : [0, 0, 100, 0, 0, 0];
        Console.WriteLine($"{replay.ScoreInfo.Ruleset.ShortName} · {replay.ScoreInfo.User.Username} · mods {string.Join("", r.Mods.Select(m => m.Acronym))}");
        Console.WriteLine($"simulado: {r.PuntajeSimulado} · precisión {final[2]}% · combo máx. {final[4]} · {r.Muestras.Count} muestras");
        Console.WriteLine($"guardado en el replay: {replay.ScoreInfo.TotalScore} (stable: ScoreV1) · juicios {string.Join(" ", r.Conteo.OrderBy(k => k.Key).Select(k => $"{k.Key} {k.Value}"))}");
    }
    int modoReplay;
    using (var flujo = File.OpenRead(probarReplay)) modoReplay = flujo.ReadByte();
    if (modoReplay == 3)
    {
        var (resultado, replay) = Procesar(probarMapa, probarReplay, null);
        Mostrar(resultado, replay);
    }
    else LazerSinVentana.Reproducir([new ReplayPendiente(probarMapa, probarReplay, null, Mostrar, e => Console.WriteLine($"✘ error: {e.Message}"))]);
    return;
}

// Diagnóstico de catch (no guarda nada): --diagnostico-catch <archivo.osu> --replays <carpeta>
if (opciones.GetValueOrDefault("diagnostico-catch") is string diagnosticoMapa && opciones.GetValueOrDefault("replays") is string diagnosticoReplays)
{
    SimuladorCatch.Diagnostico(Path.GetFullPath(diagnosticoMapa), Path.GetFullPath(diagnosticoReplays));
    return;
}

// osu! stable (no hace falta lazer): --stable <carpeta de osu!> [--mapa <md5>] [--archivo-mapa <.osu>] [--validar]
if (opciones.GetValueOrDefault("stable") is string carpetaStable)
{
    string? archivoMapa = opciones.GetValueOrDefault("archivo-mapa") is string a ? Path.GetFullPath(a) : null;
    ImportadorStable.Ejecutar(Path.GetFullPath(carpetaStable), soloMapa, archivoMapa, carpetaSalida, soloValidar, silencioso, forzar, carpetaEnLinea);
    return;
}

LectorLazer lector;
try
{
    lector = new LectorLazer(carpetaLazer);
}
catch (LectorLazer.BaseIlegible error)
{
    // El grabador busca esta línea (servicios/grabador.mjs) para decirlo en la configuración.
    Console.Error.WriteLine($"LAZER_ILEGIBLE {error.Clave}: {error.Message}");
    Environment.Exit(3);
    return;
}
using var _lector = lector;
if (lector.LeidaSinEstarAlDia)
{
    // Funciona, pero conviene actualizar las librerías de lazer (el grabador lo anota en el registro).
    Console.Error.WriteLine("LAZER_ADAPTADA: la base de datos de lazer es de una versión más nueva que las librerías del importador; "
                            + "se leyó adaptando una copia. Conviene actualizar las librerías de lazer en Importador.csproj");
}

// Dónde dibuja lazer su marcador (para que el fantasma salga en el mismo lugar y tamaño).
string? archivoHud = opciones.GetValueOrDefault("hud") is string h ? Path.GetFullPath(h) : null;
if (archivoHud != null || opciones.ContainsKey("solo-hud"))
{
    string hud = JsonSerializer.Serialize(DisenoHud.Leer(lector), new JsonSerializerOptions { WriteIndented = true });
    if (archivoHud != null)
    {
        // Escribir aparte y luego reemplazar: así el grabador nunca lee un archivo a medias.
        File.WriteAllText(archivoHud + ".tmp", hud);
        File.Move(archivoHud + ".tmp", archivoHud, overwrite: true);
    }
    else Console.WriteLine(hud);
    if (opciones.ContainsKey("solo-hud")) return;
}

var puntajes = lector.Puntajes(soloMapa);
// Tuyas y de otros jugadores, cada grupo con su límite: así un top lleno de replays
// descargados no deja fuera tus partidas. Las de stable solo guardan el nombre (id 1 =
// desconocido en lazer): se reconocen por tus nombres.
int yo = int.TryParse(opciones.GetValueOrDefault("yo"), out int id) ? id : 0;
var misNombres = (opciones.GetValueOrDefault("nombres") ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
                                                              .Select(n => n.ToLowerInvariant()).ToHashSet();
int maximoOtros = int.TryParse(opciones.GetValueOrDefault("max-otros"), out int mo) ? mo : -1;
bool EsMio(ScoreInfo p) => p.RealmUser.OnlineID > 1 && yo > 0
    ? p.RealmUser.OnlineID == yo
    : misNombres.Contains((p.RealmUser.Username ?? "").Trim().ToLowerInvariant());
// Por mapa y modo: un mapa de osu! se puede jugar en los 4 modos (cada uno con su tabla).
var elegidos = puntajes.GroupBy(p => (p.BeatmapInfo!.MD5Hash, p.Ruleset.ShortName))
                       .SelectMany(g => maximoOtros < 0
                           ? g.OrderByDescending(p => p.TotalScore).Take(maximoPorMapa)
                           : g.Where(EsMio).OrderByDescending(p => p.TotalScore).Take(maximoPorMapa)
                              .Concat(g.Where(p => !EsMio(p)).OrderByDescending(p => p.TotalScore).Take(maximoOtros)))
                       .ToList();
Console.WriteLine($"Puntajes: {puntajes.Count} · a procesar: {elegidos.Count} (máx. {maximoPorMapa} por mapa)");

int correctos = 0, aproximados = 0, fallidos = 0, yaEstaban = 0;
var diferencias = new List<double>();
// Los que no son de mania se reproducen al final, todos juntos, en el lazer sin ventana.
var sinVentana = new List<ReplayPendiente>();

void Informar(ScoreInfo puntaje, ResultadoSimulacion resultado)
{
    double diferencia = Math.Abs(resultado.PuntajeSimulado - puntaje.TotalScore) / Math.Max(1.0, puntaje.TotalScore) * 100;
    diferencias.Add(diferencia);
    if (resultado.PuntajeSimulado == puntaje.TotalScore) correctos++;
    else aproximados++;

    string marca = resultado.PuntajeSimulado == puntaje.TotalScore ? "✔" : $"≈ {diferencia:F3}%";
    if (!silencioso) Console.WriteLine($"{marca,-10} {puntaje.Date:yyyy-MM-dd} {puntaje.Ruleset.ShortName,-6} {(puntaje.IsLegacyScore ? "stable" : "lazer "),-6} real {puntaje.TotalScore,8} · simulado {resultado.PuntajeSimulado,8} · {Comparar.Juicios(puntaje, resultado.Conteo)} · {Recortar(puntaje.BeatmapInfo!.Metadata.Title, 24)} [{Recortar(puntaje.BeatmapInfo.DifficultyName, 14)}]");

    if (!soloValidar) Guardar(puntaje, resultado);
}

void Fallo(string que, Exception error)
{
    fallidos++;
    Console.WriteLine($"✘ error   {que}: {error.Message}");
}

foreach (var puntaje in elegidos)
{
    // Lo ya importado no se vuelve a simular (con 50 por mapa sería lento).
    string archivo = Path.Combine(carpetaSalida, puntaje.BeatmapInfo!.MD5Hash, $"local-{puntaje.ID:N}.json");
    if (!soloValidar && !forzar && File.Exists(archivo))
    {
        yaEstaban++;
        AgregarMultiplicador(archivo, puntaje);
        continue;
    }
    try
    {
        string rutaMapa = lector.RutaMapa(puntaje) ?? throw new Exception("sin archivo de mapa");
        string rutaReplay = lector.RutaReplay(puntaje) ?? throw new Exception("sin replay");
        string que = $"{puntaje.Date:yyyy-MM-dd} {Recortar(puntaje.BeatmapInfo?.Metadata.Title ?? "?", 30)}";
        if (puntaje.Ruleset.OnlineID == 3) Informar(puntaje, Procesar(rutaMapa, rutaReplay, puntaje.Mods).Item1);
        else sinVentana.Add(new ReplayPendiente(rutaMapa, rutaReplay, puntaje.Mods, (r, _) => Informar(puntaje, r), e => Fallo(que, e)));
    }
    catch (Exception error)
    {
        Fallo($"{puntaje.Date:yyyy-MM-dd} {Recortar(puntaje.BeatmapInfo?.Metadata.Title ?? "?", 30)}", error);
    }
}

// Replays descargados de internet (la tabla en línea del mapa).
int enLinea = 0;
if (carpetaEnLinea != null && Directory.Exists(carpetaEnLinea))
{
    var carpetas = soloMapa != null ? [Path.Combine(carpetaEnLinea, soloMapa)] : Directory.GetDirectories(carpetaEnLinea);
    foreach (string carpetaMapa in carpetas.Where(Directory.Exists))
    {
        string md5 = Path.GetFileName(carpetaMapa);
        foreach (string osr in Directory.GetFiles(carpetaMapa, "*.osr"))
        {
            string idPuntaje = Path.GetFileNameWithoutExtension(osr);
            string archivo = Path.Combine(carpetaSalida, md5, $"enlinea-{idPuntaje}.json");
            if (!forzar && File.Exists(archivo)) continue;
            try
            {
                var mapa = lector.Mapa(md5) ?? throw new Exception("ese mapa no está en lazer");
                var datosApi = JsonNode.Parse(File.ReadAllText(Path.ChangeExtension(osr, ".json")));
                void Terminar(ResultadoSimulacion resultado, Score replay)
                {
                    if (!soloValidar) GuardarEnLinea(md5, mapa, idPuntaje, datosApi, replay, resultado);
                    enLinea++;
                    long api = datosApi?["total_score"] is JsonValue v && v.TryGetValue(out long n) ? n : 0;
                    if (!silencioso) Console.WriteLine($"en línea  {replay.ScoreInfo.Ruleset.ShortName,-6} {replay.ScoreInfo.User.Username,-14} simulado {resultado.PuntajeSimulado,8} · osu! {api,8} ({(resultado.PuntajeSimulado - api) * 100.0 / Math.Max(1, api):+0.000;-0.000}%) · {Recortar(mapa.Titulo, 30)}");
                    if (soloValidar)
                    {
                        // Juicios simulados contra los que da osu! (para buscar diferencias).
                        string Nombre(HitResult r) => string.Concat(r.ToString().Select((c, i) => i > 0 && char.IsUpper(c) ? "_" + char.ToLower(c) : char.ToLower(c).ToString()));
                        var api2 = datosApi?["statistics"]?.AsObject();
                        var partes = resultado.Conteo.OrderBy(k => k.Key).Select(k => $"{Nombre(k.Key)} {k.Value}/{api2?[Nombre(k.Key)]?.ToString() ?? "-"}");
                        Console.WriteLine($"          mods {string.Join("", resultado.Mods.Select(m => m.Acronym + (m.SettingDescription.Any() ? "(" + string.Join(";", m.SettingDescription.Select(d => d.setting + "=" + d.value)) + ")" : "")))} · osu! {string.Join("", datosApi?["mods"]?.AsArray().Select(m => m?["acronym"]?.ToString()) ?? [])} · {string.Join(" ", partes)}");
                    }
                }
                // El modo del replay es el primer byte del .osr (0 estándar, 1 taiko, 2 catch, 3 mania).
                int modo;
                using (var flujo = File.OpenRead(osr)) modo = flujo.ReadByte();
                if (modo == 3)
                {
                    var (resultado, replay) = Procesar(mapa.Ruta, osr, null);
                    Terminar(resultado, replay);
                }
                else sinVentana.Add(new ReplayPendiente(mapa.Ruta, osr, null, Terminar, e => Fallo($"en línea {idPuntaje}", e)));
            }
            catch (Exception error)
            {
                Fallo($"en línea {idPuntaje}", error);
            }
        }
    }
}

// Estándar, taiko y catch: todos juntos en un solo lazer sin ventana (arrancarlo tarda ~1 s).
if (sinVentana.Count > 0)
{
    // (El grabador lee esta línea: desde aquí ya puede entregar las partidas que hay.)
    Console.WriteLine($"Reproduciendo {sinVentana.Count} replays de otros modos en lazer sin ventana…");
    LazerSinVentana.Reproducir(sinVentana);
}

Console.WriteLine();
Console.WriteLine($"Ya importados antes: {yaEstaban} · replays en línea nuevos: {enLinea}");
Console.WriteLine($"Exactos: {correctos} · aproximados: {aproximados} · con error: {fallidos}");
if (diferencias.Count > 0)
    Console.WriteLine($"Diferencia con lazer: promedio {diferencias.Average():F3}% · máxima {diferencias.Max():F3}%");

// ---------------------------------------------------------------------

// Simula un replay sobre su mapa. Sin `mods`, usa los que trae el replay (los sueltos).
(ResultadoSimulacion, Score) Procesar(string rutaMapa, string rutaReplay, IReadOnlyList<Mod>? mods)
{
    if (!File.Exists(rutaMapa) || !File.Exists(rutaReplay)) throw new Exception("falta el archivo del mapa o del replay");

    // 1) El mapa y el replay (las teclas).
    Beatmap mapa;
    using (var flujo = File.OpenRead(rutaMapa))
    using (var lineas = new LineBufferedReader(flujo))
        mapa = new LegacyBeatmapDecoder().Decode(lineas);
    var trabajo = new FlatWorkingBeatmap(mapa);
    Score replay;
    using (var flujo = File.OpenRead(rutaReplay))
        replay = new DecodificadorReplay(trabajo).Parse(flujo);
    if (replay.ScoreInfo.Ruleset.OnlineID != 3) throw new Exception("no es un replay de mania");
    var cuadros = replay.Replay.Frames.OfType<ManiaReplayFrame>().ToList();

    // 2) El mapa tal como se juega con los mods de ese puntaje.
    var mania = new ManiaRuleset();
    mods ??= replay.ScoreInfo.Mods;
    var jugable = trabajo.GetPlayableBeatmap(mania.RulesetInfo, mods);

    // 3) Juzgar cada nota y calcular el puntaje con el código de puntaje de lazer.
    var juicios = Simulador.Simular(jugable, cuadros);
    var procesador = mania.CreateScoreProcessor();
    procesador.Mods.Value = mods;
    procesador.ApplyBeatmap(jugable);

    // La curva: ver Curva. (Los juicios internos de las notas largas — IgnoreHit, ComboBreak… —
    // no suman, pero sí cambian el combo.)
    var curva = new Curva();
    foreach (var juicio in juicios)
    {
        procesador.ApplyResult(new JudgementResult(juicio.Objeto, juicio.Objeto.Judgement) { Type = juicio.Resultado });
        curva.Agregar(juicio.Tiempo, juicio.Resultado, procesador);
    }
    var muestras = curva.Muestras;

    // Conteo de juicios (Perfect, Great…) para comparar con lo que guardó lazer.
    var conteo = juicios.GroupBy(j => j.Resultado).ToDictionary(g => g.Key, g => g.Count());
    return (new ResultadoSimulacion(procesador.TotalScore.Value, muestras, mods, conteo), replay);
}

// El multiplicador de puntaje de unos mods, con la misma cuenta que lazer (en mania,
// ManiaScoreMultiplierCalculator: HT 0.75x = 0.3, EZ = 0.5, DT = 1…; varios se multiplican;
// cada modo tiene el suyo). Con el puntaje, para los casos que dependen de él (CL en puntajes
// viejos, mods de teclas).
static double Multiplicador(int modo, IReadOnlyList<Mod> mods, IBeatmapDifficultyInfo dificultad, ScoreInfo? puntaje) =>
    Math.Round(DecodificadorReplay.Modo(modo).CreateScoreMultiplierCalculator(new ScoreMultiplierContext(dificultad, puntaje)).CalculateFor(mods), 4);

// Los importados antes del 2026-11-30 no traen el multiplicador: se agrega sin volver a simular.
void AgregarMultiplicador(string archivo, ScoreInfo puntaje)
{
    try
    {
        var nodo = JsonNode.Parse(File.ReadAllText(archivo));
        if (nodo?["mods"] is not JsonObject mods || mods.ContainsKey("multiplicador")) return;
        mods["multiplicador"] = Multiplicador(puntaje.Ruleset.OnlineID, puntaje.Mods, puntaje.BeatmapInfo!.Difficulty, puntaje);
        File.WriteAllText(archivo + ".tmp", nodo.ToJsonString());
        File.Move(archivo + ".tmp", archivo, overwrite: true); // el grabador nunca lee uno a medias
    }
    catch (Exception error)
    {
        Console.WriteLine($"✘ no se pudo agregar el multiplicador a {Path.GetFileName(archivo)}: {error.Message}");
    }
}

// Un replay de la tabla en línea. Jugador, fecha y resultado vienen de la API de osu!
// (lo que guardó el grabador junto al .osr): son los números que muestra esa tabla.
void GuardarEnLinea(string md5, MapaLocal mapa, string idPuntaje, JsonNode? api, Score replay, ResultadoSimulacion r)
{
    string carpeta = Path.Combine(carpetaSalida, md5);
    Directory.CreateDirectory(carpeta);
    double velocidad = 1;
    foreach (var mod in r.Mods.OfType<IApplicableToRate>()) velocidad = mod.ApplyToRate(0, velocidad);
    long Entero(string campo) => api?[campo] is JsonValue v && v.TryGetValue(out long n) ? n : 0;
    long total = Entero("total_score") > 0 ? Entero("total_score") : Entero("score");
    double precision = api?["accuracy"] is JsonValue a && a.TryGetValue(out double p) ? Math.Round(p * 10000) / 100 : 0;
    string fecha = api?["ended_at"]?.ToString() ?? api?["created_at"]?.ToString() ?? replay.ScoreInfo.Date.UtcDateTime.ToString("o");

    var partida = new Dictionary<string, object?>
    {
        ["version"] = Curva.Version,
        ["id"] = "enlinea-" + idPuntaje,
        ["origen"] = "replay-en-linea",
        ["cliente"] = "lazer",
        ["modo"] = replay.ScoreInfo.Ruleset.ShortName, // osu, taiko, fruits o mania (como tosu)
        ["checksum"] = md5,
        ["mapa"] = new { id = mapa.IdEnLinea, artista = mapa.Artista, titulo = mapa.Titulo, dificultad = mapa.Dificultad },
        ["jugador"] = new { id = Entero("user_id"), nombre = api?["user"]?["username"]?.ToString() ?? replay.ScoreInfo.User.Username },
        ["fecha"] = fecha,
        ["mods"] = new
        {
            nombre = string.Join("", r.Mods.Select(m => m.Acronym)),
            velocidad,
            multiplicador = Multiplicador(replay.ScoreInfo.Ruleset.OnlineID, r.Mods, replay.ScoreInfo.BeatmapInfo?.Difficulty ?? new BeatmapDifficulty(), replay.ScoreInfo),
        },
        ["fallo"] = false,
        ["final"] = new { puntaje = r.PuntajeSimulado, precision = r.Muestras.Count > 0 ? r.Muestras[^1][2] : 100, comboMaximo = r.Muestras.Count > 0 ? (int)r.Muestras[^1][4] : 0 },
        // Lo que muestra la tabla en línea (así el orden final coincide con ella).
        ["lazer"] = total > 0 ? new { puntaje = total, precision, comboMaximo = (int)Entero("max_combo"), deStable = false } : null,
        ["muestras"] = r.Muestras,
    };
    EscribirEntero(Path.Combine(carpeta, $"enlinea-{idPuntaje}.json"), JsonSerializer.Serialize(partida));
    Console.WriteLine($"guardada enlinea-{idPuntaje}"); // el grabador avisa a la página: entra ya
}

void Guardar(ScoreInfo puntaje, ResultadoSimulacion r)
{
    var info = puntaje.BeatmapInfo!;
    string md5 = info.MD5Hash;
    string carpeta = Path.Combine(carpetaSalida, md5);
    Directory.CreateDirectory(carpeta);

    double velocidad = 1;
    foreach (var mod in r.Mods.OfType<IApplicableToRate>()) velocidad = mod.ApplyToRate(0, velocidad);

    var partida = new Dictionary<string, object?>
    {
        ["version"] = Curva.Version, // ver Curva
        ["id"] = "local-" + puntaje.ID.ToString("N")[..12],
        ["origen"] = "replay-local",
        ["cliente"] = "lazer",
        ["modo"] = puntaje.Ruleset.ShortName, // osu, taiko, fruits o mania (como tosu)
        ["checksum"] = md5,
        ["mapa"] = new { id = info.OnlineID, artista = info.Metadata.Artist, titulo = info.Metadata.Title, dificultad = info.DifficultyName },
        // id 1 = "usuario desconocido" en lazer (APIUser.Id por defecto): las partidas de stable
        // solo guardan el nombre. Se guarda como 0 (sin avatar).
        ["jugador"] = new { id = puntaje.RealmUser.OnlineID > 1 ? puntaje.RealmUser.OnlineID : 0, nombre = puntaje.RealmUser.Username },
        ["fecha"] = puntaje.Date.UtcDateTime.ToString("o"),
        ["mods"] = new { nombre = string.Join("", r.Mods.Select(m => m.Acronym)), velocidad, multiplicador = Multiplicador(puntaje.Ruleset.OnlineID, r.Mods, info.Difficulty, puntaje) },
        ["fallo"] = false,
        // El final es el de la simulación: es lo que lazer calcula al reproducir el replay, en la
        // misma escala que tu puntaje en vivo. (En partidas de stable, el puntaje que muestra
        // lazer en su tabla es una conversión del de stable y puede diferir un poco.)
        ["final"] = new { puntaje = r.PuntajeSimulado, precision = r.Muestras.Count > 0 ? r.Muestras[^1][2] : 100, comboMaximo = r.Muestras.Count > 0 ? (int)r.Muestras[^1][4] : 0 },
        ["lazer"] = new { puntaje = puntaje.TotalScore, precision = Math.Round(puntaje.Accuracy * 10000) / 100, comboMaximo = puntaje.MaxCombo, deStable = puntaje.IsLegacyScore },
        ["muestras"] = r.Muestras,
    };
    EscribirEntero(Path.Combine(carpeta, $"local-{puntaje.ID:N}.json"), JsonSerializer.Serialize(partida));
    Console.WriteLine($"guardada local-{puntaje.ID:N}"); // el grabador avisa a la página: entra ya
}

// Escribir aparte y luego reemplazar. Si el importador se corta a mitad (en Windows, al cerrar el
// programa se cierra también él), no queda un archivo a medias que después se tome por importado.
static void EscribirEntero(string archivo, string texto)
{
    File.WriteAllText(archivo + ".tmp", texto);
    File.Move(archivo + ".tmp", archivo, overwrite: true);
}

static Dictionary<string, string?> LeerOpciones(string[] args)
{
    var opciones = new Dictionary<string, string?>();
    for (int i = 0; i < args.Length; i++)
    {
        if (!args[i].StartsWith("--")) continue;
        string nombre = args[i][2..];
        string? valor = i + 1 < args.Length && !args[i + 1].StartsWith("--") ? args[++i] : null;
        opciones[nombre] = valor;
    }
    return opciones;
}

// La carpeta del proyecto: la primera hacia arriba que tenga servicios/grabador.mjs. (Antes se buscaba
// CLAUDE.md, que no se publica: en una copia bajada de GitHub no se encontraba.)
static string BuscarRaizProyecto()
{
    var carpeta = new DirectoryInfo(AppContext.BaseDirectory);
    while (carpeta != null && !File.Exists(Path.Combine(carpeta.FullName, "servicios", "grabador.mjs"))) carpeta = carpeta.Parent;
    return carpeta?.FullName ?? Directory.GetCurrentDirectory();
}

static string Recortar(string texto, int largo) => texto.Length <= largo ? texto : texto[..(largo - 1)] + "…";

/// <summary>
/// Cómo fue el puntaje a lo largo de la canción: una muestra por cada juicio "básico" (Perfect,
/// Great, Good, Ok, Meh, Miss), los mismos que cuenta tosu en play.hits. Así el marcador compara
/// "después de N juicios" sin depender del retraso de tosu.
///
/// Los demás juicios (ticks y finales de slider, droplets, redobles, partes de notas largas)
/// cambian el puntaje o el combo pero no cuentan como nota: se suman a la muestra anterior, que
/// guarda cómo quedó todo JUSTO DESPUÉS de la nota N y JUSTO ANTES de la N+1. En vivo, con N
/// notas, estás en algún punto entre los dos (según cuántos ticks llevas). Antes solo se guardaba
/// el segundo, y el replay que estabas viendo iba hasta un slider por delante de ti (visto el
/// 2026-11-30 en Waking Shadows: 118x contra tu 117x).
///
/// Muestra (versión 3): [ms de la canción, puntaje, precisión, combo actual, combo máximo,
/// juicios básicos, puntaje al llegar a esa nota, combo actual al llegar, combo máximo al llegar].
/// Los 5 primeros valores son el final del tramo (como en la versión 2).
/// </summary>
class Curva
{
    public const int Version = 3;
    public readonly List<double[]> Muestras = new();
    int basicos;

    public void Agregar(double tiempo, HitResult resultado, ScoreProcessor p)
    {
        bool esNota = resultado.IsBasic();
        if (esNota) basicos++;
        double puntaje = p.TotalScore.Value, combo = p.Combo.Value, maximo = p.HighestCombo.Value;
        double precision = Math.Round(p.Accuracy.Value * 10000) / 100;
        if (!esNota && Muestras.Count > 0)
        {
            // Un tick: cambia el final del tramo, no el comienzo.
            var anterior = Muestras[^1];
            Muestras[^1] = [Math.Round(tiempo), puntaje, precision, combo, maximo, basicos, anterior[6], anterior[7], anterior[8]];
        }
        else Muestras.Add([Math.Round(tiempo), puntaje, precision, combo, maximo, basicos, puntaje, combo, maximo]);
    }
}

// Secuencia: cada juicio, en orden, con el tipo de objeto juzgado ("HitCircle", "SliderTick"…): la
// usa stable para calcular su ScoreV1 (ver Stable.cs y ScoreV1.cs).
record ResultadoSimulacion(long PuntajeSimulado, List<double[]> Muestras, IReadOnlyList<Mod> Mods, Dictionary<HitResult, int> Conteo,
                           List<(double Tiempo, HitResult Resultado, string Objeto)>? Secuencia = null);

static class Comparar
{
    static readonly HitResult[] tipos = [HitResult.Perfect, HitResult.Great, HitResult.Good, HitResult.Ok, HitResult.Meh, HitResult.Miss];

    // "320:+2 300:-2" → diferencias entre lo simulado y lo guardado (vacío si coinciden).
    public static string Juicios(ScoreInfo puntaje, Dictionary<HitResult, int> simulado)
    {
        var partes = new List<string>();
        foreach (var tipo in tipos)
        {
            int real = puntaje.Statistics.GetValueOrDefault(tipo);
            int sim = simulado.GetValueOrDefault(tipo);
            if (real != sim) partes.Add($"{tipo}:{sim - real:+0;-0}");
        }
        return partes.Count == 0 ? "juicios idénticos" : "juicios: " + string.Join(" ", partes);
    }
}

/// <summary>Lee un replay (.osr) usando el decodificador de lazer, con el mapa ya cargado.</summary>
class DecodificadorReplay(WorkingBeatmap mapa) : LegacyScoreDecoder
{
    public static Ruleset Modo(int id) => id switch
    {
        0 => new OsuRuleset(),
        1 => new TaikoRuleset(),
        2 => new CatchRuleset(),
        3 => new ManiaRuleset(),
        _ => throw new NotSupportedException($"modo de juego {id} no soportado"),
    };

    protected override Ruleset GetRuleset(int id) => Modo(id);

    protected override WorkingBeatmap GetBeatmap(string md5Hash) => mapa;
}
