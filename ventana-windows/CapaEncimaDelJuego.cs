using System.Globalization;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using static OsuMod.Textos;

namespace OsuMod;

/// <summary>
/// La capa encima del juego: una ventana transparente, siempre arriba, que deja pasar TODOS los
/// clics y nunca toma el foco. Muestra la página del marcador (?ventana=1) y solo aparece cuando la
/// página avisa "mostrar" (durante la partida). Con "Solo sobre osu!", además solo si osu! está a
/// la vista y tiene el foco.
///
/// Cómo es transparente: la ventana no tiene superficie propia (WS_EX_NOREDIRECTIONBITMAP); la
/// página se dibuja con DirectComposition (WebView2 en modo "composition"), con fondo transparente
/// por píxel. WS_EX_LAYERED + WS_EX_TRANSPARENT hacen que los clics la atraviesen.
///
/// No toca a osu!: no se le inyecta nada ni se mueve su ventana. Pero, como cualquier ventana
/// encima, osu! en pantalla completa EXCLUSIVA no la deja ver: hay que usar ventana o "sin bordes".
/// </summary>
sealed class CapaEncimaDelJuego : NativeWindow, IDisposable
{
    readonly string direccion;
    readonly System.Windows.Forms.Timer revision = new() { Interval = 250 };
    readonly System.Windows.Forms.Timer reintento = new() { Interval = 3000 };
    CoreWebView2CompositionController? controlador;
    IDCompositionDevice? dispositivo;
    IDCompositionTarget? objetivo;
    IDCompositionVisual? visual;
    bool pideVerse, mostrada, ocultaPorFoco, cerrada;
    string ejemplo; // "" o lo que se agrega a la dirección (Configuracion.Ejemplo)
    string? motivo; // null: la página todavía no dijo nada
    Rectangle monitor = Rectangle.Empty;
    double escala = 1;
    string areaAntes = "";

    /// <summary>Se alterna con la tecla elegida en la configuración (Atajo.cs) o con --alternar.</summary>
    public bool Activada { get; private set; } = true;

    /// <summary>Ocultarla si osu! no está a la vista o no tiene el foco.</summary>
    public bool SoloSobreOsu { get; set; }

    public CapaEncimaDelJuego(string direccion, bool soloSobreOsu, string ejemplo)
    {
        this.direccion = direccion;
        this.ejemplo = ejemplo;
        SoloSobreOsu = soloSobreOsu;
        CreateHandle(new CreateParams
        {
            Caption = Programa.Nombre,
            Style = Win32.WS_POPUP, // sin bordes; oculta hasta que haga falta
            ExStyle = Win32.WS_EX_LAYERED | Win32.WS_EX_TRANSPARENT | Win32.WS_EX_TOPMOST | Win32.WS_EX_NOACTIVATE |
                      Win32.WS_EX_TOOLWINDOW | Win32.WS_EX_NOREDIRECTIONBITMAP,
            Width = 1,
            Height = 1,
        });
        Win32.SetLayeredWindowAttributes(Handle, 0, 255, Win32.LWA_ALPHA); // opaca (la transparencia la da la página)
        revision.Tick += (_, _) => Actualizar(); // durante la partida: ¿osu! se movió o perdió el foco?
        reintento.Tick += (_, _) =>
        {
            reintento.Stop();
            Cargar();
        };
    }

    public async Task IniciarAsync(CoreWebView2Environment entorno)
    {
        try
        {
            Guid iid = typeof(IDCompositionDevice).GUID;
            Marshal.ThrowExceptionForHR(Win32.DCompositionCreateDevice2(IntPtr.Zero, ref iid, out object d));
            dispositivo = (IDCompositionDevice)d;
            objetivo = dispositivo.CreateTargetForHwnd(Handle, true);
            visual = dispositivo.CreateVisual();
            objetivo.SetRoot(visual);

            controlador = await entorno.CreateCoreWebView2CompositionControllerAsync(Handle);
            if (cerrada)
            {
                controlador.Close();
                return;
            }
            controlador.RootVisualTarget = visual;
            dispositivo.Commit();
            controlador.DefaultBackgroundColor = Color.Transparent;
            controlador.ShouldDetectMonitorScaleChanges = false; // la escala la pone Colocar
            controlador.IsVisible = false; // oculta, la página corre más tranquila

            var web = controlador.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.IsZoomControlEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.WebMessageReceived += AlRecibir;
            web.NavigationCompleted += AlTerminarDeCargar;
            Colocar(VentanaDeOsu.MonitorPrincipal(), null);
            Cargar();
        }
        catch (Exception error)
        {
            motivo = T("no se pudo crear la capa: {error}", ("error", error.Message));
            Registro.Escribir($"capa: {motivo}");
        }
    }

    void Cargar()
    {
        if (cerrada || controlador == null) return;
        motivo = null; // lo dirá la página nueva
        controlador.CoreWebView2.Navigate(direccion + "?ventana=1" + ejemplo);
    }

    void AlTerminarDeCargar(object? _, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (cerrada) return;
        if (!e.IsSuccess)
        {
            motivo = T("no se pudo abrir la página del marcador (¿el grabador está abierto?); reintento en 3 s");
            reintento.Start();
            return;
        }
        areaAntes = ""; // la página nueva no sabe dónde está osu!
        Actualizar();
    }

    public void ConEjemplo(string nuevo)
    {
        if (nuevo == ejemplo) return;
        ejemplo = nuevo;
        Cargar();
    }

