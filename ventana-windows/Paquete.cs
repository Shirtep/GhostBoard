using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using static OsuMod.Textos;

namespace OsuMod;

/// <summary>
/// La versión empaquetada (instalador o zip portable, la arma herramientas/empaquetar.mjs): trae el programa,
/// el importador (con .NET adentro), node y las páginas, todo en una carpeta. Se reconoce por el
/// paquete.json de esa carpeta; sin él (la versión de desarrollo) nada de esto se usa.
///
/// Lo que no se puede repartir dentro del paquete lo baja la primera vez, de su fuente oficial,
/// a su propia carpeta (así se puede mover la carpeta entera):
///   - tosu (LGPL-3.0), de sus "releases" de GitHub, a tosu\. Después se actualiza solo (su
///     ENABLE_AUTOUPDATE viene activado);
///   - dos paquetes de ppy, de nuget.org (donde ppy los publica):
///       · osu.Game.Resources: trae la letra Torus, que no se puede redistribuir;
///       · osu.Framework.NativeLibs: BASS (audio), gratis solo sin fines comerciales.
///     Solo los usa el importador para osu! y taiko (simula con un lazer sin ventana).
/// Cada archivo se comprueba con el SHA-256 anotado al empaquetar (paquete.json).
/// </summary>
sealed class Paquete
{
    /// <summary>Tus partidas (fuera de la carpeta del programa: actualizar o desinstalar no las borra).</summary>
    public static readonly string CarpetaDatos = Path.Combine(Programa.CarpetaLocal, "datos");

    static readonly string carpetaDescargas = Path.Combine(Programa.CarpetaLocal, "descargas");

    // Sin límite de tiempo: en una conexión lenta, 118 MB tardan más que los 100 s de siempre.
    static readonly HttpClient http = CrearHttp();

    public string Raiz { get; }
    public string Version { get; }
    public string Node => Path.Combine(Raiz, "node", "node.exe");
    public string CarpetaImportador => Path.Combine(Raiz, "importador");
    public string Importador => Path.Combine(CarpetaImportador, "Importador.exe");

    /// <summary>
    /// Dónde se baja tosu: dentro de la carpeta del programa, así si mueves la carpeta tosu va con
    /// ella (pedido del usuario, 2026-12-14). Si la carpeta está en OneDrive, tosu no arrancaría
    /// ahí (ver Servicios.PorQueNoArrancaAhi): entonces va a %LOCALAPPDATA%\GhostBoard\tosu.
    /// </summary>
    public string CarpetaTosu => Servicios.PorQueNoArrancaAhi(Path.Combine(Raiz, "tosu", "tosu.exe")) == null
        ? Path.Combine(Raiz, "tosu")
        : Path.Combine(Programa.CarpetaLocal, "tosu");

    readonly List<Componente> componentes;

    /// <summary>Un paquete de nuget.org y los archivos que se sacan de él (van a la carpeta del importador).</summary>
    sealed record Componente(string Nombre, string Url, List<ArchivoDeComponente> Archivos);

    /// <summary>Dentro: su ruta en el .nupkg (un zip).</summary>
    sealed record ArchivoDeComponente(string Dentro, string Sha256, long Largo);

    Paquete(string raiz, string version, List<Componente> componentes)
    {
        Raiz = raiz;
        Version = version;
        this.componentes = componentes;
    }

    /// <summary>El paquete de esa carpeta, o null si es la versión de desarrollo.</summary>
    public static Paquete? Leer(string raiz)
    {
        string archivo = Path.Combine(raiz, "paquete.json");
        if (!File.Exists(archivo)) return null;
        using var json = JsonDocument.Parse(File.ReadAllText(archivo));
        var r = json.RootElement;
        var componentes = new List<Componente>();
        if (r.TryGetProperty("componentes", out var lista))
        {
            foreach (var c in lista.EnumerateArray())
            {
                var archivos = c.GetProperty("archivos").EnumerateArray()
                    .Select(a => new ArchivoDeComponente(a.GetProperty("dentro").GetString()!, a.GetProperty("sha256").GetString()!,
                        a.GetProperty("largo").GetInt64()))
                    .ToList();
                componentes.Add(new Componente(c.GetProperty("nombre").GetString()!, c.GetProperty("url").GetString()!, archivos));
            }
        }
        return new Paquete(raiz, r.TryGetProperty("version", out var v) ? v.GetString() ?? "?" : "?", componentes);
    }

    // ------------------------------ componentes de ppy ------------------------------

    string Destino(ArchivoDeComponente a) => Path.Combine(CarpetaImportador, Path.GetFileName(a.Dentro));

    bool Listo(ArchivoDeComponente a)
    {
        var info = new FileInfo(Destino(a));
        return info.Exists && info.Length == a.Largo;
    }

    public bool FaltanComponentes => componentes.Any(c => c.Archivos.Any(a => !Listo(a)));

