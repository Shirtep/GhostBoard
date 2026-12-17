using osu.Game.Beatmaps;
using osu.Game.Rulesets.Catch.Mods;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu.Mods;
using osu.Game.Rulesets.Taiko.Mods;
using osu.Game.Beatmaps.ControlPoints;
using osu.Game.Rulesets.Objects;
using osu.Game.Rulesets.Objects.Legacy;
using osu.Game.Rulesets.Objects.Types;
using osu.Game.Rulesets.Scoring;

namespace Importador;

/// <summary>
/// El puntaje de osu! STABLE (ScoreV1) juicio a juicio, para los modos que no son mania (mania:
/// SimuladorStable.Puntaje). Adaptado de los simuladores de lazer (Catch/Osu/TaikoLegacyScoreSimulator,
/// que calculan el de una partida perfecta) a lo que de verdad pasó en el replay. Wiki: "puntaje =
/// valor + valor × (combo − 1) × dificultad × mods / 25" (los mods solo cuentan en el bono de combo).
/// </summary>
public static class ScoreV1
{
    /// <summary>
    /// El multiplicador de dificultad de stable (LegacyRulesetExtensions.CalculateDifficultyPeppyStars):
    /// HP + CS + OD y la densidad de objetos, del mapa SIN convertir (como stable).
    /// </summary>
    public static double MultiplicadorDificultad(IBeatmap mapaSinConvertir, bool taiko = false)
    {
        int normales = 0, deslizadores = 0, giros = 0;
        foreach (HitObject o in mapaSinConvertir.HitObjects)
        {
            if (o is IHasPath) deslizadores++;
            else if (o is IHasDuration) giros++;
            else normales++;
        }
        int duracion = 0;
        if (mapaSinConvertir.HitObjects.Count > 0)
        {
            int descansos = mapaSinConvertir.Breaks.Select(b => (int)Math.Round(b.EndTime) - (int)Math.Round(b.StartTime)).Sum();
            duracion = ((int)Math.Round(mapaSinConvertir.HitObjects[^1].StartTime) - (int)Math.Round(mapaSinConvertir.HitObjects[0].StartTime) - descansos) / 1000;
        }
        var dificultad = mapaSinConvertir.Difficulty;
        if (taiko)
        {
            // taiko: stable usa CS = 2 siempre (TaikoLegacyScoreSimulator, HitObjectManagerTaiko de stable)
            dificultad = dificultad.Clone();
            dificultad.CircleSize = 2;
        }
        return LegacyRulesetExtensions.CalculateDifficultyPeppyStars(dificultad, normales + deslizadores + giros, duracion);
    }

    /// <summary>Multiplicador de mods de taiko en stable (TaikoLegacyScoreSimulator.GetLegacyScoreMultiplier, interno: copiado).</summary>
    public static double MultiplicadorModsTaiko(IReadOnlyList<Mod> mods)
    {
        bool scoreV2 = mods.Any(m => m is ModScoreV2);
        double m = 1;
        foreach (var mod in mods)
        {
            switch (mod)
            {
                case TaikoModNoFail: m *= scoreV2 ? 1 : 0.5; break;
                case TaikoModEasy: m *= 0.5; break;
                case TaikoModHalfTime or TaikoModDaycore: m *= 0.3; break;
                case TaikoModHidden or TaikoModHardRock: m *= 1.06; break;
                case TaikoModDoubleTime or TaikoModNightcore or TaikoModFlashlight: m *= 1.12; break;
                case TaikoModRelax: return 0;
            }
        }
        return m;
    }

    /// <summary>Multiplicador de mods de catch en stable (CatchLegacyScoreSimulator.GetLegacyScoreMultiplier, interno: copiado).</summary>
    public static double MultiplicadorModsCatch(IReadOnlyList<Mod> mods)
    {
        bool scoreV2 = mods.Any(m => m is ModScoreV2);
        double m = 1;
        foreach (var mod in mods)
        {
            switch (mod)
            {
                case CatchModNoFail: m *= scoreV2 ? 1 : 0.5; break;
                case CatchModEasy: m *= 0.5; break;
                case CatchModHalfTime or CatchModDaycore: m *= 0.3; break;
                case CatchModHidden: m *= scoreV2 ? 1 : 1.06; break;
                case CatchModHardRock: m *= 1.12; break;
                case CatchModDoubleTime or CatchModNightcore: m *= 1.06; break;
                case CatchModFlashlight: m *= 1.12; break;
                case CatchModRelax: return 0;
            }
        }
        return m;
    }

