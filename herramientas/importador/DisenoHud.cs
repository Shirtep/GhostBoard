using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Importador;

/// <summary>
/// Dónde y de qué tamaño dibuja lazer su marcador de partida, según TU configuración:
/// el skin activo (su diseño del HUD, MainHUDComponents.json), la escala de la interfaz
/// y el "escalado" de pantalla de game.ini. Así el marcador fantasma sale en el mismo
/// lugar y con el mismo tamaño que el de lazer.
///
/// Todo es solo lectura: game.ini se lee tal cual y la base de datos es la COPIA
/// que abre <see cref="LectorLazer"/>.
/// </summary>
public static class DisenoHud
{
    // Ids de los skins de fábrica (osu.Game/Skinning/SkinInfo.cs).
    static readonly Dictionary<Guid, string> deFabrica = new()
    {
        [new Guid("2991CFD8-2140-469A-BCB9-2EC23FBCE4AD")] = "Triangles",
        [new Guid("CFFA69DE-B3E3-4DEE-8563-3C4F425C05D0")] = "Argon",
        [new Guid("9FC9CF5D-0F16-4C71-8256-98868321AC43")] = "Argon Pro",
        [new Guid("81F02CD3-EEC6-4865-AC23-FAE26A386187")] = "Classic",
        [new Guid("0555C76A-CC6B-4BB4-9548-DF76BA72EF25")] = "Retro",
    };

    // Medidas del marcador de lazer (DrawableGameplayLeaderboard.cs): 260 + inclinación + margen.
    const double anchoPorDefecto = 260 + 38 * 0.2 + 10;
    const double altoPorDefecto = 300;

    public static Dictionary<string, object?> Leer(LectorLazer lector)
    {
        var ini = LeerIni(Path.Combine(lector.CarpetaLazer, "game.ini"));
        Guid.TryParse(ini.GetValueOrDefault("Skin"), out var idSkin);

        string nombre, familia;
        Dictionary<string, string> archivos = new();
        var skin = idSkin == Guid.Empty ? null : lector.Skin(idSkin);
        if (skin != null)
        {
            nombre = skin.Value.Nombre;
            familia = Familia(skin.Value.Clase);
            archivos = skin.Value.Archivos;
        }
        else
        {
            nombre = deFabrica.GetValueOrDefault(idSkin, "Argon");
            familia = nombre switch { "Triangles" => "triangles", "Classic" or "Retro" => "legacy", _ => "argon" };
        }

        // El diseño guardado del HUD (solo existe si el skin lo trae o si lo editaste).
        JsonNode? diseno = null;
        string? rutaDiseno = archivos.TryGetValue("MainHUDComponents.json", out var hash) ? lector.RutaArchivo(hash) : null;
        if (rutaDiseno != null)
        {
            try
            {
                diseno = JsonNode.Parse(File.ReadAllText(rutaDiseno));
            }
            catch
            {
                // diseño ilegible: se usa el de fábrica
            }
        }

        // En osu! y taiko, con skins al estilo de stable, el marcador va encima del combo: hace
        // falta el alto de su número.
        double altoCombo = familia == "legacy"
            ? AltoDelCombo(n => archivos.TryGetValue(n, out var h) ? lector.RutaArchivo(h) : null) : 0;

        var marcador = new Dictionary<string, object?>();
        foreach (string modo in new[] { "osu", "taiko", "fruits", "mania" })
            marcador[modo] = MarcadorDe(diseno, modo, familia, altoCombo);

        return new Dictionary<string, object?>
        {
            ["version"] = 1,
            ["leido"] = DateTime.UtcNow.ToString("o"),
            ["skin"] = new Dictionary<string, object?>
            {
                ["nombre"] = nombre,
                ["familia"] = familia,
                ["disenoGuardado"] = diseno != null,
                ["archivoDiseno"] = rutaDiseno, // para revisarlo a mano si algo no cuadra
            },
            // Ajustes → Interfaz → "UI scaling" (afecta al HUD).
            ["escalaInterfaz"] = Numero(ini.GetValueOrDefault("UIScale"), 1),
            // Ajustes → Pantalla → "Screen scaling": si achica el juego, el HUD también.
            ["escalado"] = new Dictionary<string, object?>
            {
                ["modo"] = ini.GetValueOrDefault("Scaling") ?? "Off",
                ["ancho"] = Numero(ini.GetValueOrDefault("ScalingSizeX"), 1),
                ["alto"] = Numero(ini.GetValueOrDefault("ScalingSizeY"), 1),
                ["x"] = Numero(ini.GetValueOrDefault("ScalingPositionX"), 0.5),
                ["y"] = Numero(ini.GetValueOrDefault("ScalingPositionY"), 0.5),
            },
            ["marcadorVisible"] = ini.GetValueOrDefault("GameplayLeaderboard") != "False",
            // Idioma de lazer (framework.ini). Con él, lazer escribe los números: en español,
            // "198.816" y "89,58%". Vacío = el del sistema.
            // (framework.ini se queda en la carpeta base aunque muevas los datos de lazer.)
            ["idioma"] = LeerIni(Path.Combine(lector.CarpetaBase, "framework.ini")).GetValueOrDefault("Locale") ?? "",
            ["marcador"] = marcador,
        };
    }

