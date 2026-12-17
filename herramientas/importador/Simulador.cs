using osu.Game.Beatmaps;
using osu.Game.Rulesets.Mania.Objects;
using osu.Game.Rulesets.Mania.Replays;
using osu.Game.Rulesets.Objects;
using osu.Game.Rulesets.Scoring;

namespace Importador;

/// <summary>Un juicio: en qué momento, a qué objeto, y con qué resultado.</summary>
public record Juicio(double Tiempo, HitObject Objeto, HitResult Resultado);

/// <summary>
/// Simula cómo lazer juzga las notas de mania a partir de las teclas de un replay.
/// Es una traducción de la lógica de lazer (DrawableNote, DrawableHoldNote,
/// DrawableHoldNoteTail, OrderedHitPolicy), pero sin dibujar nada.
/// </summary>
public static class Simulador
{
    public static List<Juicio> Simular(IBeatmap mapa, IReadOnlyList<ManiaReplayFrame> cuadros)
    {
        // Agrupar notas por columna (cada columna se juzga por separado).
        var columnas = mapa.HitObjects.OfType<ManiaHitObject>()
                           .GroupBy(o => o.Column)
                           .ToDictionary(g => g.Key, g => g.OrderBy(o => o.StartTime).Select(ObjetoSim.Crear).ToList());

        // Convertir los cuadros del replay en eventos de presionar/soltar por columna.
        var eventos = new Dictionary<int, List<(double tiempo, bool presiona)>>();
        var anteriores = new HashSet<int>();
        foreach (var cuadro in cuadros)
        {
            var actuales = cuadro.Actions.Select(a => (int)a).ToHashSet();
            foreach (int c in actuales.Except(anteriores)) agregar(c, cuadro.Time, true);
            foreach (int c in anteriores.Except(actuales)) agregar(c, cuadro.Time, false);
            anteriores = actuales;
        }

        void agregar(int columna, double tiempo, bool presiona)
        {
            if (!eventos.TryGetValue(columna, out var lista)) eventos[columna] = lista = new List<(double, bool)>();
            lista.Add((tiempo, presiona));
        }

        var juicios = new List<Juicio>();
        foreach (var (numero, objetos) in columnas)
        {
            var columna = new ColumnaSim(objetos, juicios);
            foreach (var (tiempo, presiona) in eventos.GetValueOrDefault(numero) ?? new List<(double, bool)>())
            {
                columna.AplicarAutomaticos(tiempo);
                if (presiona) columna.Presionar(tiempo);
                else columna.Soltar(tiempo);
            }
            columna.AplicarAutomaticos(double.PositiveInfinity);
        }

        // Ordenar todo por tiempo (estable: respeta el orden dentro de cada columna).
        return juicios.Select((j, i) => (j, i)).OrderBy(x => x.j.Tiempo).ThenBy(x => x.i).Select(x => x.j).ToList();
    }

    // ------------------------------------------------------------------
    //  Objetos simulados
    // ------------------------------------------------------------------

    private abstract class ObjetoSim
    {
        public abstract double Inicio { get; }
        public abstract double Fin { get; }
        public abstract bool TodoJuzgado { get; }

        public static ObjetoSim Crear(ManiaHitObject objeto) => objeto switch
        {
            HoldNote ln => new LNSim(ln),
            Note nota => new NotaSim(nota),
            _ => throw new NotSupportedException(objeto.GetType().Name),
        };
    }

    private sealed class NotaSim(Note nota) : ObjetoSim
    {
        public readonly Note Nota = nota;
        public HitResult? Resultado;
        public override double Inicio => Nota.StartTime;
        public override double Fin => Nota.StartTime;
        public override bool TodoJuzgado => Resultado != null;
    }