    /// <summary>Multiplicador de mods de osu! en stable (OsuLegacyScoreSimulator.GetLegacyScoreMultiplier, interno: copiado).</summary>
    public static double MultiplicadorModsOsu(IReadOnlyList<Mod> mods)
    {
        bool scoreV2 = mods.Any(m => m is ModScoreV2);
        double m = 1;
        foreach (var mod in mods)
        {
            switch (mod)
            {
                case OsuModNoFail: m *= scoreV2 ? 1 : 0.5; break;
                case OsuModEasy: m *= 0.5; break;
                case OsuModHalfTime or OsuModDaycore: m *= 0.3; break;
                case OsuModHidden: m *= 1.06; break;
                case OsuModHardRock: m *= scoreV2 ? 1.10 : 1.06; break;
                case OsuModDoubleTime or OsuModNightcore: m *= scoreV2 ? 1.20 : 1.12; break;
                case OsuModFlashlight: m *= 1.12; break;
                case OsuModSpunOut: m *= 0.9; break;
                case OsuModRelax or OsuModAutopilot: return 0;
            }
        }
        return m;
    }

    /// <summary>
    /// osu! estándar (OsuLegacyScoreSimulator, adaptado a los juicios del replay con el mod Classic):
    ///   - círculo, slider (su juicio final) y spinner: 300/100/50 + bono de combo
    ///     (int)(max(0, combo − 1) × (valor / 25) × dificultad × mods), valor/25 en división entera;
    ///   - cabeza, repetición y cola de slider: 30; tick de slider: 10 (suben el combo);
    ///   - vuelta de spinner: 100; vuelta extra: 1100 (no suben el combo).
    /// Combo: círculos, partes de slider y spinners lo suben (el slider entero no: ya lo subieron sus
    /// partes); un fallo de círculo, de cabeza, tick o repetición de slider, o de spinner, lo corta.
    /// Fallar la cola no corta el combo (como en stable).
    /// </summary>
    public sealed class Osu(double dificultad, double mods)
    {
        public long Total { get; private set; }
        public int Combo { get; private set; }
        public int ComboMaximo { get; private set; }
        int n300, n100, n50, fallos;

        /// <summary>Precisión de stable en osu!: (300·n300 + 100·n100 + 50·n50) / (300 · objetos).</summary>
        public double Precision
        {
            get
            {
                int total = n300 + n100 + n50 + fallos;
                return total == 0 ? 100 : Math.Round((300.0 * n300 + 100 * n100 + 50 * n50) * 100 / (300.0 * total), 2);
            }
        }

        void ConBono(int valor)
        {
            Total += valor + (int)(Math.Max(0, Combo - 1) * (valor / 25 * dificultad * mods));
        }

        public void Agregar(HitResult r, string objeto)
        {
            switch (objeto)
            {
                case "HitCircle" or "Slider" or "Spinner":
                {
                    int valor = r switch { HitResult.Great => 300, HitResult.Ok => 100, HitResult.Meh => 50, _ => 0 };
                    if (r == HitResult.Great) n300++;
                    else if (r == HitResult.Ok) n100++;
                    else if (r == HitResult.Meh) n50++;
                    else if (r == HitResult.Miss) fallos++;
                    else break; // (otros resultados internos: nada)
                    if (valor > 0) ConBono(valor);
                    if (r == HitResult.Miss) Combo = 0;
                    else if (objeto != "Slider") Combo++;
                    break;
                }
                case "SliderHeadCircle" or "SliderRepeat" or "SliderTailCircle" or "SliderTick":
                {
                    bool acierto = r.IsHit();
                    if (acierto)
                    {
                        Total += objeto == "SliderTick" ? 10 : 30;
                        Combo++;
                    }
                    else if (objeto != "SliderTailCircle" && r.BreaksCombo()) Combo = 0;
                    break;
                }
                case "SpinnerTick":
                    if (r.IsHit()) Total += 100;
                    break;
                case "SpinnerBonusTick":
                    if (r.IsHit()) Total += 1100;
                    break;
            }
            ComboMaximo = Math.Max(ComboMaximo, Combo);
        }
    }

    /// <summary>
    /// osu!taiko (wiki ScoreV1/osu!taiko y TaikoLegacyScoreSimulator, adaptado a los juicios del replay):
    ///   - nota: 300 (GREAT) o 150 (GOOD) + bono de combo (ver ConBono); en kiai, el total ×1.2.
    ///     Nota grande con las dos teclas: el doble;
    ///   - redoble: 300 por golpe (×1.2 en kiai); grande: +1/5, y con las dos teclas el doble;
    ///   - swell: 300 por golpe; completo, (300 + bono de combo) × 2.
    /// Combo: solo las notas (un fallo lo corta); redobles y swells no lo tocan.
    /// </summary>
    public sealed class Taiko(int dificultad, double mods, ControlPointInfo puntos)
    {
        public long Total { get; private set; }
        public int Combo { get; private set; }
        public int ComboMaximo { get; private set; }
        int n300, n100, fallos;
        long ultimaNota; // lo que sumó la última nota acertada (si fue grande y con las dos teclas, otra vez)
        bool notaAcertada;
        int ultimoRedoble;
        bool redobleAcertado;

        /// <summary>Precisión de stable en taiko: (GREAT + GOOD / 2) / notas.</summary>
        public double Precision => n300 + n100 + fallos == 0 ? 100 : Math.Round((n300 + n100 * 0.5) * 100 / (n300 + n100 + fallos), 2);

