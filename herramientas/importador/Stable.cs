using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.Formats;
using osu.Game.IO;
using osu.Game.Rulesets.Catch;
using osu.Game.Rulesets.Catch.Replays;
using osu.Game.Rulesets.Mania;
using osu.Game.Rulesets.Mania.Beatmaps;
using osu.Game.Rulesets.Mania.Mods;
using osu.Game.Rulesets.Mania.Replays;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Scoring;
using osu.Game.Rulesets.Scoring.Legacy;
using osu.Game.Rulesets.Taiko;
using osu.Game.Rulesets.Taiko.Objects;
using osu.Game.Rulesets.Taiko.Replays;
using osu.Game.Scoring;

namespace Importador;

/// <summary>
/// Fantasmas de osu! STABLE: lee (sin tocarlos) los replays de stable (Data\r) y el mapa (.osu de
/// Songs), juzga cada replay como stable y guarda la curva con el puntaje de stable (ScoreV1), con
/// cliente "stable": el marcador solo los compara con partidas de stable.
///   - mania: <see cref="SimuladorStable"/> (reglas de stable: una nota larga = un juicio);
///   - catch: el lazer sin ventana (SinVentana.cs, con el mod Classic) y <see cref="ScoreV1.Catch"/>.
///   - osu! y taiko: todavía no.
///
/// No hace falta lazer: solo la carpeta de stable.
///   --stable <carpeta de osu!> --mapa <md5> [--archivo-mapa <.osu>]   importar los de un mapa
///   --stable <carpeta de osu!> --validar                              comparar con lo guardado
/// </summary>
static class ImportadorStable
{
    public static void Ejecutar(string carpetaOsu, string? soloMapa, string? archivoMapa, string carpetaSalida, bool validar, bool silencioso, bool forzar,
                                string? carpetaEnLinea = null)
    {
        string dataR = Path.Combine(carpetaOsu, "Data", "r");
        if (!Directory.Exists(dataR)) throw new DirectoryNotFoundException($"no hay replays de stable en {dataR}");

        // Los replays de ese mapa: el md5 del mapa está en la cabecera de cada .osr. (stable los
        // nombra "<md5>-<fecha>.osr", pero puede haber otros, copiados a mano.)
        var replays = Directory.GetFiles(dataR, "*.osr")
            .Select(ruta => (ruta, cabecera: Cabecera.Leer(ruta)))
            .Where(r => r.cabecera != null && (soloMapa == null || r.cabecera.Md5Mapa == soloMapa))
            .ToList();

        // Y los del top en línea de ese mapa que bajó el grabador (<en-linea>/<md5>/<idPuntaje>.osr),
        // solo los hechos por stable (con su ScoreV1). Su número de usuario (para la foto) está en el
        // .json de la API que va al lado.
        var idsDeJugador = new Dictionary<string, int>();
        string? carpetaDelMapa = carpetaEnLinea != null && soloMapa != null ? Path.Combine(carpetaEnLinea, soloMapa) : null;
        if (carpetaDelMapa != null && Directory.Exists(carpetaDelMapa))
        {
            foreach (string ruta in Directory.GetFiles(carpetaDelMapa, "*.osr"))
            {
                var cabecera = Cabecera.Leer(ruta);
                if (cabecera is not { DeStable: true } || cabecera.Md5Mapa != soloMapa) continue;
                replays.Add((ruta, cabecera));
                try
                {
                    var api = JsonDocument.Parse(File.ReadAllText(Path.ChangeExtension(ruta, ".json"))).RootElement;
                    if (api.TryGetProperty("user_id", out var id) && id.TryGetInt32(out int n) && n > 1) idsDeJugador[ruta] = n;
                }
                catch
                {
                    // sin el .json: sin foto
                }
            }
        }

        var indice = new IndiceDeMapas(Path.Combine(carpetaOsu, "Songs"));
        int exactos = 0, cerca = 0, lejos = 0, juiciosIguales = 0, fallidos = 0, guardados = 0, yaEstaban = 0, otrosModos = 0;
        var diferencias = new List<double>();
        var sinVentana = new List<ReplayPendiente>(); // los de catch: todos juntos al final
        Console.WriteLine($"stable: {replays.Count} replays{(soloMapa != null ? " de este mapa" : "")}");

        // Lo que pasa con cada replay ya simulado: comparar con lo guardado y/o guardar.
        void Terminar(string ruta, Cabecera cabecera, string id, string archivo, Resultado r)
        {
            // Lo que guardó stable en la cabecera (solo en los replays hechos por stable: los
            // exportados por lazer no traen ScoreV1).
            bool deStable = cabecera.DeStable;
            if (validar || !silencioso)
            {
                long real = cabecera.Puntaje;
                double diferencia = deStable ? (r.Total - real) * 100.0 / Math.Max(1, real) : double.NaN;
                string juicios = deStable ? CompararConteos(cabecera.Conteos, r.Conteos, cabecera.Modo) : "";
                if (deStable)
                {
                    diferencias.Add(Math.Abs(diferencia));
                    if (r.Total == real) exactos++;
                    else if (Math.Abs(diferencia) <= 0.1) cerca++;
                    else lejos++;
                    if (juicios == "juicios idénticos") juiciosIguales++;
                }
                string marca = !deStable ? "(lazer)" : r.Total == real ? "✔" : $"≈ {diferencia:+0.000;-0.000}%";
                Console.WriteLine($"{marca,-10} {r.Modo,-6} {cabecera.Jugador,-12} {string.Join("", r.Mods.Select(m => m.Acronym)),-8} simulado {r.Total,8} · guardado {(deStable ? real : 0),8} · combo {r.ComboMaximo}/{cabecera.ComboMaximo} · {juicios} · {Recortar(r.Mapa.Metadata.Title, 22)} [{Recortar(r.Mapa.BeatmapInfo.DifficultyName, 14)}]");
            }
            if (!validar)
            {
                Guardar(archivo, id, cabecera, r, idsDeJugador.GetValueOrDefault(ruta));
                guardados++;
            }
        }

        void Fallo(string ruta, Exception error)
        {
            fallidos++;
            Console.WriteLine($"✘ error   {Path.GetFileName(ruta)}: {error.Message}");
        }

        foreach (var (ruta, cabecera) in replays)
        {
            if (cabecera!.Modo is not (0 or 1 or 2 or 3))
            {
                otrosModos++;
                continue; // (no existe: replay dañado)
            }
            string id = "stable-" + Convert.ToHexString(MD5.HashData(File.ReadAllBytes(ruta)))[..16].ToLowerInvariant();
            string archivo = Path.Combine(carpetaSalida, cabecera.Md5Mapa, id + ".json");
            if (!validar && !forzar && File.Exists(archivo))
            {
                yaEstaban++;
                continue;
            }
            try
            {
                string? rutaMapa = archivoMapa != null && Md5DeArchivo(archivoMapa) == cabecera.Md5Mapa ? archivoMapa : indice.Buscar(cabecera.Md5Mapa);
                if (rutaMapa == null) throw new Exception("no encontré el mapa (.osu) en Songs");
                if (cabecera.Modo == 3)
                {
                    Terminar(ruta, cabecera, id, archivo, SimularMania(rutaMapa, ruta, cabecera));
                    continue;
                }
                if (cabecera.Modo == 2)
                {
                    // catch: juzgado aquí, en el instante exacto de cada fruta (ver SimuladorCatch).
                    Terminar(ruta, cabecera, id, archivo, SimularCatch(rutaMapa, ruta));
                    continue;
                }
                // osu! y taiko: los juicios, del lazer sin ventana; el ScoreV1, al terminar cada uno.
                var mapaBase = Decodificar(rutaMapa);
                sinVentana.Add(new ReplayPendiente(rutaMapa, ruta, null,
                    (resultado, replay) =>
                    {
                        try
                        {
                            var r = cabecera.Modo == 1 ? DeTaiko(resultado, replay, mapaBase) : DeOsu(resultado, replay, mapaBase);
                            Terminar(ruta, cabecera, id, archivo, r);
                        }
                        catch (Exception error)
                        {
                            Fallo(ruta, error);
                        }
                    },
                    error => Fallo(ruta, error)));
            }
            catch (Exception error)
            {
                Fallo(ruta, error);
            }
        }

        if (sinVentana.Count > 0)
        {
            Console.WriteLine($"Reproduciendo {sinVentana.Count} replays de stable (osu! y taiko) en lazer sin ventana…");
            LazerSinVentana.Reproducir(sinVentana);
        }

        Console.WriteLine();
        Console.WriteLine($"stable: guardados {guardados} · ya estaban {yaEstaban} · con error {fallidos} · de otros modos (todavía no) {otrosModos}");
        if (diferencias.Count > 0)
            Console.WriteLine($"puntaje exacto: {exactos} · a ≤0.1 %: {cerca} · más lejos: {lejos} · juicios idénticos: {juiciosIguales} de {diferencias.Count} · diferencia promedio {diferencias.Average():F3} %");
    }

