// =====================================================================
//  GHOSTBOARD · el marcador fantasma (programa para Windows)
//
//  Lo mismo que ventana/osu-mod.py en Linux: una ventana de configuración (la "padre") que
//  abre tosu, el grabador y las ventanas que dibujan el marcador, y que al cerrarse cierra todo.
//
//  Uso:  osu-mod.exe              abrir (o traer al frente si ya está abierto)
//        osu-mod.exe --alternar   ocultar/mostrar el marcador encima del juego (para un atajo)
//        osu-mod.exe --salir      cerrar todo
//        osu-mod.exe --demo       empezar con una partida inventada
//
//  Compilar: ventana-windows\compilar.cmd (ver ventana-windows\LEEME.md).
// =====================================================================
using System.IO.Pipes;
using System.Reflection;
using static OsuMod.Textos;

namespace OsuMod;

static class Programa
{
    /// <summary>Lo de esta computadora: registro, WebView2, lo compilado. %LOCALAPPDATA%\GhostBoard</summary>
    public static readonly string CarpetaLocal =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Nombre);

    /// <summary>El nombre que se ve, y el de las carpetas de datos. (El proyecto sigue siendo osu_mod.)</summary>
    public const string Nombre = "GhostBoard";

    /// <summary>El icono, para las ventanas.</summary>
    public static Icon Icono() => new(typeof(Programa).Assembly.GetManifestResourceStream("icono.ico")!);

    const string Tuberia = "osu_mod-marcador";

    [STAThread]
    static int Main(string[] args)
    {
        // Una sola copia: si ya hay una abierta, se le pasan las opciones y esta se cierra.
        using var unica = new Mutex(true, @"Local\osu_mod-marcador", out bool primera);
        if (!primera) return MandarALaQueYaEsta(args);
        if (args.Contains("--alternar") || args.Contains("--salir")) return 1; // no estaba abierto

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Textos.Poner(new Ajustes().Texto("idiomaPrograma"));

        string? raiz = BuscarCarpetaDelProyecto();
        if (raiz == null)
        {
            // La versión empaquetada abierta desde dentro del zip: Windows saca solo el .exe a una
            // carpeta temporal, sin el resto de los archivos.
            string mensaje = EsDeDesarrollo
                ? "No encontré la carpeta del proyecto (la que tiene servicios\\grabador.mjs).\n" +
                  "Vuelve a compilar con ventana-windows\\compilar.cmd."
                : T("Faltan archivos del programa.\n\n" +
                  "Si lo abriste desde dentro del zip, primero descomprímelo: clic derecho en el zip → " +
                  "«Extraer todo…», y abre «GhostBoard.exe» desde la carpeta que se crea.");
            MessageBox.Show(mensaje, Nombre, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        Registro.Empezar();
        var configuracion = new Configuracion(raiz, demo: args.Contains("--demo"));
        EscucharOtrasCopias(configuracion);
        Application.Run(configuracion);
        return 0;
    }

    /// <summary>
    /// La carpeta del proyecto (servicios/, overlays/, datos/). Hacia arriba desde el programa o,
    /// si se compiló en otra carpeta (compilar.cmd), la que quedó anotada al compilar.
    /// OSU_MOD_RAIZ la cambia.
    /// </summary>
    static string? BuscarCarpetaDelProyecto()
    {
        static bool EsElProyecto(string? carpeta) => carpeta != null && File.Exists(Path.Combine(carpeta, "servicios", "grabador.mjs"));
        string? elegida = Environment.GetEnvironmentVariable("OSU_MOD_RAIZ");
        if (EsElProyecto(elegida)) return elegida;
        for (var carpeta = new DirectoryInfo(AppContext.BaseDirectory); carpeta != null; carpeta = carpeta.Parent)
            if (EsElProyecto(carpeta.FullName)) return carpeta.FullName;
        return EsElProyecto(CarpetaAlCompilar) ? CarpetaAlCompilar : null;
    }

    /// <summary>La carpeta del proyecto anotada al compilar (null en la versión empaquetada).</summary>
    static string? CarpetaAlCompilar => typeof(Programa).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
        .FirstOrDefault(a => a.Key == "CarpetaProyecto")?.Value;

    static bool EsDeDesarrollo => CarpetaAlCompilar != null;

    // Las otras copias (por ejemplo, el atajo de --alternar) mandan sus opciones por una tubería
    // con nombre, solo de tu usuario.
    static void EscucharOtrasCopias(Configuracion configuracion)
    {
        var hilo = new Thread(() =>
        {
            while (true)
            {
                try
                {
                    using var tubo = new NamedPipeServerStream(Tuberia, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                        PipeOptions.CurrentUserOnly);
                    tubo.WaitForConnection();
                    using var lector = new StreamReader(tubo, leaveOpen: true);
                    using var escritor = new StreamWriter(tubo, leaveOpen: true) { AutoFlush = true };
                    string orden = lector.ReadLine() ?? "";
                    string respuesta = configuracion.IsHandleCreated
                        ? (string)configuracion.Invoke(new Func<string>(() => configuracion.Ordenar(orden)))
                        : "todavía abriéndose";
                    escritor.WriteLine(respuesta);
                }
                catch (Exception error)
                {
                    Registro.Escribir($"otra copia: {error.Message}");
                    Thread.Sleep(500);
                }
            }
        })
        { IsBackground = true, Name = "otras copias" };
        hilo.Start();
    }

    static int MandarALaQueYaEsta(string[] args)
    {
        try
        {
            Win32.AllowSetForegroundWindow(-1); // que la otra copia pueda pasar al frente
            using var tubo = new NamedPipeClientStream(".", Tuberia, PipeDirection.InOut, PipeOptions.CurrentUserOnly);
            tubo.Connect(3000);
            using var escritor = new StreamWriter(tubo, leaveOpen: true) { AutoFlush = true };
            using var lector = new StreamReader(tubo, leaveOpen: true);
            escritor.WriteLine(string.Join(' ', args));
            lector.ReadLine();
            return 0;
        }
        catch
        {
            return 1;
        }
    }
}
