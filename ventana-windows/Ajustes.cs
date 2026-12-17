using System.Text;
using System.Text.Json.Nodes;

namespace OsuMod;

/// <summary>
/// Los ajustes del marcador: %APPDATA%\GhostBoard\ajustes.json (de esta computadora). Los escribe la
/// página de configuración a través del grabador; el programa solo lee los suyos (qué ventanas
/// abrir) y cambia pocos (apagar la vista previa, apagar la ventana para stream si la cierras).
/// Los valores por defecto y la lista completa están en servicios/ajustes.mjs.
/// </summary>
sealed class Ajustes
{
    public static readonly string Archivo = Environment.GetEnvironmentVariable("OSU_MOD_AJUSTES")
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), Programa.Nombre, "ajustes.json");

    static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(1.5) };
    JsonObject datos = new();
    DateTime fecha;
    long largo = -2;

    public Ajustes() => SiCambio();

    /// <summary>Vuelve a leer el archivo si cambió. true si cambió.</summary>
    public bool SiCambio()
    {
        var info = new FileInfo(Archivo);
        DateTime f = info.Exists ? info.LastWriteTimeUtc : default;
        long l = info.Exists ? info.Length : -1;
        if (f == fecha && l == largo) return false;
        fecha = f;
        largo = l;
        try
        {
            using var flujo = new FileStream(Archivo, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            datos = JsonNode.Parse(flujo) as JsonObject ?? new JsonObject();
        }
        catch
        {
            datos = new JsonObject(); // no existe (todavía) o está a medio escribir: valores por defecto
        }
        return true;
    }

    public bool Booleano(string clave, bool porDefecto) =>
        datos[clave] is JsonValue v && v.TryGetValue(out bool b) ? b : porDefecto;

    public string Texto(string clave) =>
        datos[clave] is JsonValue v && v.TryGetValue(out string? s) ? s ?? "" : "";

    /// <summary>
    /// Cambia algunos ajustes. Primero a través del grabador (así no escriben dos a la vez); si no
    /// responde, directamente en el archivo.
    /// </summary>
    public void Cambiar(Dictionary<string, object?> cambios)
    {
        string json = new JsonObject(cambios.Select(c => KeyValuePair.Create(c.Key, Nodo(c.Value)))).ToJsonString();
        try
        {
            using var pedido = new HttpRequestMessage(HttpMethod.Post, Configuracion.Grabador + "/ajustes")
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json"),
            };
            using var respuesta = http.Send(pedido);
            if (respuesta.IsSuccessStatusCode)
            {
                SiCambio();
                return;
            }
        }
        catch
        {
            // el grabador no responde: al archivo
        }
        try
        {
            SiCambio();
            foreach (var (clave, valor) in cambios) datos[clave] = Nodo(valor);
            Directory.CreateDirectory(Path.GetDirectoryName(Archivo)!);
            File.WriteAllText(Archivo + ".tmp", datos.ToJsonString(new() { WriteIndented = true }));
            File.Move(Archivo + ".tmp", Archivo, overwrite: true); // nadie lee un archivo a medias
            SiCambio();
        }
        catch (Exception error)
        {
            Registro.Escribir($"no se pudieron guardar los ajustes: {error.Message}");
        }
    }

    static JsonNode? Nodo(object? valor) => valor switch
    {
        bool b => JsonValue.Create(b),
        string s => JsonValue.Create(s),
        int i => JsonValue.Create(i),
        double d => JsonValue.Create(d),
        _ => null,
    };
}