    /// <summary>
    /// Un replay ya juzgado: su puntaje de stable, la curva (formato v3 de las muestras, ver Curva en
    /// Program.cs) y los conteos en el orden de la cabecera ([geki, 300, katu, 100, 50, fallos];
    /// −1 = no se compara).
    /// </summary>
    record Resultado(Score Replay, IBeatmap Mapa, IReadOnlyList<Mod> Mods, string Modo, long Total, int ComboMaximo,
                     double Multiplicador, List<double[]> Muestras, int[] Conteos);

    // Qué es cada conteo de la cabecera en cada modo (para mostrar las diferencias).
    static string[] NombresDeConteos(int modo) => modo switch
    {
        3 => ["MAX", "300", "200", "100", "50", "fallos"],
        1 => ["grandes GREAT", "GREAT", "grandes GOOD", "GOOD", "50", "fallos"],
        2 => ["geki", "frutas", "gotitas falladas", "gotas", "gotitas", "fallos"],
        _ => ["geki", "300", "katu", "100", "50", "fallos"],
    };

    // "MAX:+1 100:-1" (simulado − guardado por stable), o "juicios idénticos".
    static string CompararConteos(int[] guardados, int[] simulados, int modo)
    {
        var nombres = NombresDeConteos(modo);
        var partes = Enumerable.Range(0, 6).Where(i => simulados[i] >= 0 && simulados[i] != guardados[i])
                               .Select(i => $"{nombres[i]}:{simulados[i] - guardados[i]:+0;-0}").ToList();
        return partes.Count == 0 ? "juicios idénticos" : "juicios: " + string.Join(" ", partes);
    }

