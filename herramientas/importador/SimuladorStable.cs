using osu.Game.Beatmaps;
using osu.Game.Rulesets.Mania.Objects;
using osu.Game.Rulesets.Mania.Replays;
using osu.Game.Rulesets.Objects;
using osu.Game.Rulesets.Scoring;

namespace Importador;

/// <summary>
/// osu!mania como lo juzga osu! STABLE (ScoreV1), para los fantasmas de stable. Lo que cambia
/// respecto de lazer (Simulador.cs), según la wiki (Gameplay/Judgement/osu!mania y
/// Gameplay/Score/ScoreV1/osu!mania):
///   - una nota larga es UN juicio, que combina el error al presionar y al soltar;
///   - no hay MEH tardío: una nota sin tocar es fallo al pasar la ventana de OK;
///   - el puntaje es ScoreV1 (hasta 1 000 000), con su "bonus" que baja con los juicios malos.
/// Las ventanas de tiempo son las de stable que ya trae lazer con el mod Classic
/// (ManiaHitWindows con ClassicModActive: OD, HR/EZ, velocidad y mapas convertidos).
/// </summary>
public static class SimuladorStable
{
    /// <summary>
    /// Un juicio de stable: en qué momento y con qué resultado (Perfect = MAX/320). En las notas
    /// largas, Ticks = combo extra por mantenerla. ComboBreak = soltaste antes una nota larga: corta
    /// el combo pero no es un juicio.
    /// </summary>
    public record JuicioStable(double Tiempo, HitResult Resultado, int Ticks = 0);

    /// <summary>
    /// Combo extra de las notas largas: en stable, mantener una nota larga suma combo. Medido el
    /// 2026-12-01 con las partidas sin fallos de Data\r: ~1 por cada 100 ms mantenidos (en Lancelot
    /// [MAXIMUM], 166 a 177 según el jugador, contra 175 de este cálculo). Es solo para el combo que
    /// se ve: no cambia el puntaje.
    /// </summary>
    const double MsPorTick = 100;

    public static List<JuicioStable> Simular(IBeatmap mapa, IReadOnlyList<ManiaReplayFrame> cuadros)
    {
        var columnas = mapa.HitObjects.OfType<ManiaHitObject>()
                           .GroupBy(o => o.Column)
                           .ToDictionary(g => g.Key, g => g.OrderBy(o => o.StartTime).Select(o => new Objeto(o)).ToList());

        // Presionar/soltar por columna, a partir de los cuadros del replay.
        var eventos = new Dictionary<int, List<(double tiempo, bool presiona)>>();
        var anteriores = new HashSet<int>();
        foreach (var cuadro in cuadros)
        {
            var actuales = cuadro.Actions.Select(a => (int)a).ToHashSet();
            foreach (int c in actuales.Except(anteriores)) Agregar(c, cuadro.Time, true);
            foreach (int c in anteriores.Except(actuales)) Agregar(c, cuadro.Time, false);
            anteriores = actuales;
        }

        void Agregar(int columna, double tiempo, bool presiona)
        {
            if (!eventos.TryGetValue(columna, out var lista)) eventos[columna] = lista = new List<(double, bool)>();
            lista.Add((tiempo, presiona));
        }

        var juicios = new List<JuicioStable>();
        foreach (var (numero, objetos) in columnas)
        {
            var columna = new Columna(objetos, juicios);
            foreach (var (tiempo, presiona) in eventos.GetValueOrDefault(numero) ?? new List<(double, bool)>())
            {
                if (presiona) columna.Presionar(tiempo);
                else columna.Soltar(tiempo);
            }
            columna.Automaticos(double.PositiveInfinity);
        }

        return juicios.Select((j, i) => (j, i)).OrderBy(x => x.j.Tiempo).ThenBy(x => x.i).Select(x => x.j).ToList();
    }

    // ------------------------------------------------------------------
    //  Ventanas: el error máximo de cada juicio, en ms enteros. (lazer guarda floor(ventana) + 0.5,
    //  para comparar errores sin redondear; stable redondea el error y trunca la ventana.)
    // ------------------------------------------------------------------

    static double Maximo(HitWindows ventanas, HitResult r) => ventanas.WindowFor(r) - 0.5;

    static double Error(double desfase) => Math.Round(Math.Abs(desfase), MidpointRounding.AwayFromZero);

