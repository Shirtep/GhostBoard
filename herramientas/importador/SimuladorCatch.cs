using osu.Game.Beatmaps;
using osu.Game.Beatmaps.Formats;
using osu.Game.IO;
using osu.Game.Rulesets.Catch;
using osu.Game.Rulesets.Catch.Objects;
using osu.Game.Rulesets.Catch.Replays;
using osu.Game.Rulesets.Catch.UI;
using osu.Game.Rulesets.Scoring;
using osu.Game.Scoring;

namespace Importador;

/// <summary>
/// Los juicios de catch de un replay de stable, sin lazer sin ventana: cada fruta, gota, gotita y
/// banana se atrapa si, en su instante exacto, el catcher (su posición interpolada entre los cuadros
/// del replay, como CatchFramedReplayInputHandler de lazer) está a menos de medio ancho
/// (Catcher.CalculateCatchWidth) de ella (EffectiveX: con el desplazamiento de HR y demás).
///
/// Por qué: el lazer sin ventana juzga en el primer paso de juego DESPUÉS del instante de la fruta
/// (pasos de hasta 1/60 s), con el catcher ya movido. En mapas rápidos daba fallos que no hubo: el
/// 2026-12-01, los 5 primeros del top de Los! Los! Los! [Major] (HR HD, perfectos en stable) salían
/// con 9 a 26 fallos (−67 % a −88 %). Juzgando en el instante exacto, 0 fallos en los cinco; con el
/// cuadro siguiente, 11 a 27 (ver --diagnostico-catch).
/// </summary>
static class SimuladorCatch
{
    /// <summary>Los juicios en orden: (tiempo, resultado, tipo de objeto), como la secuencia del lazer sin ventana.</summary>
    public static List<(double Tiempo, HitResult Resultado, string Objeto)> Juzgar(IBeatmap jugable, List<CatchReplayFrame> cuadros)
    {
        float mitad = Catcher.CalculateCatchWidth(jugable.Difficulty) / 2;
        var juicios = new List<(double, HitResult, string)>();
        foreach (var o in Atrapables(jugable))
        {
            bool atrapada = Math.Abs(Interpolado(cuadros, o.StartTime) - o.EffectiveX) <= mitad;
            HitResult r = o switch
            {
                Banana => atrapada ? HitResult.LargeBonus : HitResult.IgnoreMiss,
                TinyDroplet => atrapada ? HitResult.SmallTickHit : HitResult.SmallTickMiss,
                Droplet => atrapada ? HitResult.LargeTickHit : HitResult.LargeTickMiss,
                _ => atrapada ? HitResult.Great : HitResult.Miss, // fruta
            };
            juicios.Add((o.StartTime, r, o.GetType().Name));
        }
        return juicios;
    }

    // Frutas, gotas, gotitas y bananas, en orden de tiempo.
    static List<PalpableCatchHitObject> Atrapables(IBeatmap jugable) => jugable.HitObjects
        .SelectMany(h => h is JuiceStream or BananaShower ? h.NestedHitObjects.OfType<PalpableCatchHitObject>() : h is PalpableCatchHitObject p ? [p] : [])
        .OrderBy(h => h.StartTime).ToList();

    static int Indice(List<CatchReplayFrame> c, double t)
    {
        int bajo = 0, alto = c.Count - 1;
        while (bajo < alto)
        {
            int medio = (bajo + alto + 1) / 2;
            if (c[medio].Time <= t) bajo = medio;
            else alto = medio - 1;
        }
        return bajo;
    }

    static float Interpolado(List<CatchReplayFrame> c, double t)
    {
        int i = Indice(c, t);
        if (i + 1 >= c.Count || c[i + 1].Time == c[i].Time) return c[i].Position;
        double f = Math.Clamp((t - c[i].Time) / (c[i + 1].Time - c[i].Time), 0, 1);
        return (float)(c[i].Position + (c[i + 1].Position - c[i].Position) * f);
    }

    /// <summary>
    /// Diagnóstico (no guarda nada): para cada replay de una carpeta, cuántas frutas y gotas se
    /// fallan juzgando con la posición interpolada, la del cuadro anterior o la del siguiente,
    /// contra los fallos que guardó stable.
    ///   --diagnostico-catch &lt;archivo.osu&gt; --replays &lt;carpeta con .osr&gt;
    /// </summary>
    public static void Diagnostico(string rutaMapa, string carpetaReplays)
    {
        Beatmap mapa;
        using (var flujo = File.OpenRead(rutaMapa))
        using (var lineas = new LineBufferedReader(flujo))
            mapa = new LegacyBeatmapDecoder().Decode(lineas);
        var trabajo = new FlatWorkingBeatmap(mapa);

        foreach (string ruta in Directory.GetFiles(carpetaReplays, "*.osr"))
        {
            Score replay;
            using (var flujo = File.OpenRead(ruta))
                replay = new DecodificadorReplay(trabajo).Parse(flujo);
            if (replay.ScoreInfo.Ruleset.OnlineID != 2) continue;

            var mods = replay.ScoreInfo.Mods;
            var jugable = trabajo.GetPlayableBeatmap(new CatchRuleset().RulesetInfo, mods);
            var objetos = Atrapables(jugable).Where(o => o is not Banana).ToList();
            var cuadros = replay.Replay.Frames.OfType<CatchReplayFrame>().OrderBy(f => f.Time).ToList();
            float mitad = Catcher.CalculateCatchWidth(jugable.Difficulty) / 2;

            var formas = new (string Nombre, Func<double, float> Posicion)[]
            {
                ("interpolado", t => Interpolado(cuadros, t)),
                ("anterior", t => cuadros[Indice(cuadros, t)].Position),
                ("siguiente", t =>
                {
                    int i = Indice(cuadros, t);
                    return cuadros[i].Time >= t || i + 1 >= cuadros.Count ? cuadros[i].Position : cuadros[i + 1].Position;
                }),
            };
            int fallosGuardados = replay.ScoreInfo.Statistics.GetValueOrDefault(HitResult.Miss)
                                  + replay.ScoreInfo.Statistics.GetValueOrDefault(HitResult.LargeTickMiss);
            Console.WriteLine($"{replay.ScoreInfo.User.Username,-14} {string.Join("", mods.Select(m => m.Acronym)),-10} CS {jugable.Difficulty.CircleSize:0.##} · ancho/2 {mitad:0.0} · {cuadros.Count} cuadros · fallos guardados (frutas + gotas): {fallosGuardados}");
            foreach (var (nombre, posicion) in formas)
            {
                var fallados = objetos.Where(o => o is not TinyDroplet && Math.Abs(posicion(o.StartTime) - o.EffectiveX) > mitad).ToList();
                int gotitas = objetos.Count(o => o is TinyDroplet && Math.Abs(posicion(o.StartTime) - o.EffectiveX) > mitad);
                string detalle = string.Join(" ", fallados.Take(6).Select(o => $"{o.StartTime:0}ms(+{Math.Abs(posicion(o.StartTime) - o.EffectiveX) - mitad:0.0})"));
                Console.WriteLine($"   {nombre,-12} fallos {fallados.Count,3} · gotitas falladas {gotitas,3}  {detalle}");
            }
        }
    }
}