    static Beatmap Decodificar(string rutaMapa)
    {
        using var flujo = File.OpenRead(rutaMapa);
        using var lineas = new LineBufferedReader(flujo);
        return new LegacyBeatmapDecoder().Decode(lineas);
    }

    // ------------------------------ mania ------------------------------

    static Resultado SimularMania(string rutaMapa, string rutaReplay, Cabecera cabecera)
    {
        var mapa = Decodificar(rutaMapa);
        var trabajo = new FlatWorkingBeatmap(mapa);
        Score replay;
        using (var flujo = File.OpenRead(rutaReplay))
            replay = new DecodificadorReplay(trabajo).Parse(flujo);

        var mods = replay.ScoreInfo.Mods;
        var jugable = trabajo.GetPlayableBeatmap(new ManiaRuleset().RulesetInfo, mods);
        var cuadros = replay.Replay.Frames.OfType<ManiaReplayFrame>().ToList();
        var juicios = SimuladorStable.Simular(jugable, cuadros);

        // La curva: una muestra por juicio (en stable no hay ticks: comienzo y final del tramo son iguales).
        double multiplicador = MultiplicadorV1(mods, mapa);
        var puntaje = new SimuladorStable.Puntaje(jugable.HitObjects.Count, multiplicador);

        // (Para estudiar la fórmula) OSU_MOD_VOLCAR=<archivo>: la secuencia de juicios y lo guardado.
        if (Environment.GetEnvironmentVariable("OSU_MOD_VOLCAR") is string volcar && cabecera.DeStable)
        {
            string letras = string.Concat(juicios.Select(j => j.Resultado switch
            {
                HitResult.Perfect => 'P', HitResult.Great => 'G', HitResult.Good => 'g', HitResult.Ok => 'o', HitResult.Meh => 'm', _ => 'x',
            }));
            File.AppendAllText(volcar, JsonSerializer.Serialize(new
            {
                jugador = cabecera.Jugador, mods = string.Join("", mods.Select(m => m.Acronym)), real = cabecera.Puntaje,
                notas = jugable.HitObjects.Count, mult = multiplicador, secuencia = letras,
                guardado = cabecera.Conteos, version = cabecera.Version, fecha = replay.ScoreInfo.Date.ToString("yyyy-MM-dd"),
            }) + "\n");
        }
        var muestras = new List<double[]>();
        foreach (var j in juicios)
        {
            puntaje.Agregar(j);
            double[] muestra = [Math.Round(j.Tiempo), puntaje.Total, puntaje.Precision, puntaje.Combo, puntaje.ComboMaximo, puntaje.Juicios, puntaje.Total, puntaje.Combo, puntaje.ComboMaximo];
            // Un corte de combo (soltar antes una nota larga) no es una nota: cambia la muestra anterior.
            if (j.Resultado == HitResult.ComboBreak)
            {
                if (muestras.Count > 0) muestras[^1][3] = puntaje.Combo;
                continue;
            }
            muestras.Add(muestra);
        }
        int Cuenta(HitResult r) => juicios.Count(j => j.Resultado == r);
        int[] conteos = [Cuenta(HitResult.Perfect), Cuenta(HitResult.Great), Cuenta(HitResult.Good), Cuenta(HitResult.Ok), Cuenta(HitResult.Meh), Cuenta(HitResult.Miss)];
        return new Resultado(replay, jugable, mods, "mania", (long)puntaje.Total, puntaje.ComboMaximo, multiplicador, muestras, conteos);
    }