    private sealed class LNSim(HoldNote ln) : ObjetoSim
    {
        public readonly HoldNote LN = ln;
        public HitResult? Cabeza, Cuerpo, Cola, Padre;
        public bool Sosteniendo;
        public override double Inicio => LN.StartTime;
        public override double Fin => LN.EndTime;
        public override bool TodoJuzgado => Cabeza != null && Cuerpo != null && Cola != null && Padre != null;
        public bool CuerpoRoto => Cuerpo != null && !Cuerpo.Value.IsHit();
    }

    // ------------------------------------------------------------------
    //  Una columna
    // ------------------------------------------------------------------

    private sealed class ColumnaSim(List<ObjetoSim> objetos, List<Juicio> juicios)
    {
        private int primero; // índice del primer objeto que todavía no está del todo juzgado

        private void Juzgar(double tiempo, HitObject objeto, HitResult resultado) =>
            juicios.Add(new Juicio(tiempo, objeto, resultado));

        // ¿Puede recibir la tecla? Solo si todavía no empezó el siguiente objeto
        // de la columna (OrderedHitPolicy.IsHittable).
        private bool EsGolpeable(int indice, double tiempo) =>
            indice + 1 >= objetos.Count || tiempo < objetos[indice + 1].Inicio;

        private void Avanzar()
        {
            while (primero < objetos.Count && objetos[primero].TodoJuzgado) primero++;
        }

        /// <summary>Fallos automáticos: notas cuyo tiempo ya pasó sin ser tocadas (hasta el momento t).</summary>
        public void AplicarAutomaticos(double t)
        {
            Avanzar();
            for (int i = primero; i < objetos.Count && objetos[i].Inicio - 1000 < t; i++)
            {
                switch (objetos[i])
                {
                    case NotaSim n when n.Resultado == null:
                    {
                        double limite = n.Inicio + n.Nota.HitWindows.WindowFor(HitResult.Meh);
                        if (limite < t)
                        {
                            n.Resultado = HitResult.Miss;
                            Juzgar(limite, n.Nota, HitResult.Miss);
                        }
                        break;
                    }

                    case LNSim l:
                    {
                        double limiteCabeza = l.Inicio + l.LN.Head.HitWindows.WindowFor(HitResult.Meh);
                        if (l.Cabeza == null && limiteCabeza < t)
                        {
                            l.Cabeza = HitResult.Miss;
                            Juzgar(limiteCabeza, l.LN.Head, HitResult.Miss);
                        }

                        // La cola tiene una tolerancia extra (×1.5).
                        double limiteCola = l.Fin + l.LN.Tail.HitWindows.WindowFor(HitResult.Meh) * TailNote.RELEASE_WINDOW_LENIENCE;
                        if (l.Cola == null && limiteCola < t)
                        {
                            l.Cola = HitResult.Miss;
                            Juzgar(limiteCola, l.LN.Tail, HitResult.Miss);
                            ResolverPadre(l, limiteCola);
                        }
                        break;
                    }
                }
            }
            Avanzar();
        }

        /// <summary>Cuando la cola ya tiene resultado, la nota larga entera se resuelve.</summary>
        private void ResolverPadre(LNSim l, double t)
        {
            if (l.Cola == null || l.Padre != null) return;
            bool colaAcertada = l.Cola.Value.IsHit();
            l.Padre = colaAcertada ? HitResult.IgnoreHit : HitResult.IgnoreMiss;
            Juzgar(t, l.LN, l.Padre.Value);
            if (l.Cuerpo == null)
            {
                l.Cuerpo = colaAcertada ? HitResult.IgnoreHit : HitResult.ComboBreak;
                Juzgar(t, l.LN.Body, l.Cuerpo.Value);
            }
        }

