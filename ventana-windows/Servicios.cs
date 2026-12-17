using System.ComponentModel;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using static OsuMod.Textos;

namespace OsuMod;

/// <summary>
/// Los programas que abre el programa: tosu (si no estaba abierto) y el grabador
/// (node servicios/grabador.mjs, que a su vez lanza el importador). Van en un "trabajo" de
/// Windows: al cerrar el programa se cierran todos, aunque se cierre mal.
/// </summary>
sealed class Servicios : IDisposable
{
    public const string DireccionTosu = "http://127.0.0.1:24050/";

    static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(1.5) };
    readonly string raiz;
    readonly Paquete? paquete; // la versión empaquetada (null en la de desarrollo)
    readonly IntPtr trabajo = Win32.CrearTrabajoQueCierraTodo();
    Process? tosu, grabador;

    /// <summary>
    /// Qué pasa con tosu, para la configuración: "falta" (todavía no se descargó), "abierto" (por el
    /// programa), "aparte" (ya estaba abierto) o "fallo" (DetalleTosu dice por qué).
    /// </summary>
    public string EstadoTosu { get; private set; } = "falta";
    public string DetalleTosu { get; private set; } = "";
    public string? VersionTosu { get; private set; }

    /// <summary>
    /// La carpeta del tosu del programa: la baja él, dentro de la suya (Paquete.CarpetaTosu). En la
    /// versión de desarrollo, que está en una carpeta de red: %LOCALAPPDATA%\GhostBoard\tosu.
    /// </summary>
    public string CarpetaTosu => paquete?.CarpetaTosu ?? Path.Combine(Programa.CarpetaLocal, "tosu");

    /// <summary>El tosu.exe del programa (null si todavía no se descargó).</summary>
    public string? RutaTosu => Directory.Exists(CarpetaTosu)
        ? Directory.GetFiles(CarpetaTosu, "tosu.exe", SearchOption.AllDirectories).FirstOrDefault()
        : null;

    void PonerTosu(string estado, string detalle = "")
    {
        EstadoTosu = estado;
        DetalleTosu = detalle;
        Registro.Escribir($"tosu: {estado} {detalle}");
    }

    /// <summary>Por qué no arrancó el grabador (null si no hubo problema).</summary>
    public string? ProblemaGrabador { get; private set; }

    public Servicios(string raiz, Paquete? paquete)
    {
        this.raiz = raiz;
        this.paquete = paquete;
    }

    public async Task AbrirAsync()
    {
        if (await RespondeAsync(DireccionTosu)) PonerTosu("aparte");
        else AbrirTosu();
        if (!await RespondeAsync(Configuracion.Grabador + "/estado")) AbrirGrabador();
        else Registro.Escribir("el grabador ya estaba abierto aparte");
    }

    /// <summary>¿Responde algo en esa dirección? (cualquier respuesta cuenta)</summary>
    public static async Task<bool> RespondeAsync(string direccion)
    {
        try
        {
            using var respuesta = await http.GetAsync(direccion);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public async Task<bool> EsperarGrabadorAsync(TimeSpan maximo)
    {
        var hasta = DateTime.Now + maximo;
        while (DateTime.Now < hasta)
        {
            if (await RespondeAsync(Configuracion.Grabador + "/estado")) return true;
            if (grabador is { HasExited: true })
            {
                ProblemaGrabador ??= T("El grabador se cerró al empezar (código {codigo}). Mira el registro.", ("codigo", grabador.ExitCode));
                return false;
            }
            if (ProblemaGrabador != null) return false;
            await Task.Delay(300);
        }
        ProblemaGrabador ??= T("El grabador no responde. Mira el registro.");
        return false;
    }

    public bool TosuAbiertoPorNosotros => tosu is { HasExited: false };

    /// <summary>Cierra el tosu que abrió el programa (para volver a descargarlo).</summary>
    public void CerrarTosu()
    {
        if (TosuAbiertoPorNosotros)
        {
            tosu!.Kill(entireProcessTree: true);
            tosu.WaitForExit(3000);
        }
        // Cuando tosu se actualiza se cierra y abre otro (ver Revisar): es el que está en nuestra carpeta.
        string? ruta = RutaTosu;
        if (ruta == null) return;
        foreach (var proceso in Process.GetProcessesByName("tosu"))
        {
            try
            {
                if (!string.Equals(proceso.MainModule?.FileName, ruta, StringComparison.OrdinalIgnoreCase)) continue;
                proceso.Kill(entireProcessTree: true);
                proceso.WaitForExit(3000);
            }
            catch
            {
                // se cerró solo, o es de otro usuario
            }
        }
    }

    DateTime ultimaReapertura = DateTime.MinValue;
    int reaperturas; // seguidas, sin que sirvieran
    bool mirandoTosu;

    /// <summary>
    /// Si lazer tarda en arrancar, tosu se queda sin leer las notas hasta que se vuelve a abrir (el
    /// grabador lo nota: "tosuAtascado" en GET /estado; ver servicios/grabador.mjs). Se vuelve a
    /// abrir, como mucho 3 veces seguidas. Solo el que abrió el programa.
    /// </summary>
    public async Task ReabrirTosuSiSeAtascoAsync()
    {
        if (mirandoTosu || EstadoTosu != "abierto") return;
        if (DateTime.Now - ultimaReapertura < TimeSpan.FromSeconds(30)) return;
        mirandoTosu = true;
        try
        {
            using var estado = JsonDocument.Parse(await http.GetStringAsync(Configuracion.Grabador + "/estado"));
            if (!estado.RootElement.TryGetProperty("tosuAtascado", out var atascado) || atascado.ValueKind != JsonValueKind.True)
            {
                reaperturas = 0;
                return;
            }
            if (reaperturas >= 3)
            {
                PonerTosu("fallo", T("no consigue leer osu!lazer, ni volviéndolo a abrir"));
                return;
            }
            reaperturas++;
            ultimaReapertura = DateTime.Now;
            Registro.Escribir("tosu no terminó de leer lazer (carpeta de canciones vacía): se vuelve a abrir");
            CerrarTosu();
            AbrirTosu();
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or JsonException)
        {
            // el grabador no respondió: en la próxima
        }
        finally
        {
            mirandoTosu = false;
        }
    }

    /// <summary>Abre el tosu del programa, si ya se descargó.</summary>
    public void AbrirTosu()
    {
        if (TosuAbiertoPorNosotros) return;
        string? ruta = RutaTosu;
        if (ruta == null)
        {
            PonerTosu("falta");
            return;
        }
        SinAbrirNavegador(Path.GetDirectoryName(ruta)!);
        try
        {
            void AlLeer(string linea)
            {
                // "4.27.0  ┃  00:00:00.297  Starting tosu"
                if (Regex.Match(linea, @"^(\d+\.\d+\.\d+)\s") is { Success: true } m) VersionTosu = m.Groups[1].Value;
                // Por si tosu igual se niega a arrancar ahí (escribe un aviso y se queda esperando).
                if (linea.Contains("from an archive") || linea.Contains("OneDrive folder"))
                    PonerTosu("fallo", T("no arranca en su carpeta ({carpeta}): mueve el programa a otra, fuera de OneDrive y de las carpetas temporales", ("carpeta", CarpetaTosu)));
            }
            PonerTosu("abierto"); // (antes de lanzarlo: el aviso puede llegar enseguida)
            tosu = Lanzar(ruta, "", Path.GetDirectoryName(ruta)!, "tosu", alLeer: AlLeer);
        }
        catch (Exception error)
        {
            PonerTosu("fallo", T("no se pudo abrir {ruta}: {error}", ("ruta", ruta), ("error", error.Message)));
        }
    }

    /// <summary>
    /// tosu abre su página en el navegador cada vez que arranca (OPEN_DASHBOARD_ON_STARTUP, que
    /// viene activado). Abierto por el programa no hace falta (pedido del usuario, 2026-12-01): se
    /// apaga en su tosu.env. Solo esa línea; si el archivo no existe, tosu completa lo demás.
    /// </summary>
    static void SinAbrirNavegador(string carpetaTosu)
    {
        const RegexOptions lineas = RegexOptions.Multiline | RegexOptions.IgnoreCase;
        string archivo = Path.Combine(carpetaTosu, "tosu.env");
        try
        {
            string texto = File.Exists(archivo) ? File.ReadAllText(archivo) : "";
            if (Regex.IsMatch(texto, @"^[ \t]*OPEN_DASHBOARD_ON_STARTUP[ \t]*=[ \t]*false[ \t]*\r?$", lineas)) return;
            texto = Regex.IsMatch(texto, @"^[ \t]*OPEN_DASHBOARD_ON_STARTUP[ \t]*=", lineas)
                ? Regex.Replace(texto, @"^([ \t]*OPEN_DASHBOARD_ON_STARTUP[ \t]*=)[^\r\n]*", "${1}false", lineas)
                : texto + (texto.Length == 0 || texto.EndsWith('\n') ? "" : "\n") + "OPEN_DASHBOARD_ON_STARTUP=false\n";
            File.WriteAllText(archivo, texto);
            Registro.Escribir("tosu: ya no abre su página en el navegador al arrancar (tosu.env)");
        }
        catch (Exception error)
        {
            Registro.Escribir($"no se pudo cambiar tosu.env: {error.Message}");
        }
    }

    /// <summary>
    /// tosu no arranca desde una carpeta temporal (cree que lo abriste sin descomprimir) ni desde
    /// OneDrive: escribe un aviso y se queda esperando, sin abrir su puerto (packages/tosu/src/
    /// index.ts, v4.27.0: compara su ruta con las variables TEMP y OneDrive; probado el
    /// 2026-12-14). En muchas computadoras el Escritorio y Documentos están dentro de OneDrive.
    /// Devuelve por qué no sirve esa ruta, o null si sirve.
    /// </summary>
    public static string? PorQueNoArrancaAhi(string ruta)
    {
        foreach (var (variable, nombre) in new[] { ("TEMP", "una carpeta temporal"), ("OneDrive", "OneDrive") })
        {
            string carpeta = (Environment.GetEnvironmentVariable(variable) ?? "").TrimEnd('\\');
            if (carpeta.Length > 0 && ruta.StartsWith(carpeta + "\\", StringComparison.OrdinalIgnoreCase)) return $"está en {nombre}";
        }
        return null;
    }

    void AbrirGrabador()
    {
        // La versión empaquetada trae su node y su importador (con .NET adentro), y guarda tus
        // partidas fuera de su carpeta (%LOCALAPPDATA%\GhostBoard\datos).
        string node = paquete?.Node ?? BuscarNode();
        var entorno = new Dictionary<string, string> { ["OSU_MOD_IDIOMA"] = Textos.DeWindows };
        if (paquete != null)
        {
            entorno["OSU_MOD_IMPORTADOR"] = paquete.Importador;
            entorno["OSU_MOD_DATOS"] = Path.Combine(Paquete.CarpetaDatos, "partidas");
            entorno["OSU_MOD_EN_LINEA"] = Path.Combine(Paquete.CarpetaDatos, "en-linea");
        }
        try
        {
            grabador = Lanzar(node, "servicios/grabador.mjs", raiz, "grabador", entorno);
        }
        catch (Win32Exception)
        {
            ProblemaGrabador = T("Falta Node.js: instálalo (nodejs.org, versión LTS) y vuelve a abrir el programa.");
        }
        catch (Exception error)
        {
            ProblemaGrabador = T("No se pudo abrir el grabador: {error}", ("error", error.Message));
        }
        if (ProblemaGrabador != null) Registro.Escribir(ProblemaGrabador);
    }

    // node del PATH; si el PATH todavía no lo tiene (recién instalado), donde lo instala su instalador.
    static string BuscarNode()
    {
        string instalado = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        bool enPath = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')
            .Any(c => c.Length > 0 && File.Exists(Path.Combine(c.Trim(), "node.exe")));
        return enPath || !File.Exists(instalado) ? "node" : instalado;
    }

    Process Lanzar(string archivo, string argumentos, string carpeta, string nombre, Dictionary<string, string>? entorno = null,
                   Action<string>? alLeer = null)
    {
        var proceso = new Process
        {
            StartInfo = new ProcessStartInfo(archivo, argumentos)
            {
                WorkingDirectory = carpeta,
                UseShellExecute = false,
                CreateNoWindow = true, // sin ventana de consola
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            },
            EnableRaisingEvents = true,
        };
        foreach (var (clave, valor) in entorno ?? []) proceso.StartInfo.Environment[clave] = valor;
        void Anotar(object _, DataReceivedEventArgs e)
        {
            if (e.Data == null) return;
            string linea = SinColores(e.Data);
            Registro.Escribir($"[{nombre}] {linea}");
            alLeer?.Invoke(linea);
        }
        proceso.OutputDataReceived += Anotar;
        proceso.ErrorDataReceived += Anotar;
        proceso.Exited += (_, _) => Registro.Escribir($"[{nombre}] terminó (código {proceso.ExitCode})");
        proceso.Start();
        Win32.AssignProcessToJobObject(trabajo, proceso.Handle);
        proceso.BeginOutputReadLine();
        proceso.BeginErrorReadLine();
        Registro.Escribir($"abierto {nombre}: {archivo} {argumentos}");
        return proceso;
    }

    /// <summary>Si tosu (abierto por nosotros) se cerró, decirlo.</summary>
    public void Revisar()
    {
        // Con código 0 se cerró él solo: tosu se actualiza solo y se vuelve a abrir (probado el
        // 2026-12-14: 4.26.3 → 4.27.0, "Restarting program to apply updates"). El nuevo sigue en
        // el "trabajo" de Windows: al cerrar el programa se cierra igual.
        if (tosu is { HasExited: true } && EstadoTosu == "abierto" && tosu.ExitCode != 0)
            PonerTosu("fallo", T("se cerró (código {codigo}): mira el registro", ("codigo", tosu.ExitCode)));
    }

    static string SinColores(string texto) => Regex.Replace(texto, @"\x1B\[[0-9;]*[A-Za-z]", "");

    public void Dispose()
    {
        foreach (var proceso in new[] { grabador, tosu })
        {
            try
            {
                if (proceso is { HasExited: false }) proceso.Kill(entireProcessTree: true);
            }
            catch
            {
                // ya se cerró
            }
        }
        // Cerrar el trabajo cierra lo que quede (por ejemplo, un importador a medias).
        CloseHandle(trabajo);
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);
}

/// <summary>
/// El registro del programa (y de tosu y el grabador): %LOCALAPPDATA%\GhostBoard\osu-mod.log.
/// El de la vez anterior queda como osu-mod.anterior.log.
/// </summary>
static class Registro
{
    public static readonly string Archivo = Path.Combine(Programa.CarpetaLocal, "osu-mod.log");
    static readonly object candado = new();

    public static void Empezar()
    {
        Directory.CreateDirectory(Programa.CarpetaLocal);
        try
        {
            if (File.Exists(Archivo)) File.Move(Archivo, Path.ChangeExtension(Archivo, ".anterior.log"), overwrite: true);
        }
        catch
        {
            // otro lo tiene abierto: se sigue escribiendo al final
        }
    }

    public static void Escribir(string texto)
    {
        lock (candado)
        {
            try
            {
                File.AppendAllText(Archivo, $"{DateTime.Now:HH:mm:ss} {texto}{Environment.NewLine}");
            }
            catch
            {
                // sin registro no pasa nada
            }
        }
    }
}