    /// <summary>
    /// El multiplicador de ScoreV1 en mania (ManiaLegacyScoreSimulator.GetLegacyScoreMultiplier,
    /// que es interno: copiado): NF 0.5 (sin ScoreV2), EZ 0.5, HT/DC 0.5; en mapas convertidos,
    /// las teclas: más columnas 0.9, menos 0.9 − 0.04 por columna.
    /// </summary>
    public static double MultiplicadorV1(IReadOnlyList<Mod> mods, IBeatmap mapa)
    {
        bool scoreV2 = mods.Any(m => m is ModScoreV2);
        double multiplicador = 1;
        foreach (var mod in mods)
        {
            if (mod is ManiaModNoFail) multiplicador *= scoreV2 ? 1 : 0.5;
            else if (mod is ManiaModEasy or ManiaModHalfTime or ManiaModDaycore) multiplicador *= 0.5;
        }
        if (mapa.BeatmapInfo.Ruleset.OnlineID == 3) return multiplicador;
        var dificultad = LegacyBeatmapConversionDifficultyInfo.FromBeatmap(mapa);
        int originales = ManiaBeatmapConverter.GetColumnCount(dificultad);
        int reales = ManiaBeatmapConverter.GetColumnCount(dificultad, mods);
        if (reales > originales) multiplicador *= 0.9;
        else if (reales < originales) multiplicador *= 0.9 - 0.04 * (originales - reales);
        return multiplicador;
    }

    // ------------------------------ catch ------------------------------

    /// <summary>catch: los juicios con <see cref="SimuladorCatch"/> (sin lazer sin ventana) y el ScoreV1 con DeCatch.</summary>
    static Resultado SimularCatch(string rutaMapa, string rutaReplay)
    {
        var mapa = Decodificar(rutaMapa);
        var trabajo = new FlatWorkingBeatmap(mapa);
        Score replay;
        using (var flujo = File.OpenRead(rutaReplay))
            replay = new DecodificadorReplay(trabajo).Parse(flujo);
        var mods = replay.ScoreInfo.Mods;
        var jugable = trabajo.GetPlayableBeatmap(new CatchRuleset().RulesetInfo, mods);
        var cuadros = replay.Replay.Frames.OfType<CatchReplayFrame>().OrderBy(f => f.Time).ToList();
        var secuencia = SimuladorCatch.Juzgar(jugable, cuadros);
        return DeCatch(new ResultadoSimulacion(0, [], mods, new Dictionary<HitResult, int>(), secuencia), replay, mapa);
    }

    /// <summary>
    /// catch: los juicios que dio el lazer sin ventana, uno por uno, con el ScoreV1 de stable. Una
    /// muestra por fruta (juicio "básico", como cuenta tosu); gotas, gotitas y bananas se suman a la
    /// muestra anterior (ver Curva en Program.cs).
    /// </summary>
    static Resultado DeCatch(ResultadoSimulacion resultado, Score replay, Beatmap mapaBase)
    {
        var mods = resultado.Mods;
        double mult = ScoreV1.MultiplicadorModsCatch(mods);
        var p = new ScoreV1.Catch(ScoreV1.MultiplicadorDificultad(mapaBase), mult);
        var muestras = new List<double[]>();
        int basicos = 0;
        foreach (var (t, r, _) in resultado.Secuencia ?? throw new Exception("el lazer sin ventana no dio la secuencia de juicios"))
        {
            p.Agregar(r);
            bool esNota = r.IsBasic();
            if (esNota) basicos++;
            if (!esNota && muestras.Count > 0)
            {
                var a = muestras[^1];
                muestras[^1] = [Math.Round(t), p.Total, p.Precision, p.Combo, p.ComboMaximo, basicos, a[6], a[7], a[8]];
            }
            else muestras.Add([Math.Round(t), p.Total, p.Precision, p.Combo, p.ComboMaximo, basicos, p.Total, p.Combo, p.ComboMaximo]);
        }
        int Cuenta(HitResult r) => resultado.Secuencia.Count(x => x.Resultado == r);
        // Cabecera de catch: [geki (no se compara), frutas, gotitas falladas, gotas, gotitas, fallos (frutas + gotas)].
        int[] conteos = [-1, Cuenta(HitResult.Great), Cuenta(HitResult.SmallTickMiss), Cuenta(HitResult.LargeTickHit),
                         Cuenta(HitResult.SmallTickHit), Cuenta(HitResult.Miss) + Cuenta(HitResult.LargeTickMiss)];
        return new Resultado(replay, mapaBase, mods, "fruits", p.Total, p.ComboMaximo, mult, muestras, conteos);
    }