    /// <summary>
    /// El marcador de un modo de juego. Como lazer: primero el diseño guardado para ese
    /// modo; si el skin no tiene diseño para ese modo, el de fábrica de su familia.
    /// </summary>
    static Dictionary<string, object?> MarcadorDe(JsonNode? diseno, string modo, string familia, double altoCombo)
    {
        // Formato actual: { "DrawableInfo": { "global": [...], "mania": [...] } }.
        // Formato viejo: una lista sola, que lazer trata como "global".
        JsonObject? porModo = diseno?["DrawableInfo"] as JsonObject;
        JsonArray? deEseModo = porModo?[modo] as JsonArray;
        JsonArray? global = porModo?["global"] as JsonArray ?? diseno as JsonArray;

        var pieza = BuscarMarcador(deEseModo) ?? BuscarMarcador(global);
        if (pieza != null) return Pieza(pieza, "skin");
        if (deEseModo != null) return Fabrica(modo, familia, altoCombo, "skin-sin-marcador"); // lo quitaste del HUD
        return Fabrica(modo, familia, altoCombo, "fabrica");
    }

    static JsonNode? BuscarMarcador(JsonArray? piezas) =>
        piezas?.FirstOrDefault(p => (p?["Type"]?.GetValue<string>() ?? "").StartsWith("osu.Game.Screens.Play.HUD.DrawableGameplayLeaderboard,"));

    static Dictionary<string, object?> Pieza(JsonNode p, string origen)
    {
        // lazer escribe las coordenadas en minúscula ("x", "y"); por si acaso se aceptan las dos.
        double Eje(string campo, string eje, double siNoHay) => Leer(p[campo]?[eje] ?? p[campo]?[eje.ToUpperInvariant()], siNoHay);
        var ajustes = p["Settings"] as JsonObject;
        var contraer = ajustes?["collapse_during_gameplay"] ?? ajustes?["CollapseDuringGameplay"];
        return new Dictionary<string, object?>
        {
            ["origen"] = origen,
            ["anclaje"] = NombreAnclaje(p["Anchor"]),
            ["punto"] = NombreAnclaje(p["Origin"]),
            ["x"] = Eje("Position", "x", 0),
            ["y"] = Eje("Position", "y", 0),
            ["escalaX"] = Eje("Scale", "x", 1),
            ["escalaY"] = Eje("Scale", "y", 1),
            ["ancho"] = Leer(p["Width"], anchoPorDefecto),
            ["alto"] = Leer(p["Height"], altoPorDefecto),
            // "Collapse during gameplay" del editor de skins (por defecto, sí).
            ["contraer"] = contraer?.GetValueKind() == JsonValueKind.False ? false : true,
        };
    }