    /// <summary>De nuevo la página (cambió el idioma).</summary>
    public void Recargar() => Cargar();

    /// <summary>Que la página lea ya los ajustes nuevos (si no, los lee sola cada 2 s).</summary>
    public void RecargarAjustes() => Ejecutar("window.osuModRecargarAjustes && osuModRecargarAjustes()");

    public void Alternar()
    {
        Activada = !Activada;
        Registro.Escribir(Activada ? "capa activada" : "capa desactivada (no se mostrará hasta reactivarla)");
        Actualizar();
    }

    /// <summary>Por qué se ve o no (para la configuración).</summary>
    public string Estado()
    {
        if (!Activada) return T("oculto con tu tecla (púlsala otra vez para mostrarlo)");
        if (pideVerse && !mostrada && ocultaPorFoco) return T("oculto: osu! no está a la vista o no tiene el foco («Solo sobre osu!»)");
        return motivo ?? T("esperando datos de tosu");
    }

    void AlRecibir(object? _, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (cerrada) return;
        string? mensaje;
        try
        {
            mensaje = e.TryGetWebMessageAsString();
        }
        catch
        {
            return; // no era texto
        }
        if (mensaje == null) return;
        if (mensaje.StartsWith("motivo:"))
        {
            motivo = mensaje["motivo:".Length..];
        }
        else if (mensaje is "mostrar" or "ocultar")
        {
            pideVerse = mensaje == "mostrar";
            Actualizar();
        }
    }

    /// <summary>Mostrar u ocultar según la partida, el atajo y dónde está osu!.</summary>
    public void Actualizar()
    {
        if (cerrada || controlador == null) return;
        bool mostrar = Activada && pideVerse;
        ocultaPorFoco = false;
        if (mostrar)
        {
            var osu = ejemplo != "" ? null : VentanaDeOsu.Buscar();
            if (osu != null && SoloSobreOsu && !(osu.Visible && osu.ConFoco))
            {
                mostrar = false;
                ocultaPorFoco = true;
            }
            // Sin osu! (o en la demo): el monitor principal entero.
            Colocar(osu?.Monitor ?? VentanaDeOsu.MonitorPrincipal(), osu?.Area);
        }

        if (mostrar)
        {
            if (!mostrada)
            {
                controlador.IsVisible = true;
                Win32.ShowWindow(Handle, Win32.SW_SHOWNOACTIVATE);
                mostrada = true;
                Registro.Escribir("capa visible");
            }
            // Siempre arriba: si osu! pasa al frente (también es "siempre arriba" en pantalla
            // completa), la capa vuelve a quedar encima. No le quita el foco.
            Win32.SetWindowPos(Handle, Win32.HWND_TOPMOST, 0, 0, 0, 0, Win32.SWP_NOMOVE | Win32.SWP_NOSIZE | Win32.SWP_NOACTIVATE);
        }
        else if (mostrada)
        {
            Win32.ShowWindow(Handle, Win32.SW_HIDE);
            controlador.IsVisible = false;
            mostrada = false;
            Registro.Escribir("capa oculta");
        }
        // Revisar cada 250 ms solo mientras la página quiere verse (durante la partida).
        revision.Enabled = pideVerse && Activada;
    }

    /// <summary>
    /// La capa cubre el monitor de osu!. A la página se le dice dónde está el juego dentro de ella
    /// (en píxeles de la página), por si osu! está en una ventana.
    /// </summary>
    void Colocar(Rectangle nuevo, Rectangle? zonaDeOsu)
    {
        if (controlador == null) return;
        if (nuevo != monitor)
        {
            monitor = nuevo;
            escala = Win32.EscalaDe(nuevo);
            Win32.SetWindowPos(Handle, Win32.HWND_TOPMOST, nuevo.X, nuevo.Y, nuevo.Width, nuevo.Height, Win32.SWP_NOACTIVATE);
            controlador.RasterizationScale = escala;
            controlador.Bounds = new Rectangle(0, 0, nuevo.Width, nuevo.Height);
            areaAntes = "";
        }
        string area = zonaDeOsu is Rectangle z
            ? string.Format(CultureInfo.InvariantCulture, "{0:0.##}, {1:0.##}, {2:0.##}, {3:0.##}",
                (z.X - monitor.X) / escala, (z.Y - monitor.Y) / escala, z.Width / escala, z.Height / escala)
            : "0, 0, 0, 0"; // toda la página
        if (area == areaAntes) return;
        areaAntes = area;
        Ejecutar($"window.osuModArea && osuModArea({area})");
    }

    void Ejecutar(string codigo)
    {
        if (cerrada || controlador?.CoreWebView2 == null) return;
        _ = controlador.CoreWebView2.ExecuteScriptAsync(codigo);
    }

    /// <summary>Cerrar DEL TODO: la página deja de correr y la ventana desaparece.</summary>
    public void Dispose()
    {
        if (cerrada) return;
        cerrada = true;
        revision.Dispose();
        reintento.Dispose();
        if (controlador != null)
        {
            controlador.CoreWebView2.WebMessageReceived -= AlRecibir;
            controlador.Close();
            controlador = null;
        }
        foreach (object? com in new object?[] { visual, objetivo, dispositivo })
            if (com != null) Marshal.ReleaseComObject(com);
        visual = null;
        objetivo = null;
        dispositivo = null;
        DestroyHandle();
    }
}