    // ------------------------------ osu! ------------------------------

    /// <summary>
    /// osu! estándar: los juicios del lazer sin ventana (con el tipo de cada objeto) y el ScoreV1 de
    /// stable (<see cref="ScoreV1.Osu"/>). Una muestra por círculo, slider o spinner (juicio básico);
    /// las partes de slider y las vueltas de spinner se suman a la anterior.
    /// </summary>
    static Resultado DeOsu(ResultadoSimulacion resultado, Score replay, Beatmap mapaBase)
    {
        var mods = resultado.Mods;
        double mult = ScoreV1.MultiplicadorModsOsu(mods);
        var p = new ScoreV1.Osu(ScoreV1.MultiplicadorDificultad(mapaBase), mult);
        var muestras = new List<double[]>();
        int basicos = 0;
        var secuencia = resultado.Secuencia ?? throw new Exception("el lazer sin ventana no dio la secuencia de juicios");
        foreach (var (t, r, objeto) in secuencia)
        {
            p.Agregar(r, objeto);
            bool esNota = r.IsBasic();
            if (esNota) basicos++;
            if (!esNota && muestras.Count > 0)
            {
                var a = muestras[^1];
                muestras[^1] = [Math.Round(t), p.Total, p.Precision, p.Combo, p.ComboMaximo, basicos, a[6], a[7], a[8]];
            }
            else muestras.Add([Math.Round(t), p.Total, p.Precision, p.Combo, p.ComboMaximo, basicos, p.Total, p.Combo, p.ComboMaximo]);
        }
        int Cuenta(HitResult r) => secuencia.Count(x => x.Resultado == r && x.Objeto is "HitCircle" or "Slider" or "Spinner");
        // Cabecera de osu!: [geki y katu (bonos de combo: no se comparan), 300, 100, 50, fallos].
        int[] conteos = [-1, Cuenta(HitResult.Great), -1, Cuenta(HitResult.Ok), Cuenta(HitResult.Meh), Cuenta(HitResult.Miss)];
        return new Resultado(replay, mapaBase, mods, "osu", p.Total, p.ComboMaximo, mult, muestras, conteos);
    }

    // ------------------------------ taiko ------------------------------

    /// <summary>
    /// taiko: los juicios del lazer sin ventana (con el tipo de cada objeto: el golpe fuerte va
    /// aparte) y el ScoreV1 de stable (<see cref="ScoreV1.Taiko"/>). Una muestra por nota; redobles,
    /// swells y golpes fuertes se suman a la anterior.
    /// </summary>
    static Resultado DeTaiko(ResultadoSimulacion resultado, Score replay, Beatmap mapaBase)
    {
        var mods = resultado.Mods;
        double mult = ScoreV1.MultiplicadorModsTaiko(mods);
        var p = new ScoreV1.Taiko((int)ScoreV1.MultiplicadorDificultad(mapaBase, taiko: true), mult, mapaBase.ControlPointInfo);
        var muestras = new List<double[]>();
        int basicos = 0;
        var secuencia = resultado.Secuencia ?? throw new Exception("el lazer sin ventana no dio la secuencia de juicios");
        // Los redobles, como stable (GolpesDeRedoble), en lugar de los ticks de lazer.
        var eventos = secuencia.Where(x => x.Objeto is not ("DrumRollTick" or "DrumRollTick.StrongNestedHit"))
            .Select(x => (x.Tiempo, x.Resultado, x.Objeto, Puntos: 0))
            .Concat(GolpesDeRedoble(mapaBase, replay, mods).Select(g => (g.Tiempo, HitResult.SmallBonus, "Redoble", g.Puntos)))
            .OrderBy(x => x.Item1).ToList();
        foreach (var (t, r, objeto, puntos) in eventos)
        {
            if (objeto == "Redoble") p.SumarRedoble(puntos);
            else p.Agregar(t, r, objeto);
            bool esNota = r.IsBasic();
            if (esNota) basicos++;
            if (!esNota && muestras.Count > 0)
            {
                var a = muestras[^1];
                muestras[^1] = [Math.Round(t), p.Total, p.Precision, p.Combo, p.ComboMaximo, basicos, a[6], a[7], a[8]];
            }
            else muestras.Add([Math.Round(t), p.Total, p.Precision, p.Combo, p.ComboMaximo, basicos, p.Total, p.Combo, p.ComboMaximo]);
        }
        int Cuenta(HitResult r) => secuencia.Count(x => x.Resultado == r && x.Objeto == "Hit");
        // Cabecera de taiko: [geki, GREAT, katu, GOOD, 50 (no hay), fallos]. geki y katu no se comparan:
        // en Feelin Sky lazer da las 31 notas grandes con las dos teclas y stable guarda casi 0, y aun
        // así el puntaje (que las cuenta dobles) coincide.
        int[] conteos = [-1, Cuenta(HitResult.Great), -1, Cuenta(HitResult.Ok), -1, Cuenta(HitResult.Miss)];
        return new Resultado(replay, mapaBase, mods, "taiko", p.Total, p.ComboMaximo, mult, muestras, conteos);
    }

