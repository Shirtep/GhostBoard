using osu.Framework.Platform;
using osu.Game.Beatmaps;
using osu.Game.Database;
using osu.Game.Extensions;
using osu.Game.Rulesets;
using osu.Game.Scoring;
using osu.Game.Skinning;
using Realms;

namespace Importador;

/// <summary>
/// Lee los puntajes guardados en lazer. Trabaja siempre sobre una COPIA de la
/// base de datos (client.realm) en una carpeta temporal: nunca toca la original.
/// </summary>
public sealed class LectorLazer : IDisposable
{
    private readonly string carpetaTemporal;
    // Lo normal: la base abierta con el código de lazer (RealmAccess, que también la pone al día si
    // es de un lazer más viejo). Si es de un lazer más NUEVO, se abre a nuestra manera (configuracionPropia).
    private RealmAccess? realm;
    private RealmConfiguration? configuracionPropia;

    /// <summary>
    /// La base era de un lazer más nuevo que las librerías del importador y se leyó a nuestra manera
    /// (ver <see cref="AbrirAMiManera"/>). Funciona, pero conviene actualizar las librerías.
    /// </summary>
    public bool LeidaSinEstarAlDia => configuracionPropia != null;

    /// <summary>
    /// Carpeta de datos de lazer: client.realm, files/ y game.ini. Es la base, salvo que hayas
    /// movido los datos (ver <see cref="CarpetaDeDatos"/>).
    /// </summary>
    public string CarpetaLazer { get; }

    /// <summary>Donde lazer busca primero (framework.ini, storage.ini). Ver <see cref="BasePorDefecto"/>.</summary>
    public string CarpetaBase { get; }

