using osu.Framework;
using osu.Framework.Platform;
using osu.Framework.Screens;
using osu.Game;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.Formats;
using osu.Game.Configuration;
using osu.Game.Database;
using osu.Game.IO;
using osu.Game.Rulesets.Judgements;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Scoring;
using osu.Game.Scoring;
using osu.Game.Screens;
using osu.Game.Screens.Play;
using osu.Game.Tests.Visual;

namespace Importador;

/// <summary>Un replay para reproducir. Sin <see cref="Mods"/>, los que trae el replay.</summary>
record ReplayPendiente(string RutaMapa, string RutaReplay, IReadOnlyList<Mod>? Mods, Action<ResultadoSimulacion, Score> AlTerminar, Action<Exception> AlFallar);

/// <summary>
/// Reproduce replays de osu! estándar, taiko y catch con el código de lazer, SIN VENTANA
/// (como sus pruebas automáticas: ReplayStabilityTestScene). En mania se usa el simulador
/// propio (Simulador.cs), que es más rápido y exacto.
///
/// Es un lazer aparte, con su propia carpeta (nunca la tuya): ver <see cref="Carpeta"/>.
/// No se conecta a internet ni toca el juego, y no suena (ver Aligerar). El reloj no es real:
/// la canción avanza tan rápido como pueda el procesador (~5 s por 5 minutos de canción).
/// </summary>
static class LazerSinVentana
{
    /// <summary>
    /// Dónde guarda sus cosas (caché de sombreadores, registros). De cada computadora:
    /// %LOCALAPPDATA%\GhostBoard en Windows, ~/.local/share/osu_mod en Linux.
    /// </summary>
    public static string Carpeta => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        OperatingSystem.IsWindows() ? "GhostBoard" : "osu_mod");

    public static void Reproducir(IReadOnlyList<ReplayPendiente> pendientes)
    {
        if (pendientes.Count == 0) return;
        Directory.CreateDirectory(Carpeta);
        BorrarRegistrosViejos();

        // Si otro importador ya está usando la carpeta (por ejemplo, cambiaste de mapa mientras se
        // reproducían replays largos), este usa una aparte y la borra al terminar: dos lazer en la
        // misma carpeta podrían chocar.
        FileStream? candado = null;
        try
        {
            candado = new FileStream(Path.Combine(Carpeta, "en-uso"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException)
        {
            // ocupada
        }
        string nombre = candado != null ? "lazer-sin-ventana" : $"lazer-sin-ventana-{Environment.ProcessId}";

        // El lazer sin ventana guarda en "./headless/<nombre>" de la carpeta actual.
        string antes = Environment.CurrentDirectory;
        Environment.CurrentDirectory = Carpeta;
        try
        {
            using var host = new HostSinVentana(nombre);
            host.Run(new Reproductor(pendientes));
        }
        finally
        {
            Environment.CurrentDirectory = antes;
            if (candado != null) candado.Dispose();
            else
            {
                try
                {
                    Directory.Delete(Path.Combine(Carpeta, "headless", nombre), recursive: true);
                }
                catch
                {
                    // no importa
                }
            }
        }
    }

    // Cuántos cuadros por segundo de juego simula. Los juicios no dependen de esto: lazer
    // (FrameStabilityContainer) parte cada cuadro en pasos de juego de 1/60 s como mucho. Lo que
    // cambia es cuántas veces se actualiza todo lo demás. Medido el 2026-11-30 (Evreka, Lemon en
    // osu! y taiko, lastendconductor con DT): 10, 30, 60 y 120 dan los mismos juicios (ruido de
    // ±0.4 % entre corridas, igual con cualquier valor). Evreka, 8 replays: 120 → 303 s, 60 → 162,
    // 30 (lo que trae el lazer sin ventana) → 86, 10 → 40, 4 → 34. Se usa 10.
    // OSU_MOD_FPS lo cambia (para pruebas).
    static double CuadrosPorSegundo => double.TryParse(Environment.GetEnvironmentVariable("OSU_MOD_FPS"), out double f) && f > 0 ? f : 10;

    /// <summary>El lazer sin ventana con su propio paso de reloj (ver CuadrosPorSegundo).</summary>
    sealed class HostSinVentana(string nombre) : HeadlessGameHost(nombre, new HostOptions(), realtime: false)
    {
        protected override void SetupForRun()
        {
            base.SetupForRun();
            // Su reloj (HeadlessGameHost.FastClock) avanza un paso fijo ("increment") por cuadro.
            // No hay opción para cambiarlo: se cambia el campo directamente.
            const System.Reflection.BindingFlags privado = System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic;
            var reloj = typeof(HeadlessGameHost).GetField("customClock", privado)?.GetValue(this) as osu.Framework.Timing.FramedClock;
            var fuente = reloj?.Source;
            var paso = fuente?.GetType().GetField("increment", privado);
            // Si una versión nueva de osu!framework lo cambia, se sigue con el de fábrica (30 por
            // segundo): da lo mismo, solo tarda ~2 veces más.
            if (paso == null)
            {
                Console.WriteLine("Aviso: no se pudo cambiar el reloj del lazer sin ventana (sigue a 30 cuadros/s).");
                return;
            }
            paso.SetValue(fuente, 1000 / CuadrosPorSegundo);
        }
    }

    // lazer escribe 3 registros por arranque: se borran los de más de una semana.
    static void BorrarRegistrosViejos()
    {
        string registros = Path.Combine(Carpeta, "headless", "lazer-sin-ventana", "logs");
        if (!Directory.Exists(registros)) return;
        foreach (string archivo in Directory.GetFiles(registros))
        {
            try
            {
                if (File.GetLastWriteTime(archivo) < DateTime.Now.AddDays(-7)) File.Delete(archivo);
            }
            catch
            {
                // no importa
            }
        }
    }

    /// <summary>El "juego": pone cada replay en pantalla, uno tras otro, y anota cada juicio.</summary>
    partial class Reproductor(IReadOnlyList<ReplayPendiente> pendientes) : OsuGameBase
    {
        int siguiente;
        ReplayPendiente? actual;
        ReplayPlayer? jugador;
        Score? replay;
        OsuScreenStack pila = null!;
        Curva curva = new();
        readonly Dictionary<HitResult, int> conteo = new();
        readonly List<(double, HitResult, string)> secuencia = new(); // cada juicio en orden, con su objeto (ScoreV1 de stable)
        DateTime inicio;

        // Sin esto, lazer descarga al arrancar una base de datos de mapas de 87 MB (online.db)
        // que aquí no hace falta.
        protected override IBeatmapUpdater CreateBeatmapUpdater() => new SinActualizarMapas();

        protected override void LoadComplete()
        {
            base.LoadComplete();
            Aligerar();
            Add(pila = new OsuScreenStack());
            Empezar();
        }

        // Solo interesan los juicios: todo lo demás se apaga.
        void Aligerar()
        {
            // SIN SONIDO. lazer abre la tarjeta de sonido de verdad (la de siempre del sistema) y
            // los hitsounds sonaban acelerados ~30 veces: ruido blanco fuerte mientras jugabas
            // (2026-11-30). El volumen general en 0 silencia todo, como bajar "Master" en lazer.
            Audio.Volume.Value = 0;
            Audio.VolumeSample.Value = 0;
            Audio.VolumeTrack.Value = 0;

            // Nada de lo que se ve cambia los juicios: sin HUD (ni marcador, ni barra de vida, ni
            // controles del replay), sin storyboard, sin skin ni sonidos del mapa, sin efectos.
            LocalConfig.SetValue(OsuSetting.HUDVisibilityMode, HUDVisibilityMode.Never);
            LocalConfig.SetValue(OsuSetting.ReplaySettingsOverlay, false);
            LocalConfig.SetValue(OsuSetting.GameplayLeaderboard, false);
            LocalConfig.SetValue(OsuSetting.ShowHealthDisplayWhenCantFail, false);
            LocalConfig.SetValue(OsuSetting.KeyOverlay, false);
            LocalConfig.SetValue(OsuSetting.ShowStoryboard, false);
            LocalConfig.SetValue(OsuSetting.BeatmapSkins, false);
            LocalConfig.SetValue(OsuSetting.BeatmapColours, false);
            LocalConfig.SetValue(OsuSetting.BeatmapHitsounds, false);
            LocalConfig.SetValue(OsuSetting.HitLighting, false);
            LocalConfig.SetValue(OsuSetting.FadePlayfieldWhenHealthLow, false);
            LocalConfig.SetValue(OsuSetting.LightenDuringBreaks, false);
            LocalConfig.SetValue(OsuSetting.DimLevel, 1.0);
        }

        void Empezar()
        {
            while (siguiente < pendientes.Count)
            {
                actual = pendientes[siguiente++];
                try
                {
                    Cargar(actual);
                    return;
                }
                catch (Exception error)
                {
                    actual.AlFallar(error);
                }
            }
            actual = null;
            Exit();
        }

        void Cargar(ReplayPendiente p)
        {
            Beatmap mapa;
            using (var flujo = File.OpenRead(p.RutaMapa))
            using (var lineas = new LineBufferedReader(flujo))
                mapa = new LegacyBeatmapDecoder().Decode(lineas);

            // Un mapa con pista de audio "virtual" (silencio) que sigue al reloj del juego.
            var trabajo = new OsuTestScene.ClockBackedTestWorkingBeatmap(mapa, null!, Clock, Audio);
            using (var flujo = File.OpenRead(p.RutaReplay))
                replay = new DecodificadorReplay(trabajo).Parse(flujo);
            if (p.Mods != null) replay.ScoreInfo.Mods = p.Mods.ToArray();

            Ruleset.Value = replay.ScoreInfo.Ruleset;
            Beatmap.Value = trabajo;
            SelectedMods.Value = replay.ScoreInfo.Mods;

            curva = new Curva();
            conteo.Clear();
            secuencia.Clear();
            inicio = DateTime.Now;
            // Sin resultados, pausa ni reintento; la intro se salta sola (antes de la primera nota no
            // hay juicios: no hace falta simular ese silencio).
            jugador = new ReplayPlayer(replay, new PlayerConfiguration
            {
                ShowResults = false,
                AllowPause = false,
                AllowRestart = false,
                AllowUserInteraction = false,
                ShowLeaderboard = false,
                ShowFailingOverlay = false,
                AllowSkipping = true,
                AutomaticallySkipIntro = true,
            });
            jugador.OnLoadComplete += _ => jugador.GameplayState.ScoreProcessor.NewJudgement += AlJuzgar;
            pila.Push(jugador);
        }

        // Igual que en mania (ver Curva, en Program.cs): una muestra por nota; los ticks de
        // slider, droplets, redobles… se suman a la muestra anterior.
        void AlJuzgar(JudgementResult r)
        {
            conteo[r.Type] = conteo.GetValueOrDefault(r.Type) + 1;
            // El tipo de objeto; los anidados, con el de su padre (taiko: "Hit.StrongNestedHit" y
            // "DrumRollTick.StrongNestedHit" son el golpe fuerte de una nota o de un redoble).
            var tipo = r.HitObject.GetType();
            secuencia.Add((r.TimeAbsolute, r.Type, tipo.DeclaringType != null ? $"{tipo.DeclaringType.Name}.{tipo.Name}" : tipo.Name));
            curva.Agregar(r.TimeAbsolute, r.Type, jugador!.GameplayState.ScoreProcessor);
        }

        protected override void Update()
        {
            base.Update();
            if (actual == null || jugador?.IsLoaded != true) return;

            var estado = jugador.GameplayState;
            bool termino = estado.HasCompleted || estado.HasFailed;
            bool atascado = (DateTime.Now - inicio).TotalSeconds > 120;
            if (!termino && !atascado) return;

            var p = actual;
            try
            {
                if (atascado) throw new Exception("la reproducción tardó demasiado");
                if (estado.HasFailed) throw new Exception("el replay falla antes del final");
                p.AlTerminar(new ResultadoSimulacion(estado.ScoreProcessor.TotalScore.Value, curva.Muestras, replay!.ScoreInfo.Mods,
                    new Dictionary<HitResult, int>(conteo), new List<(double, HitResult, string)>(secuencia)), replay);
            }
            catch (Exception error)
            {
                p.AlFallar(error);
            }

            // Salir de esta partida (devuelve el mapa, el modo y los mods) y pasar a la siguiente.
            jugador.GameplayState.ScoreProcessor.NewJudgement -= AlJuzgar;
            var anterior = jugador;
            jugador = null;
            actual = null;
            anterior.Exit();
            Schedule(Empezar);
        }
    }

    sealed class SinActualizarMapas : IBeatmapUpdater
    {
        public void Queue(Live<BeatmapSetInfo> beatmapSet, MetadataLookupScope lookupScope = MetadataLookupScope.LocalCacheFirst) { }
        public void Process(BeatmapSetInfo beatmapSet, MetadataLookupScope lookupScope = MetadataLookupScope.LocalCacheFirst) { }
        public void ProcessObjectCounts(BeatmapInfo beatmapInfo, MetadataLookupScope lookupScope = MetadataLookupScope.LocalCacheFirst) { }
        public void Dispose() { }
    }
}