    /// <summary>
    /// Los golpes de redoble que da stable. stable reparte el redoble en golpes posibles, uno cada
    /// "min hit delay" (1/8 de pulso, o 1/6 con tick rate 3, 6 o 1.5, llevado a 60–120 ms), desde su
    /// comienzo hasta su "hittable end time"; ventanas de TaikoLegacyScoreSimulator de lazer, que cita
    /// SliderTaiko.cs de stable. lazer, en cambio, tiene ticks cada 1/4 de pulso: la mitad.
    /// Medido el 2026-12-02 (Renatus Futsuu y Muzukashii, Feelin Sky; replays del top y de Data\r): la
    /// diferencia con lo que guardó stable era casi exacta "golpes posibles − ticks de lazer
    /// acertados" (Futsuu: 111 − 83 = 28 golpes de 300; faltaban 28–30). Los del top golpean al
    /// máximo; contar sus teclas en el replay daba de menos (los cuadros juntan golpes rápidos).
    /// Por eso: todos los golpes posibles si el jugador golpeó al menos la mitad de ellos; si no
    /// (casi no golpeó el redoble), sus teclas. Cada golpe vale 300 (×1.2 si el redoble empieza en
    /// kiai); en un redoble grande, (golpe + golpe / 5) × 2, como el simulador de lazer.
    /// </summary>
    static List<(double Tiempo, int Puntos)> GolpesDeRedoble(Beatmap mapaBase, Score replay, IReadOnlyList<Mod> mods)
    {
        var jugable = new FlatWorkingBeatmap(mapaBase).GetPlayableBeatmap(new TaikoRuleset().RulesetInfo, mods);
        var objetos = jugable.HitObjects.OrderBy(h => h.StartTime).ToList();

        // Cada tecla que se aprieta (de las cuatro), con su tiempo.
        var teclas = new List<double>();
        var antes = new HashSet<TaikoAction>();
        foreach (var c in replay.Replay.Frames.OfType<TaikoReplayFrame>().OrderBy(f => f.Time))
        {
            foreach (var a in c.Actions)
                if (!antes.Contains(a)) teclas.Add(c.Time);
            antes = [.. c.Actions];
        }

        double Espera(DrumRoll r)
        {
            double pulso = jugable.ControlPointInfo.TimingPointAt(r.StartTime).BeatLength;
            double tasa = jugable.Difficulty.SliderTickRate;
            double espera = jugable.BeatmapVersion >= 8 && (tasa == 3 || tasa == 6 || tasa == 1.5) ? pulso / 6 : pulso / 8;
            while (espera < 60) espera *= 2;
            while (espera > 120) espera /= 2;
            return espera;
        }

        var golpes = new List<(double, int)>();
        for (int i = 0; i < objetos.Count; i++)
        {
            if (objetos[i] is not DrumRoll r) continue;
            double espera = Espera(r);
            var siguiente = i + 1 < objetos.Count ? objetos[i + 1] : null;
            double? comienzoSiguiente = siguiente is DrumRoll s ? s.StartTime - Espera(s) : siguiente?.StartTime;
            bool finAlcanzable = comienzoSiguiente == null || comienzoSiguiente - (r.EndTime + (int)espera) > (int)espera;
            double fin = finAlcanzable ? r.EndTime + (int)espera : r.EndTime;

            var posibles = new List<double>();
            for (double t = r.StartTime; t < fin; t += espera) posibles.Add(t);
            int deTeclas = teclas.Count(t => t >= r.StartTime && t < fin);
            int cuantos = deTeclas * 2 >= posibles.Count ? posibles.Count : Math.Min(deTeclas, posibles.Count);

            int golpe = jugable.ControlPointInfo.EffectPointAt(r.StartTime).KiaiMode ? (int)(300 * 1.2f) : 300;
            int puntos = r.IsStrong ? (golpe + golpe / 5) * 2 : golpe;
            golpes.AddRange(posibles.Take(cuantos).Select(t => (t, puntos)));
        }
        return golpes;
    }