    public LectorLazer(string carpetaBase)
    {
        CarpetaBase = carpetaBase;
        CarpetaLazer = CarpetaDeDatos(carpetaBase);
        carpetaTemporal = Path.Combine(Path.GetTempPath(), "osu_mod-importador-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(carpetaTemporal);
        Copiar("client.realm");
        realm = new RealmAccess(new NativeStorage(carpetaTemporal), "client.realm");
        try
        {
            // lazer la apartó por ser de una versión más nueva (y siguió con una vacía).
            if (Directory.EnumerateFiles(carpetaTemporal, "*newer_version*").Any())
                AbrirAMiManera();
            ComprobarQueSeLeyo();
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    /// <summary>
    /// Copia client.realm de lazer a la carpeta temporal, con ese nombre. Nunca se toca el original.
    /// </summary>
    void Copiar(string nombre)
    {
        string original = Path.Combine(CarpetaLazer, "client.realm"), copia = Path.Combine(carpetaTemporal, nombre);
        if (OperatingSystem.IsWindows())
        {
            // En Windows, File.Copy no puede abrir un archivo que otro programa (lazer abierto)
            // tiene abierto para escribir: se lee dejándolo seguir (FileShare.ReadWrite).
            using var desde = new FileStream(original, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var hacia = File.Create(copia);
            desde.CopyTo(hacia);
        }
        else File.Copy(original, copia); // Linux: como siempre
    }

    /// <summary>
    /// La base es de un lazer más nuevo (lazer se actualizó y cambió su formato, como el 2026-12-17).
    /// El código de lazer no la abre, pero como es una COPIA se puede abrir a nuestra manera: con un
    /// número de versión más alto que cualquiera que use lazer y una "migración" que no hace nada.
    /// Realm adapta entonces la copia a lo que conocen estas librerías: descarta lo que agregó la
    /// versión nueva (campos o tablas que el importador no usa) y deja todo lo demás. Casi todos los
    /// cambios de formato de lazer solo agregan cosas.
    /// </summary>
    void AbrirAMiManera()
    {
        realm?.Dispose();
        realm = null;
        Copiar("tal-cual.realm"); // RealmAccess ya borró la otra copia
        configuracionPropia = new RealmConfiguration(Path.Combine(carpetaTemporal, "tal-cual.realm"))
        {
            SchemaVersion = 1_000_000,
            MigrationCallback = (_, _) => { },
            FallbackPipePath = carpetaTemporal,
        };
        try
        {
            using var _ = Realm.GetInstance(configuracionPropia);
        }
        catch (Exception error)
        {
            // Un cambio que no se puede adaptar (o un formato de archivo que estas librerías no leen).
            throw new BaseIlegible("nueva", "la base de datos de lazer es de una versión más nueva que la que entiende el importador "
                                            + $"(lazer se actualizó) y no se pudo adaptar ({error.Message}): hay que actualizar las "
                                            + "librerías de lazer en Importador.csproj");
        }
    }

    /// <summary>
    /// Para las pruebas: una base "de un lazer del futuro" en <paramref name="carpeta"/> (formato 1000,
    /// con un modo de juego y una skin elegida en game.ini), para comprobar que se lee igual.
    /// </summary>
    public static void CrearBaseDelFuturo(string carpeta)
    {
        Directory.CreateDirectory(carpeta);
        var id = Guid.NewGuid();
        using (var acceso = new RealmAccess(new NativeStorage(carpeta), "client.realm"))
        {
            acceso.Write(r =>
            {
                r.Add(new RulesetInfo("osu", "osu!", "osu.Game.Rulesets.Osu.OsuRuleset, osu.Game.Rulesets.Osu", 0));
                r.Add(new SkinInfo("Skin del futuro", "prueba", "osu.Game.Skinning.LegacySkin, osu.Game") { ID = id });
            });
        }
        using (Realm.GetInstance(new RealmConfiguration(Path.Combine(carpeta, "client.realm")) { SchemaVersion = 1000, MigrationCallback = (_, _) => { } }))
        {
        }
        File.WriteAllText(Path.Combine(carpeta, "game.ini"), $"Skin = {id}\n");
    }

    /// <summary>Hacer algo con la base (abierta de una u otra manera).</summary>
    T Leer<T>(Func<Realm, T> consulta)
    {
        if (realm != null) return realm.Run(consulta);
        using var r = Realm.GetInstance(configuracionPropia!);
        return consulta(r);
    }

    /// <summary>
    /// La base de lazer no se pudo leer: la clave ("nueva" o "vacia") la usa el grabador para
    /// decirlo en la configuración.
    /// </summary>
    public sealed class BaseIlegible(string clave, string mensaje) : Exception(mensaje)
    {
        public string Clave { get; } = clave;
    }

    /// <summary>
    /// Que de verdad se haya leído algo. Pasó el 2026-12-17 (lazer 2026.1215, formato 53; el
    /// importador tenía el 52): el código de lazer apartó la base por nueva y siguió con una VACÍA,
    /// sin avisar; el importador no encontraba la skin ni los mapas, y el marcador salía sin
    /// fantasmas y en la posición de fábrica de Argon. (Ahora esa base se abre a nuestra manera:
    /// <see cref="AbrirAMiManera"/>.) Una base de verdad siempre tiene los modos de juego (lazer los
    /// anota al arrancar).
    /// </summary>
    void ComprobarQueSeLeyo()
    {
        int modos = Leer(r => r.All<RulesetInfo>().Count());
        if (modos == 0)
            throw new BaseIlegible("vacia", "la base de datos de lazer (client.realm) está vacía o no se pudo leer");
    }

    /// <summary>
    /// Donde guarda lazer sus cosas si no se le dice otra cosa: Windows %APPDATA%\osu,
    /// Linux ~/.local/share/osu (lo de siempre).
    /// </summary>
    public static string BasePorDefecto() => OperatingSystem.IsWindows()
        ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "osu")
        : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".local", "share", "osu");

    /// <summary>
    /// Si moviste los datos de lazer (Ajustes → Mantenimiento → cambiar la ubicación), storage.ini
    /// en la base dice adónde: "FullPath = D:\osu". framework.ini y storage.ini se quedan en la base
    /// (OsuStorage.IgnoreFiles); client.realm, files/ y game.ini se mudan.
    /// </summary>
    public static string CarpetaDeDatos(string carpetaBase)
    {
        string? ruta = LeerIni(Path.Combine(carpetaBase, "storage.ini")).GetValueOrDefault("FullPath");
        return !string.IsNullOrWhiteSpace(ruta) && File.Exists(Path.Combine(ruta, "client.realm")) ? ruta : carpetaBase;
    }

    /// <summary>Un .ini de lazer ("Clave = valor" por línea). Vacío si no existe.</summary>
    public static Dictionary<string, string> LeerIni(string ruta)
    {
        var valores = new Dictionary<string, string>();
        try
        {
            // lazer puede estar escribiéndolo: se lee sin bloquearlo.
            using var flujo = new FileStream(ruta, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var lector = new StreamReader(flujo);
            while (lector.ReadLine() is string linea)
            {
                int igual = linea.IndexOf('=');
                if (igual > 0) valores[linea[..igual].Trim()] = linea[(igual + 1)..].Trim();
            }
        }
        catch (IOException)
        {
            // no existe (todavía): valores por defecto
        }
        catch (UnauthorizedAccessException)
        {
        }
        return valores;
    }

    /// <summary>
    /// Puntajes de los 4 modos. Si se da un checksum (MD5 del mapa, el mismo que usa tosu),
    /// solo los de ese mapa.
    /// </summary>
    public List<ScoreInfo> Puntajes(string? checksum)
    {
        return Leer(r =>
        {
            const string modos = "Ruleset.ShortName IN {'osu', 'taiko', 'fruits', 'mania'}";
            var consulta = checksum == null
                ? r.All<ScoreInfo>().Filter($"DeletePending == false AND {modos}")
                // (ScoreInfo.BeatmapHash es otro hash; el MD5 que usa tosu está en BeatmapInfo.MD5Hash)
                : r.All<ScoreInfo>().Filter($"DeletePending == false AND {modos} AND BeatmapInfo.MD5Hash == $0", checksum);

            // Detach(): copia los datos fuera de la base para usarlos libremente.
            return consulta.AsEnumerable().Select(s => s.Detach()).ToList();
        });
    }

    /// <summary>
    /// Nombre, clase y archivos (nombre → hash) de un skin, o null si no está en la base.
    /// Los skins de fábrica que no editaste no tienen archivos.
    /// </summary>
    public (string Nombre, string Clase, Dictionary<string, string> Archivos)? Skin(Guid id)
    {
        return Leer(r =>
        {
            var skin = r.Find<SkinInfo>(id);
            if (skin == null) return ((string, string, Dictionary<string, string>)?)null;
            var archivos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var f in skin.Files) archivos[f.Filename] = f.File.Hash;
            return (skin.Name, skin.InstantiationInfo, archivos);
        });
    }

    /// <summary>Un mapa de lazer por su MD5 (el checksum de tosu), o null si no está.</summary>
    public MapaLocal? Mapa(string md5)
    {
        return Leer(r =>
        {
            var mapa = r.All<BeatmapInfo>().Filter("MD5Hash == $0", md5).FirstOrDefault();
            if (mapa?.File == null) return null;
            return new MapaLocal(RutaArchivo(mapa.File.File.Hash), mapa.OnlineID, mapa.Metadata.Artist, mapa.Metadata.Title, mapa.DifficultyName);
        });
    }

    /// <summary>Ruta en disco de un archivo guardado por lazer (carpeta files/, nombres por hash).</summary>
    public string RutaArchivo(string hash) =>
        Path.Combine(CarpetaLazer, "files", hash.Remove(1), hash.Remove(2), hash);

    public string? RutaReplay(ScoreInfo puntaje)
    {
        var archivo = puntaje.Files.FirstOrDefault(f => f.Filename.EndsWith(".osr", StringComparison.OrdinalIgnoreCase));
        return archivo == null ? null : RutaArchivo(archivo.File.Hash);
    }

    public string? RutaMapa(ScoreInfo puntaje)
    {
        var archivo = puntaje.BeatmapInfo?.File;
        return archivo == null ? null : RutaArchivo(archivo.File.Hash);
    }

    public void Dispose()
    {
        realm?.Dispose();
        try
        {
            Directory.Delete(carpetaTemporal, recursive: true);
        }
        catch
        {
            // si no se puede borrar la copia temporal, no pasa nada
        }
    }
}

/// <summary>Lo que hace falta de un mapa de lazer para simular un replay suelto.</summary>
public record MapaLocal(string Ruta, int IdEnLinea, string Artista, string Titulo, string Dificultad);