        bool Kiai(double t) => puntos.EffectPointAt(t).KiaiMode;

        /// <summary>Un golpe de redoble contado como stable (GolpesDeRedoble en Stable.cs): no toca el combo.</summary>
        public void SumarRedoble(int puntosDelGolpe) => Total += puntosDelGolpe;

        // Valor + bono de combo (y kiai): la parte del bono, multiplicada por los mods.
        // Fórmula de la wiki (Gameplay/Score/ScoreV1/osu!taiko):
        //   (valor + min((combo antes de la nota − 1) / 10, 10) × piso(n × mods)) × kiai,
        // n = valor / 35 × 2 × (dificultad + 1) (32…96 para GREAT; la mitad para GOOD). Con los mods
        // dentro de piso(n × mods) y el combo "− 1": Feelin Sky (15 replays) a ≤ 0,06 %; con la
        // forma del simulador de lazer (mods sobre el bono ya calculado, sin "− 1") daba +0,8 %.
        long ConBono(int valor, double t)
        {
            int n = valor / 35 * 2 * (dificultad + 1);
            int pasos = Math.Min(Math.Max(Combo - 1, 0) / 10, 10);
            int aumento = valor + pasos * (int)(n * mods);
            return Kiai(t) ? (int)(aumento * 1.2f) : aumento;
        }

        public void Agregar(double t, HitResult r, string objeto)
        {
            switch (objeto)
            {
                case "Hit":
                    notaAcertada = false;
                    if (r == HitResult.Miss)
                    {
                        fallos++;
                        Combo = 0;
                        break;
                    }
                    int valor = r switch { HitResult.Great => 300, HitResult.Ok => 150, _ => 0 };
                    if (valor == 0) break;
                    if (valor == 300) n300++;
                    else n100++;
                    ultimaNota = ConBono(valor, t);
                    Total += ultimaNota;
                    notaAcertada = true;
                    Combo++;
                    break;
                case "Hit.StrongNestedHit": // nota grande: con las dos teclas, el doble
                    if (notaAcertada && r.IsHit()) Total += ultimaNota;
                    notaAcertada = false;
                    break;
                case "DrumRollTick":
                    redobleAcertado = r.IsHit();
                    if (!redobleAcertado) break;
                    ultimoRedoble = Kiai(t) ? (int)(300 * 1.2f) : 300;
                    Total += ultimoRedoble;
                    break;
                case "DrumRollTick.StrongNestedHit": // redoble grande: +1/5; con las dos teclas, el doble
                    if (!redobleAcertado) break;
                    int fuerte = ultimoRedoble + ultimoRedoble / 5;
                    Total += fuerte - ultimoRedoble;
                    if (r.IsHit()) Total += fuerte;
                    redobleAcertado = false;
                    break;
                case "SwellTick":
                    if (r.IsHit()) Total += 300;
                    break;
                case "Swell":
                    if (r.IsHit()) Total += 2 * ConBono(300, t);
                    break;
            }
            ComboMaximo = Math.Max(ComboMaximo, Combo);
        }
    }

    /// <summary>
    /// osu!catch: fruta 300 + bono de combo (Math.Max(0, combo − 1) × (300 / 25) × dificultad × mods,
    /// truncado); gota 100; gotita 10; banana 1100. Combo: frutas y gotas lo suben; un fallo de fruta
    /// o de gota lo corta; las gotitas y las bananas no lo tocan.
    /// </summary>
    public sealed class Catch(double dificultad, double mods)
    {
        public long Total { get; private set; }
        public int Combo { get; private set; }
        public int ComboMaximo { get; private set; }
        int atrapadas, falladas; // para la precisión de stable (frutas, gotas y gotitas)

        /// <summary>Precisión de stable en catch: atrapadas / todas (frutas, gotas y gotitas).</summary>
        public double Precision => atrapadas + falladas == 0 ? 100 : Math.Round(atrapadas * 100.0 / (atrapadas + falladas), 2);

        public void Agregar(HitResult r)
        {
            switch (r)
            {
                case HitResult.Great: // fruta
                    // (300 / 25: división entera, como stable; ver CatchLegacyScoreSimulator)
                    Total += 300 + (int)(Math.Max(0, Combo - 1) * (300 / 25 * dificultad * mods));
                    Combo++;
                    atrapadas++;
                    break;
                case HitResult.LargeTickHit: // gota
                    Total += 100;
                    Combo++;
                    atrapadas++;
                    break;
                case HitResult.SmallTickHit: // gotita
                    Total += 10;
                    atrapadas++;
                    break;
                case HitResult.LargeBonus: // banana
                    Total += 1100;
                    break;
                case HitResult.Miss or HitResult.LargeTickMiss:
                    Combo = 0;
                    falladas++;
                    break;
                case HitResult.SmallTickMiss:
                    falladas++;
                    break;
            }
            ComboMaximo = Math.Max(ComboMaximo, Combo);
        }
    }
}