    // ------------------------------ guardar ------------------------------

    static void Guardar(string archivo, string id, Cabecera cabecera, Resultado r, int idJugador = 0)
    {
        string md5 = cabecera.Md5Mapa;
        bool deStable = cabecera.DeStable;
        Directory.CreateDirectory(Path.GetDirectoryName(archivo)!);
        var info = r.Replay.ScoreInfo;
        double velocidad = 1;
        foreach (var mod in r.Mods.OfType<IApplicableToRate>()) velocidad = mod.ApplyToRate(0, velocidad);
        var final = r.Muestras.Count > 0 ? r.Muestras[^1] : [0, 0, 100, 0, 0, 0];
        var partida = new Dictionary<string, object?>
        {
            ["version"] = 3, // mismo formato de muestras que los de lazer (ver Curva en Program.cs)
            ["id"] = id,
            ["origen"] = "replay-stable",
            ["cliente"] = "stable",
            ["modo"] = r.Modo, // como tosu: osu, taiko, fruits o mania
            ["checksum"] = md5,
            ["mapa"] = new { id = r.Mapa.BeatmapInfo.OnlineID, artista = r.Mapa.Metadata.Artist, titulo = r.Mapa.Metadata.Title, dificultad = r.Mapa.BeatmapInfo.DifficultyName },
            ["jugador"] = new { id = idJugador > 1 ? idJugador : info.User.OnlineID > 1 ? info.User.OnlineID : 0, nombre = cabecera.Jugador },
            ["fecha"] = info.Date.UtcDateTime.ToString("o"),
            ["mods"] = new { nombre = string.Join("", r.Mods.Select(m => m.Acronym)), velocidad, multiplicador = r.Multiplicador },
            ["fallo"] = false,
            ["final"] = new { puntaje = r.Total, precision = final[2], comboMaximo = (int)final[4] },
            // Lo que guardó stable en el replay (ScoreV1): con esto termina el fantasma y se ordena.
            // ("lazer" = "lo que guardó el juego", como en los fantasmas de lazer.)
            ["lazer"] = deStable ? new { puntaje = cabecera.Puntaje, precision = PrecisionStable(cabecera), comboMaximo = cabecera.ComboMaximo, deStable = true } : null,
            ["muestras"] = r.Muestras,
        };
        File.WriteAllText(archivo + ".tmp", JsonSerializer.Serialize(partida));
        File.Move(archivo + ".tmp", archivo, overwrite: true);
        Console.WriteLine($"guardada {id}"); // el grabador avisa a la página: entra ya
    }

    // Precisión de stable con los conteos de la cabecera [geki, 300, katu, 100, 50, fallos].
    static double PrecisionStable(Cabecera cabecera)
    {
        var c = cabecera.Conteos;
        if (cabecera.Modo == 2)
        {
            // catch: atrapado (frutas, gotas y gotitas) / todo (más gotitas falladas y fallos)
            int atrapadas = c[1] + c[3] + c[4], todas = atrapadas + c[2] + c[5];
            return todas == 0 ? 100 : Math.Round(atrapadas * 100.0 / todas, 2);
        }
        if (cabecera.Modo == 1)
        {
            // taiko: (GREAT + GOOD / 2) / notas
            int notas = c[1] + c[3] + c[5];
            return notas == 0 ? 100 : Math.Round((c[1] + c[3] * 0.5) * 100 / notas, 2);
        }
        if (cabecera.Modo == 0)
        {
            // osu!: (300·n300 + 100·n100 + 50·n50) / (300 · objetos); geki y katu son bonos, no cuentan
            int objetos = c[1] + c[3] + c[4] + c[5];
            return objetos == 0 ? 100 : Math.Round((300.0 * c[1] + 100 * c[3] + 50 * c[4]) * 100 / (300.0 * objetos), 2);
        }
        int total = c.Sum();
        if (total == 0) return 100;
        double puntos = 300.0 * (c[0] + c[1]) + 200 * c[2] + 100 * c[3] + 50 * c[4];
        return Math.Round(puntos * 100 / (300.0 * total), 2);
    }

