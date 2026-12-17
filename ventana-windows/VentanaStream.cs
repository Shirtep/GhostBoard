using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using static OsuMod.Textos;

namespace OsuMod;

/// <summary>
/// La ventana para stream: una ventana normal (se mueve, se agranda) con la página del marcador
/// (?ventana=stream: el marcador llena el ancho de la ventana), para capturarla en OBS con
/// "Captura de ventana". El fondo (verde para chroma key, o negro) lo pone la página.
/// </summary>
sealed class VentanaStream : Form
{
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly string direccion;
    readonly System.Windows.Forms.Timer reintento = new() { Interval = 3000 };
    string ejemplo; // "" o lo que se agrega a la dirección (Configuracion.Ejemplo)
    string? motivo; // null: la página todavía no dijo nada

    /// <summary>true si la cerró el programa (no tú): así no se apaga su interruptor.</summary>
    public bool CerradaPorElPrograma { get; private set; }

    public VentanaStream(string direccion, string ejemplo, CoreWebView2Environment entorno)
    {
        this.direccion = direccion;
        this.ejemplo = ejemplo;
        PonerTitulo();
        Icon = Programa.Icono();
        BackColor = Color.Black;
        StartPosition = FormStartPosition.WindowsDefaultLocation;
        Controls.Add(web);
        reintento.Tick += (_, _) =>
        {
            reintento.Stop();
            Cargar();
        };
        _ = IniciarAsync(entorno);
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        // Alta y angosta: el marcador llena el ancho (el de stable mide ~143 × 352 en sus unidades,
        // con 6 entradas a la vista). Se puede agrandar o achicar; el marcador se adapta.
        ClientSize = new Size(LogicalToDeviceUnits(330), LogicalToDeviceUnits(840));
    }

    async Task IniciarAsync(CoreWebView2Environment entorno)
    {
        try
        {
            await web.EnsureCoreWebView2Async(entorno);
        }
        catch (Exception error)
        {
            motivo = T("no se pudo abrir la página: {error}", ("error", error.Message));
            return;
        }
        if (IsDisposed) return;
        web.DefaultBackgroundColor = Color.Black;
        var ajustes = web.CoreWebView2.Settings;
        ajustes.AreDefaultContextMenusEnabled = false;
        ajustes.IsZoomControlEnabled = false;
        ajustes.IsStatusBarEnabled = false;
        web.CoreWebView2.WebMessageReceived += (_, e) =>
        {
            string? mensaje = null;
            try
            {
                mensaje = e.TryGetWebMessageAsString();
            }
            catch
            {
                // no era texto
            }
            if (mensaje?.StartsWith("motivo:") == true) motivo = mensaje["motivo:".Length..];
        };
        web.CoreWebView2.NavigationCompleted += (_, e) =>
        {
            if (e.IsSuccess || IsDisposed) return;
            motivo = T("no se pudo abrir la página del marcador (¿el grabador está abierto?); reintento en 3 s");
            reintento.Start();
        };
        Cargar();
    }

    void Cargar()
    {
        if (IsDisposed || web.CoreWebView2 == null) return;
        motivo = null; // lo dirá la página nueva
        web.CoreWebView2.Navigate(direccion + "?ventana=stream" + ejemplo);
    }

    public void ConEjemplo(string nuevo)
    {
        if (nuevo == ejemplo) return;
        ejemplo = nuevo;
        Cargar();
    }

    public void RecargarAjustes()
    {
        if (!IsDisposed && web.CoreWebView2 != null)
            _ = web.CoreWebView2.ExecuteScriptAsync("window.osuModRecargarAjustes && osuModRecargarAjustes()");
    }

    /// <summary>De nuevo la página y el título (cambió el idioma).</summary>
    public void Recargar()
    {
        PonerTitulo();
        Cargar();
    }

    public string Estado() => motivo ?? T("esperando datos de tosu");

    /// <summary>El título, en el idioma elegido (por él se la elige en OBS).</summary>
    void PonerTitulo() => Text = $"{Programa.Nombre} ({T("Ventana para stream")})";

    public void CerrarDesdeElPrograma()
    {
        CerradaPorElPrograma = true;
        Close();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) reintento.Dispose();
        base.Dispose(disposing);
    }
}