    /// <summary>
    /// Posición de fábrica: las medidas del código de lazer (2026-11, la versión 2026.1117 hace lo mismo).
    /// Cada modo tiene la suya ("transformers" de cada modo: OsuLegacySkinTransformer,
    /// TaikoLegacySkinTransformer, TaikoArgonSkinTransformer…; si el modo no tiene, la del skin:
    /// LegacySkin, ArgonSkin, TrianglesSkin).
    ///   - legacy, osu!: abajo a la izquierda, encima del combo (que crece 1.56 veces al subir y tiene
    ///     escala 1.28) y del lugar de la lista de espectadores (185).
    ///   - legacy, taiko: abajo a la izquierda, encima del combo, y más bajo (170: caben 4 entradas).
    ///   - legacy, catch y mania: centro a la izquierda.
    ///   - argon y triangles: arriba a la izquierda, salvo en taiko (abajo, más bajo).
    /// Antes (hasta el 2026-12-17) taiko y catch iban todos al centro: era lo de una versión anterior
    /// de lazer, y en taiko salía encima del tambor (captura del usuario del 2026-12-17).
    /// </summary>
    static Dictionary<string, object?> Fabrica(string modo, string familia, double altoCombo, string origen)
    {
        double encimaDelCombo = -(altoCombo * 1.56 + 20) * 1.28;
        (string anclaje, double x, double y, double alto) = (familia, modo) switch
        {
            ("legacy", "osu") => ("BottomLeft", 10, encimaDelCombo - 185, altoPorDefecto),
            ("legacy", "taiko") => ("BottomLeft", 10, encimaDelCombo, 170),
            ("legacy", _) => ("CentreLeft", 10, 0, altoPorDefecto),
            ("triangles", "taiko") => ("BottomLeft", 40, -100, 180),
            ("triangles", _) => ("TopLeft", 40, 60, altoPorDefecto),
            (_, "taiko") => ("BottomLeft", 36, -140, 140), // argon
            _ => ("TopLeft", 36, 115, altoPorDefecto), // argon
        };
        return new Dictionary<string, object?>
        {
            ["origen"] = origen,
            ["anclaje"] = anclaje,
            ["punto"] = anclaje,
            ["x"] = x,
            ["y"] = Math.Round(y, 2),
            ["escalaX"] = 1.0,
            ["escalaY"] = 1.0,
            ["ancho"] = anchoPorDefecto,
            ["alto"] = alto,
            ["contraer"] = true,
        };
    }

    /// <summary>
    /// Alto del número del combo de un skin al estilo de stable, en unidades de lazer (el
    /// "combo.DrawHeight" de los transformers): el de las imágenes "{prefijo}-0" y "{prefijo}-x"
    /// (las "@2x" cuentan la mitad), como LegacySpriteText. El prefijo sale de skin.ini
    /// ([Fonts] ComboPrefix; si no hay, "score"). Si el skin no las trae, las de la skin Classic
    /// de lazer (que viene dentro de osu.Game.Resources). Medido con la captura del usuario
    /// (YUGEN: 46 de alto): coincide con lazer a 3 píxeles.
    ///   rutaDe: nombre de un archivo del skin (sin distinguir mayúsculas) → ruta en disco, o null.
    /// </summary>
    public static double AltoDelCombo(Func<string, string?> rutaDe)
    {
        string prefijo = "score";
        if (rutaDe("skin.ini") is string ini)
        {
            try
            {
                string seccion = "";
                foreach (string linea in File.ReadLines(ini))
                {
                    string texto = linea.Trim().TrimStart('﻿');
                    if (texto.StartsWith('[')) seccion = texto;
                    else if (seccion.Equals("[Fonts]", StringComparison.OrdinalIgnoreCase)
                             && texto.StartsWith("ComboPrefix", StringComparison.OrdinalIgnoreCase) && texto.Contains(':'))
                        prefijo = texto[(texto.IndexOf(':') + 1)..].Trim().Replace('\\', '/');
                }
            }
            catch
            {
                // skin.ini ilegible: "score"
            }
        }

        double? DelSkin(string nombre)
        {
            if (rutaDe($"{nombre}@2x.png") is string doble) return AltoPng(doble) / 2;
            if (rutaDe($"{nombre}.png") is string simple) return AltoPng(simple);
            return null;
        }

        double? DeClassic(string nombre)
        {
            using var datos = osu.Game.Resources.OsuResources.ResourceAssembly
                .GetManifestResourceStream($"osu.Game.Resources.Skins.Legacy.{nombre}@2x.png");
            return datos == null ? null : AltoPng(datos) / 2;
        }

        var altos = new[] { $"{prefijo}-0", $"{prefijo}-x" }.Select(n => DelSkin(n)).Where(a => a != null).ToList();
        if (altos.Count == 0)
            altos = new[] { $"{prefijo}-0", $"{prefijo}-x" }.Select(n => DeClassic(n)).Where(a => a != null).ToList();
        return altos.Count == 0 ? 0 : altos.Max()!.Value;
    }