    static string Md5DeArchivo(string ruta) => Convert.ToHexString(MD5.HashData(File.ReadAllBytes(ruta))).ToLowerInvariant();

    static string Recortar(string texto, int largo) => texto.Length <= largo ? texto : texto[..(largo - 1)] + "…";

    /// <summary>
    /// La cabecera de un .osr, tal cual la escribió el juego (sin leer las teclas). OJO: al decodificar
    /// el replay, lazer CONVIERTE el puntaje de stable a su escala (ScoreInfo.TotalScore). El ScoreV1
    /// de verdad, y los conteos de stable, están aquí.
    /// Conteos: [geki, 300, katu, 100, 50, fallos] (en mania: [MAX, 300, 200, 100, 50, fallos]).
    /// </summary>
    sealed record Cabecera(int Modo, int Version, string Md5Mapa, string Jugador, int[] Conteos, long Puntaje, int ComboMaximo)
    {
        /// <summary>Hecho por stable (no exportado por lazer, cuya versión empieza en 30000000).</summary>
        public bool DeStable => Version < 30000000;

        public static Cabecera? Leer(string ruta)
        {
            try
            {
                using var flujo = File.OpenRead(ruta);
                using var lector = new BinaryReader(flujo, Encoding.UTF8);
                // (Las cadenas de osu!: 0x0b + largo ULEB128 + UTF-8 = lo que lee ReadString de .NET.)
                string Texto() => lector.ReadByte() == 0x0b ? lector.ReadString() : "";
                int modo = lector.ReadByte();
                int version = lector.ReadInt32();
                string md5 = Texto();
                string jugador = Texto();
                Texto(); // md5 del replay
                int n300 = lector.ReadUInt16(), n100 = lector.ReadUInt16(), n50 = lector.ReadUInt16();
                int geki = lector.ReadUInt16(), katu = lector.ReadUInt16(), fallos = lector.ReadUInt16();
                long puntaje = lector.ReadInt32();
                int combo = lector.ReadUInt16();
                return md5.Length == 32 ? new Cabecera(modo, version, md5, jugador, [geki, n300, katu, n100, n50, fallos], puntaje, combo) : null;
            }
            catch
            {
                return null; // no es un replay
            }
        }
    }

    /// <summary>
    /// Qué .osu de Songs tiene cada md5. Se guarda en mapas-stable.json (LazerSinVentana.Carpeta) y solo
    /// se vuelven a leer los archivos nuevos o cambiados.
    /// </summary>
    sealed class IndiceDeMapas(string carpetaSongs)
    {
        static readonly string archivo = Path.Combine(LazerSinVentana.Carpeta, "mapas-stable.json");
        Dictionary<string, string>? porMd5;

        public string? Buscar(string md5)
        {
            porMd5 ??= Armar();
            return porMd5.GetValueOrDefault(md5);
        }

        record Entrada(long Tam, long Fecha, string Md5);

        Dictionary<string, string> Armar()
        {
            Dictionary<string, Entrada> guardado;
            try
            {
                guardado = JsonSerializer.Deserialize<Dictionary<string, Entrada>>(File.ReadAllText(archivo)) ?? new();
            }
            catch
            {
                guardado = new();
            }
            var nuevo = new Dictionary<string, Entrada>();
            bool cambio = false;
            if (Directory.Exists(carpetaSongs))
            {
                foreach (string ruta in Directory.EnumerateFiles(carpetaSongs, "*.osu", SearchOption.AllDirectories))
                {
                    var info = new System.IO.FileInfo(ruta);
                    if (guardado.TryGetValue(ruta, out var e) && e.Tam == info.Length && e.Fecha == info.LastWriteTimeUtc.Ticks) nuevo[ruta] = e;
                    else
                    {
                        nuevo[ruta] = new Entrada(info.Length, info.LastWriteTimeUtc.Ticks, Md5DeArchivo(ruta));
                        cambio = true;
                    }
                }
            }
            if (cambio || nuevo.Count != guardado.Count)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(archivo)!);
                File.WriteAllText(archivo + ".tmp", JsonSerializer.Serialize(nuevo));
                File.Move(archivo + ".tmp", archivo, overwrite: true);
            }
            var resultado = new Dictionary<string, string>();
            foreach (var (ruta, e) in nuevo) resultado.TryAdd(e.Md5, ruta);
            return resultado;
        }
    }
}