        public void Presionar(double t)
        {
            // La tecla se ofrece a los objetos en orden (el más antiguo primero) hasta que uno la toma.
            for (int i = primero; i < objetos.Count; i++)
            {
                var objeto = objetos[i];
                if (objeto.TodoJuzgado || !EsGolpeable(i, t)) continue;

                if (objeto is NotaSim n)
                {
                    var r = n.Nota.HitWindows.ResultFor(t - n.Inicio);
                    if (r == HitResult.None) continue;
                    n.Resultado = r;
                    Juzgar(t, n.Nota, r);
                    if (r.IsHit()) FallarAnteriores(n.Inicio, t);
                    return;
                }

                if (objeto is LNSim l)
                {
                    // Ya no se puede empezar a sostener si pasó la cola y su ventana.
                    if (t > l.Fin && !l.LN.Tail.HitWindows.CanBeHit(t - l.Fin)) continue;

                    double desfase = t - l.Inicio;
                    if (desfase >= -l.LN.Head.HitWindows.WindowFor(HitResult.Miss)) l.Sosteniendo = true;

                    if (l.Cabeza != null) continue; // la cabeza ya estaba juzgada: la tecla sigue de largo
                    var r = l.LN.Head.HitWindows.ResultFor(desfase);
                    if (r == HitResult.None) continue;
                    l.Cabeza = r;
                    Juzgar(t, l.LN.Head, r);
                    if (r.IsHit()) FallarAnteriores(l.Inicio, t);
                    return;
                }
            }
        }

        public void Soltar(double t)
        {
            for (int i = primero; i < objetos.Count; i++)
            {
                if (objetos[i] is not LNSim l || l.TodoJuzgado || !l.Sosteniendo) continue;

                if (l.Cola == null)
                {
                    var r = l.LN.Tail.HitWindows.ResultFor((t - l.Fin) / TailNote.RELEASE_WINDOW_LENIENCE);
                    if (r != HitResult.None)
                    {
                        // Si no acertaste la cabeza o soltaste antes de tiempo, lo máximo es Meh.
                        bool cortada = l.Cabeza == null || !l.Cabeza.Value.IsHit() || l.CuerpoRoto;
                        if (r > HitResult.Meh && cortada) r = HitResult.Meh;
                        l.Cola = r;
                        Juzgar(t, l.LN.Tail, r);
                        if (r.IsHit()) FallarAnteriores(l.Fin, t);
                    }
                }

                // El cuerpo: acertado si la cola se acertó; si no, se rompió la nota larga.
                if (l.Cuerpo == null)
                {
                    bool colaAcertada = l.Cola != null && l.Cola.Value.IsHit();
                    l.Cuerpo = colaAcertada ? HitResult.IgnoreHit : HitResult.ComboBreak;
                    Juzgar(t, l.LN.Body, l.Cuerpo.Value);
                }

                l.Sosteniendo = false;
                ResolverPadre(l, t);
            }
        }

        /// <summary>
        /// "Note lock": al acertar un objeto, todo lo anterior de la columna que
        /// siga sin juzgar se da por fallado (OrderedHitPolicy.HandleHit).
        /// </summary>
        private void FallarAnteriores(double inicioDelAcertado, double t)
        {
            for (int i = primero; i < objetos.Count && objetos[i].Fin < inicioDelAcertado; i++)
            {
                switch (objetos[i])
                {
                    case NotaSim n when n.Resultado == null:
                        n.Resultado = HitResult.Miss;
                        Juzgar(t, n.Nota, HitResult.Miss);
                        break;

                    case LNSim l when !l.TodoJuzgado:
                        if (l.Padre == null) { l.Padre = HitResult.IgnoreMiss; Juzgar(t, l.LN, HitResult.IgnoreMiss); }
                        if (l.Cabeza == null) { l.Cabeza = HitResult.Miss; Juzgar(t, l.LN.Head, HitResult.Miss); }
                        if (l.Cola == null) { l.Cola = HitResult.Miss; Juzgar(t, l.LN.Tail, HitResult.Miss); }
                        if (l.Cuerpo == null) { l.Cuerpo = HitResult.ComboBreak; Juzgar(t, l.LN.Body, HitResult.ComboBreak); }
                        l.Sosteniendo = false;
                        break;
                }
            }
        }
    }
}