    /// <summary>Baja de nuget.org los paquetes de ppy que falten y saca de ellos sus archivos.</summary>
    public async Task DescargarComponentesAsync(Action<string> avisar, CancellationToken cancelar)
    {
        Directory.CreateDirectory(carpetaDescargas);
        foreach (var c in componentes.Where(c => c.Archivos.Any(a => !Listo(a))))
        {
            string temporal = Path.Combine(carpetaDescargas, Path.GetFileName(new Uri(c.Url).LocalPath));
            await DescargarAsync(c.Url, temporal, T("Descargando {que} de {sitio}", ("que", c.Nombre), ("sitio", "nuget.org")), avisar, cancelar);
            using (var zip = ZipFile.OpenRead(temporal))
            {
                foreach (var a in c.Archivos.Where(a => !Listo(a)))
                {
                    var entrada = zip.GetEntry(a.Dentro) ?? throw new InvalidDataException($"{a.Dentro} no está en {c.Url}");
                    string destino = Destino(a);
                    string parcial = destino + ".descargando";
                    entrada.ExtractToFile(parcial, overwrite: true);
                    if (Sha256(parcial) != a.Sha256)
                    {
                        File.Delete(parcial);
                        throw new InvalidDataException(T("{archivo} no es el esperado (otra huella SHA-256)", ("archivo", Path.GetFileName(destino))));
                    }
                    File.Move(parcial, destino, overwrite: true);
                }
            }
            File.Delete(temporal);
            Registro.Escribir($"componente listo: {c.Nombre}");
        }
    }

    // ------------------------------ tosu ------------------------------

    /// <summary>
    /// Baja la última versión de tosu para Windows (de sus "releases" en GitHub) a esa carpeta
    /// (Servicios.CarpetaTosu). También la usa la versión de desarrollo.
    /// </summary>
    public static async Task DescargarTosuAsync(string carpeta, Action<string> avisar, CancellationToken cancelar)
    {
        avisar(T("Buscando la última versión de tosu…"));
        using var pedido = new HttpRequestMessage(HttpMethod.Get, "https://api.github.com/repos/tosuapp/tosu/releases/latest");
        pedido.Headers.Accept.ParseAdd("application/vnd.github+json");
        using var respuesta = await http.SendAsync(pedido, cancelar);
        respuesta.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await respuesta.Content.ReadAsStringAsync(cancelar));
        var archivo = json.RootElement.GetProperty("assets").EnumerateArray()
            .FirstOrDefault(a => a.GetProperty("name").GetString() is string n && n.StartsWith("tosu-windows-") && n.EndsWith(".zip"));
        if (archivo.ValueKind != JsonValueKind.Object) throw new InvalidDataException(T("la última versión de tosu no trae el .zip de Windows"));
        string nombre = archivo.GetProperty("name").GetString()!;
        string url = archivo.GetProperty("browser_download_url").GetString()!;
        if (!url.StartsWith("https://github.com/tosuapp/tosu/releases/download/")) throw new InvalidDataException($"dirección inesperada: {url}");

        Directory.CreateDirectory(carpetaDescargas);
        string temporal = Path.Combine(carpetaDescargas, nombre);
        await DescargarAsync(url, temporal, T("Descargando {que} de {sitio}", ("que", "tosu"), ("sitio", "GitHub")), avisar, cancelar);
        // GitHub anota la huella de cada archivo ("digest": "sha256:…"); si está, se comprueba.
        if (archivo.TryGetProperty("digest", out var huella) && huella.GetString() is string h && h.StartsWith("sha256:")
            && !string.Equals(h["sha256:".Length..], Sha256(temporal), StringComparison.OrdinalIgnoreCase))
        {
            File.Delete(temporal);
            throw new InvalidDataException(T("{archivo} no es el esperado (otra huella SHA-256)", ("archivo", nombre)));
        }
        ZipFile.ExtractToDirectory(temporal, carpeta, overwriteFiles: true);
        File.Delete(temporal);
        if (Directory.GetFiles(carpeta, "tosu.exe", SearchOption.AllDirectories).Length == 0)
            throw new InvalidDataException($"{nombre} no trae tosu.exe");
        Registro.Escribir($"tosu descargado: {nombre} → {carpeta}");
    }

    // ------------------------------ comunes ------------------------------

    static HttpClient CrearHttp()
    {
        var cliente = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
        cliente.DefaultRequestHeaders.UserAgent.ParseAdd(Programa.Nombre); // la API de GitHub lo pide
        return cliente;
    }

    /// <summary>Baja una dirección a un archivo, avisando el avance ("…: 40 % (118 MB)").</summary>
    static async Task DescargarAsync(string url, string destino, string que, Action<string> avisar, CancellationToken cancelar)
    {
        avisar($"{que}…");
        using var respuesta = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cancelar);
        respuesta.EnsureSuccessStatusCode();
        long? total = respuesta.Content.Headers.ContentLength;
        await using var origen = await respuesta.Content.ReadAsStreamAsync(cancelar);
        await using var archivo = File.Create(destino);
        var bufer = new byte[1 << 16];
        long llevado = 0;
        int leidos;
        var ultimoAviso = DateTime.MinValue;
        while ((leidos = await origen.ReadAsync(bufer, cancelar)) > 0)
        {
            await archivo.WriteAsync(bufer.AsMemory(0, leidos), cancelar);
            llevado += leidos;
            if (DateTime.Now - ultimoAviso < TimeSpan.FromMilliseconds(300)) continue;
            ultimoAviso = DateTime.Now;
            avisar(total > 0 ? $"{que}: {llevado * 100 / total} % ({total / 1048576} MB)" : $"{que}: {llevado / 1048576} MB");
        }
    }

    static string Sha256(string archivo)
    {
        using var flujo = File.OpenRead(archivo);
        return Convert.ToHexString(SHA256.HashData(flujo)).ToLowerInvariant();
    }
}