    /// <summary>Una nota normal: el juicio según el desfase (negativo = antes de tiempo).</summary>
    static HitResult JuicioDeNota(HitWindows v, double desfase)
    {
        double e = Error(desfase);
        if (e <= Maximo(v, HitResult.Perfect)) return HitResult.Perfect;
        if (e <= Maximo(v, HitResult.Great)) return HitResult.Great;
        if (e <= Maximo(v, HitResult.Good)) return HitResult.Good;
        if (e <= Maximo(v, HitResult.Ok)) return HitResult.Ok;
        // MEH solo antes de tiempo: tarde, pasada la ventana de OK, ya es fallo.
        if (desfase < 0 && e <= Maximo(v, HitResult.Meh)) return HitResult.Meh;
        return HitResult.Miss;
    }

    // ------------------------------------------------------------------
    //  Objetos y columnas
    // ------------------------------------------------------------------

    sealed class Objeto(ManiaHitObject objeto)
    {
        public readonly ManiaHitObject HitObject = objeto;
        public readonly HoldNote? Larga = objeto as HoldNote;
        public HitWindows Ventanas => Larga != null ? Larga.Head.HitWindows : HitObject.HitWindows;
        public double Inicio => HitObject.StartTime;
        public double Fin => Larga?.EndTime ?? HitObject.StartTime;

        // Solo notas largas:
        public double? ErrorCabeza; // presionaste a tiempo la cabeza (su error, en ms)
        public bool CabezaFallada; // no la presionaste a tiempo (o demasiado pronto)
        public bool SoltoAntes; // soltaste durante el cuerpo, antes de la ventana de la cola
        public bool Sosteniendo;
        public double DesdeCuando; // cuándo empezaste a mantenerla esta vez
        public double Mantenida; // ms mantenidos dentro de la nota (para los ticks de combo)

        public void Acumular(double hasta)
        {
            if (Sosteniendo) Mantenida += Math.Max(0, Math.Min(hasta, Fin) - Math.Max(DesdeCuando, Inicio));
        }

        public int Ticks => (int)Math.Floor(Mantenida / MsPorTick);
    }

    sealed class Columna(List<Objeto> objetos, List<JuicioStable> juicios)
    {
        int siguiente; // el primer objeto sin juzgar (en stable se juzgan en orden)

        Objeto? Actual => siguiente < objetos.Count ? objetos[siguiente] : null;

        void Juzgar(double t, HitResult r, int ticks = 0)
        {
            juicios.Add(new JuicioStable(t, r, ticks));
            siguiente++;
        }

        /// <summary>Lo que se juzga solo con el paso del tiempo (hasta el momento t).</summary>
        public void Automaticos(double t)
        {
            while (Actual is Objeto o)
            {
                double ok = Maximo(o.Ventanas, HitResult.Ok);
                if (o.Larga == null)
                {
                    if (o.Inicio + ok >= t) return;
                    Juzgar(o.Inicio + ok, HitResult.Miss); // no la tocaste
                    continue;
                }

                if (o.ErrorCabeza == null && !o.CabezaFallada && o.Inicio + ok < t)
                {
                    o.CabezaFallada = true; // no la presionaste a tiempo: se corta el combo
                    juicios.Add(new JuicioStable(o.Inicio + ok, HitResult.ComboBreak));
                }
                double limite = o.Fin + ok; // fin de la ventana tardía de la cola
                if (limite >= t) return;
                // Seguías sosteniendo al pasar la ventana: se juzga como si soltaras en el límite.
                if (o.Sosteniendo)
                {
                    o.Acumular(limite);
                    o.Sosteniendo = false;
                    var r = JuicioDeLarga(o, ok);
                    Juzgar(limite, r, r == HitResult.Miss ? 0 : o.Ticks);
                }
                else Juzgar(limite, HitResult.Miss); // no tenías la tecla en la ventana de la cola
            }
        }

        public void Presionar(double t)
        {
            Automaticos(t);
            if (Actual is not Objeto o) return;
            double desfase = t - o.Inicio;
            if (desfase < -Maximo(o.Ventanas, HitResult.Miss)) return; // demasiado pronto: no cuenta

            if (o.Larga == null)
            {
                Juzgar(t, JuicioDeNota(o.Ventanas, desfase));
                return;
            }

            if (o.ErrorCabeza == null && !o.CabezaFallada)
            {
                var cabeza = JuicioDeNota(o.Ventanas, desfase);
                if (cabeza == HitResult.Miss)
                {
                    o.CabezaFallada = true;
                    juicios.Add(new JuicioStable(t, HitResult.ComboBreak));
                }
                else o.ErrorCabeza = Error(desfase);
            }
            o.Sosteniendo = true;
            o.DesdeCuando = t;
        }

