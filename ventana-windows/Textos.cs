using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OsuMod;

/// <summary>
/// Los textos del programa en el idioma elegido en la configuración (ajuste idiomaPrograma). El
/// código está en español; la tabla con los demás idiomas es servicios/textos.json, la misma de las
/// páginas. Va dentro del .exe (OsuMod.csproj), para poder avisar aunque falten archivos.
/// Los datos, entre llaves: T("no se pudo abrir {ruta}", ("ruta", ruta)).
/// </summary>
static class Textos
{
    static readonly string[] idiomas = ["en", "ja", "zh", "es"];
    static readonly Dictionary<string, Dictionary<string, string>> tabla = LeerTabla();

    /// <summary>El idioma de Windows, si está entre los que hay; si no, inglés.</summary>
    public static readonly string DeWindows = Elegir(CultureInfo.CurrentUICulture.TwoLetterISOLanguageName, "en");

    public static string Idioma { get; private set; } = DeWindows;

    /// <summary>"auto" (o vacío) = el de Windows. true si cambió.</summary>
    public static bool Poner(string elegido)
    {
        string antes = Idioma;
        Idioma = Elegir(elegido, DeWindows);
        return Idioma != antes;
    }

    public static string T(string texto, params (string Clave, object? Valor)[] datos)
    {
        string traducido = tabla.TryGetValue(texto, out var t) && t.TryGetValue(Idioma, out var suyo) ? suyo : texto;
        return Regex.Replace(traducido, @"\{(\w+)\}", m =>
        {
            foreach (var (clave, valor) in datos)
                if (clave == m.Groups[1].Value) return valor?.ToString() ?? "";
            return m.Value;
        });
    }

    static string Elegir(string idioma, string siNo) => idiomas.Contains(idioma) ? idioma : siNo;

    static Dictionary<string, Dictionary<string, string>> LeerTabla()
    {
        using var flujo = typeof(Textos).Assembly.GetManifestResourceStream("textos.json")!;
        var grupos = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, Dictionary<string, string>>>>(flujo)!;
        return grupos.Values.SelectMany(grupo => grupo).ToDictionary(p => p.Key, p => p.Value);
    }
}