    // Alto de una imagen PNG: está en la cabecera (bytes 20–23, después de "IHDR"). null si no es PNG.
    static double? AltoPng(string ruta)
    {
        try
        {
            using var archivo = File.OpenRead(ruta);
            return AltoPng(archivo);
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// Para probar sin lazer (--probar-skin): el alto del combo y las posiciones de fábrica de un
    /// skin al estilo de stable que está en una carpeta (la de un skin de stable, p. ej.).
    /// </summary>
    public static Dictionary<string, object?> ProbarSkin(string carpeta)
    {
        var archivos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (string ruta in Directory.EnumerateFiles(carpeta, "*", SearchOption.AllDirectories))
            archivos[Path.GetRelativePath(carpeta, ruta).Replace('\\', '/')] = ruta;
        double altoCombo = AltoDelCombo(n => archivos.GetValueOrDefault(n));
        var marcador = new Dictionary<string, object?>();
        foreach (string modo in new[] { "osu", "taiko", "fruits", "mania" })
            marcador[modo] = Fabrica(modo, "legacy", altoCombo, "fabrica");
        return new Dictionary<string, object?> { ["altoCombo"] = altoCombo, ["marcador"] = marcador };
    }

    static double? AltoPng(Stream datos)
    {
        var cabecera = new byte[24];
        if (datos.ReadAtLeast(cabecera, 24, throwOnEndOfStream: false) < 24 || cabecera[1] != 'P' || cabecera[12] != 'I')
            return null;
        return (cabecera[20] << 24) | (cabecera[21] << 16) | (cabecera[22] << 8) | cabecera[23];
    }

    // "osu.Game.Skinning.LegacySkin, osu.Game" → "legacy"
    static string Familia(string clase)
    {
        if (clase.Contains("Triangles")) return "triangles";
        if (clase.Contains("Argon")) return "argon";
        return "legacy"; // LegacySkin, DefaultLegacySkin, RetroSkin: skins al estilo de stable
    }

    // Anchor de osu!framework: banderas y0=1 y1=2 y2=4 x0=8 x1=16 x2=32 (o el nombre en texto).
    static string NombreAnclaje(JsonNode? valor)
    {
        if (valor == null) return "TopLeft";
        if (valor.GetValueKind() == JsonValueKind.String) return valor.GetValue<string>();
        int n = valor.GetValue<int>();
        string vertical = (n & 1) != 0 ? "Top" : (n & 4) != 0 ? "Bottom" : "Centre";
        string horizontal = (n & 8) != 0 ? "Left" : (n & 32) != 0 ? "Right" : "Centre";
        return vertical == "Centre" && horizontal == "Centre" ? "Centre" : vertical + horizontal;
    }

    static double Leer(JsonNode? valor, double siNoHay) =>
        valor == null ? siNoHay : valor.GetValueKind() == JsonValueKind.Number ? valor.GetValue<double>() : siNoHay;

    static double Numero(string? texto, double siNoHay) =>
        double.TryParse(texto, NumberStyles.Float, CultureInfo.InvariantCulture, out double n) ? n : siNoHay;

    static Dictionary<string, string> LeerIni(string ruta) => LectorLazer.LeerIni(ruta);
}