        public void Soltar(double t)
        {
            Automaticos(t);
            if (Actual is not Objeto { Larga: not null, Sosteniendo: true } o) return;
            o.Acumular(t);
            o.Sosteniendo = false;
            double meh = Maximo(o.Ventanas, HitResult.Meh);
            if (t < o.Fin - meh)
            {
                // En el cuerpo: corta el combo, y lo mejor que queda es MEH (si vuelves a presionar).
                if (!o.SoltoAntes && o.ErrorCabeza != null) juicios.Add(new JuicioStable(t, HitResult.ComboBreak));
                o.SoltoAntes = true;
                return;
            }
            var r = JuicioDeLarga(o, Error(t - o.Fin));
            Juzgar(t, r, o.Ticks);
        }

        /// <summary>Una nota larga: un solo juicio con el error de la cabeza y la suma de los dos.</summary>
        static HitResult JuicioDeLarga(Objeto o, double errorCola)
        {
            if (o.SoltoAntes || o.CabezaFallada || o.ErrorCabeza is not double cabeza) return HitResult.Meh;
            double suma = cabeza + errorCola;
            var v = o.Ventanas;
            if (cabeza <= Maximo(v, HitResult.Perfect) * 1.2 && suma <= Maximo(v, HitResult.Perfect) * 2.4) return HitResult.Perfect;
            if (cabeza <= Maximo(v, HitResult.Great) * 1.1 && suma <= Maximo(v, HitResult.Great) * 2.2) return HitResult.Great;
            if (cabeza <= Maximo(v, HitResult.Good) && suma <= Maximo(v, HitResult.Good) * 2) return HitResult.Good;
            if (cabeza <= Maximo(v, HitResult.Ok) && suma <= Maximo(v, HitResult.Ok) * 2) return HitResult.Ok;
            return HitResult.Meh;
        }
    }

    // ------------------------------------------------------------------
    //  ScoreV1 de mania (wiki: Gameplay/Score/ScoreV1/osu!mania)
    //    BaseScore  = (1 000 000 × multiplicador × 0.5 / notas) × (valor / 320)
    //    BonusScore = (1 000 000 × multiplicador × 0.5 / notas) × (valorBonus × √bonus / 320)
    //    bonus = bonus + sube − castigo, entre 0 y 100 (empieza en 100; un fallo lo deja en 0)
    // ------------------------------------------------------------------

    static (int Valor, int ValorBonus, int Sube, double Castigo) Tabla(HitResult r) => r switch
    {
        HitResult.Perfect => (320, 32, 2, 0),
        HitResult.Great => (300, 32, 1, 0),
        HitResult.Good => (200, 16, 0, 8),
        HitResult.Ok => (100, 8, 0, 24),
        HitResult.Meh => (50, 4, 0, 44),
        _ => (0, 0, 0, double.PositiveInfinity),
    };

    /// <summary>Lleva el puntaje, la precisión y el combo de stable juicio a juicio.</summary>
    public sealed class Puntaje(int notas, double multiplicador)
    {
        readonly double unidad = 1_000_000 * multiplicador * 0.5 / Math.Max(1, notas);
        double bonus = 100, suma;
        int puntos, juzgadas;

        public double Total => Math.Round(suma, MidpointRounding.AwayFromZero);
        public int Combo { get; private set; }
        public int ComboMaximo { get; private set; }
        public int Juicios => juzgadas;

        /// <summary>Precisión de stable: (50·n50 + 100·n100 + 200·n200 + 300·(n300 + MAX)) / (300 · notas).</summary>
        public double Precision => juzgadas == 0 ? 100 : Math.Round(puntos * 100.0 / (300.0 * juzgadas), 2);

        public void Agregar(JuicioStable j)
        {
            var r = j.Resultado;
            if (r == HitResult.ComboBreak)
            {
                Combo = 0; // (no es un juicio: ni puntaje ni cuenta como nota)
                return;
            }
            var (valor, valorBonus, sube, castigo) = Tabla(r);
            bonus = Math.Clamp(bonus + sube - castigo, 0, 100);
            suma += unidad * valor / 320 + unidad * valorBonus * Math.Sqrt(bonus) / 320;
            puntos += r switch { HitResult.Perfect or HitResult.Great => 300, HitResult.Good => 200, HitResult.Ok => 100, HitResult.Meh => 50, _ => 0 };
            juzgadas++;
            Combo = r == HitResult.Miss ? 0 : Combo + 1 + j.Ticks;
            ComboMaximo = Math.Max(ComboMaximo, Combo);
        }
    }
}
