using System.Diagnostics;
using System.Net;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using static OsuMod.Textos;

namespace OsuMod;

/// <summary>
/// La ventana "padre": la configuración (la página servicios/configuracion/, que sirve el
/// grabador). Al abrirla abre también tosu (si no estaba abierto), el grabador y las ventanas
/// "hijas" que dibujan el marcador, cada una según su interruptor:
///   - encima del juego (<see cref="CapaEncimaDelJuego"/>);
///   - ventana para stream (<see cref="VentanaStream"/>).
/// Al CERRARLA se cierra todo lo que abrió. Lo mismo que ventana/osu-mod.py en Linux.
/// </summary>
sealed class Configuracion : Form
{
    public const string Grabador = "http://127.0.0.1:24051";
    const string PaginaMarcador = Grabador + "/marcador-fantasma/";
    const string PaginaConfiguracion = Grabador + "/configuracion/?programa=windows";

    readonly string raiz;
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly Ajustes ajustes = new();
    readonly Servicios servicios;
    readonly Paquete? paquete; // la versión empaquetada (instalador o portable); null en la de desarrollo
    readonly CancellationTokenSource alCerrar = new();
    readonly System.Windows.Forms.Timer reloj = new() { Interval = 500 };
    CoreWebView2Environment? entorno;
    CapaEncimaDelJuego? capa;
    VentanaStream? stream;
    readonly Atajo atajo = new(); // la tecla para ocultar y mostrar el marcador
    bool demo, paginaLista, probandoGrabador, preparandoYa, cerrado;
    string demoComo = ""; // el ejemplo, con el aspecto de "stable" o "lazer"; "" = el que verías al jugar
    int vueltas;
    string? aviso; // "hay cambios sin compilar"…
    string? preparando; // la primera vez, en la versión empaquetada: "Descargando tosu: 40 % de 46 MB"
    string? falloAlPreparar;

    public Configuracion(string raiz, bool demo)
    {
        this.raiz = raiz;
        this.demo = demo;
        paquete = LeerPaquete(raiz);
        servicios = new Servicios(raiz, paquete);
        Text = Programa.Nombre;
        Icon = Programa.Icono();
        BackColor = Color.FromArgb(0x17, 0x19, 0x1d); // como la página: sin destello blanco al abrir
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);
        reloj.Tick += AlTic;
        atajo.AlPulsar += () =>
        {
            capa?.Alternar();
            EnviarEstado();
        };
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        var pantalla = Screen.FromControl(this).WorkingArea;
        ClientSize = new Size(Math.Min(LogicalToDeviceUnits(680), pantalla.Width - 40),
                              Math.Min(LogicalToDeviceUnits(860), pantalla.Height * 9 / 10));
        CenterToScreen();
        Registro.Escribir($"abriendo (proyecto en {raiz})");

        // La vista previa nunca queda puesta de una vez anterior (saldría en el stream).
        ajustes.Cambiar(new() { ["vistaPrevia"] = false });
        aviso = AvisoDeCompilacion();

        try
        {
            // Un solo "navegador" para las tres ventanas. Sin el cálculo de "ventana tapada": si no,
            // la ventana para stream dejaría de dibujarse detrás del juego y OBS la vería congelada.
            entorno = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Programa.CarpetaLocal, "webview2"),
                new CoreWebView2EnvironmentOptions("--disable-features=CalculateNativeWinOcclusion"));
            await web.EnsureCoreWebView2Async(entorno);
        }
        catch (Exception error)
        {
            Registro.Escribir($"WebView2: {error}");
            MessageBox.Show(this,
                T("Falta WebView2, el componente de Microsoft que muestra las páginas (viene con Windows 10 y 11 al día).\n" +
                "Descárgalo de {direccion} («Evergreen Runtime»).", ("direccion", "https://developer.microsoft.com/microsoft-edge/webview2/")) +
                "\n\n" + error.Message,
                Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }
        PrepararPagina();
        MostrarEspera(T("Abriendo tosu y el grabador…"));

        await servicios.AbrirAsync();
        AplicarAjustes(yaLeidos: true); // las páginas de sus ventanas reintentan solas hasta que el grabador responda
        reloj.Start();
        _ = PrepararAsync();
        if (await servicios.EsperarGrabadorAsync(TimeSpan.FromSeconds(20))) AbrirConfiguracion();
        else MostrarEspera(servicios.ProblemaGrabador ?? T("El grabador no responde"), error: true);
    }

    static Paquete? LeerPaquete(string raiz)
    {
        try
        {
            var paquete = Paquete.Leer(raiz);
            if (paquete != null) Registro.Escribir($"versión empaquetada {paquete.Version}");
            return paquete;
        }
        catch (Exception error)
        {
            Registro.Escribir($"paquete.json no se pudo leer: {error.Message}");
            return null;
        }
    }

    /// <summary>
    /// La primera vez: bajar tosu (si no está) y, en la versión empaquetada, los componentes de ppy
    /// que usa el importador (ver Paquete). El avance sale en el resumen de la configuración. Si
    /// falla (sin internet…), se vuelve a intentar al abrir el programa o con su botón.
    /// deNuevo: volver a bajar tosu aunque ya esté (por si quedó dañado).
    /// </summary>
    async Task PrepararAsync(bool deNuevo = false)
    {
        if (preparandoYa) return;
        preparandoYa = true;
        falloAlPreparar = null;
        try
        {
            // (Si ya hay un tosu abierto aparte, no hace falta bajar otro.)
            if ((deNuevo || servicios.RutaTosu == null) && !await Servicios.RespondeAsync(Servicios.DireccionTosu))
            {
                if (deNuevo) servicios.CerrarTosu();
                await Paquete.DescargarTosuAsync(servicios.CarpetaTosu, texto => preparando = texto, alCerrar.Token);
                servicios.AbrirTosu();
            }
            if (paquete is { FaltanComponentes: true })
            {
                await paquete.DescargarComponentesAsync(texto => preparando = texto, alCerrar.Token);
            }
        }
        catch (OperationCanceledException)
        {
            // se cerró el programa
        }
        catch (Exception error)
        {
            falloAlPreparar = T("No se pudo descargar ({error}).", ("error", error.Message));
            Registro.Escribir($"preparar: {error}");
        }
        preparando = null;
        preparandoYa = false;
        EnviarEstado();
    }

    // ------------------------------ la página ------------------------------

    void PrepararPagina()
    {
        var w = web.CoreWebView2;
        w.Settings.IsZoomControlEnabled = false;
        w.Settings.IsStatusBarEnabled = false;
        w.WebMessageReceived += AlRecibirMensaje;
        // Los enlaces (osu.ppy.sh, tosu…) se abren en tu navegador, no aquí.
        w.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            AbrirAfuera(e.Uri);
        };
        w.NavigationStarting += (_, e) =>
        {
            if (e.Uri.StartsWith(Grabador) || e.Uri.StartsWith("data:") || e.Uri == "about:blank") return;
            e.Cancel = true;
            AbrirAfuera(e.Uri);
        };
        w.NavigationCompleted += (_, e) =>
        {
            if (w.Source.StartsWith(Grabador)) paginaLista = e.IsSuccess; // si falló, AlTic reintenta
        };
    }

    void AbrirConfiguracion() => web.CoreWebView2?.Navigate(PaginaConfiguracion);

    // Mientras el grabador no responde: un aviso en vez de la página.
    void MostrarEspera(string texto, bool error = false)
    {
        string registro = WebUtility.HtmlEncode(Registro.Archivo);
        web.CoreWebView2?.NavigateToString($$"""
            <!doctype html><meta charset="utf-8">
            <body style="margin:0;padding:32px;background:#17191d;color:#e8e9eb;font:15px/1.5 'Segoe UI',system-ui,sans-serif">
            <h2 style="font-weight:600;margin:0 0 12px">{{Programa.Nombre}}</h2>
            <p style="color:{{(error ? "#ffb1ab" : "#9a9fa8")}}">{{WebUtility.HtmlEncode(texto)}}</p>
            {{(error ? $"<p style=\"color:#9a9fa8;font-size:13px\">{T("Registro")}: {registro}<br>{T("Se sigue intentando cada 3 s.")}</p>" : "")}}
            </body>
            """);
    }

    async Task ReintentarConfiguracionAsync()
    {
        if (probandoGrabador) return;
        probandoGrabador = true;
        if (await Servicios.RespondeAsync(Grabador + "/estado") && !paginaLista && !cerrado) AbrirConfiguracion();
        probandoGrabador = false;
    }

    void AlRecibirMensaje(object? _, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(Grabador)) return; // solo de la página de configuración
        string tipo;
        JsonElement datos;
        try
        {
            using var documento = JsonDocument.Parse(e.WebMessageAsJson);
            datos = documento.RootElement.Clone();
            tipo = datos.TryGetProperty("tipo", out var t) && t.ValueKind == JsonValueKind.String ? t.GetString()! : "";
        }
        catch
        {
            return;
        }
        switch (tipo)
        {
            case "lista": // la página terminó de cargar
                EnviarEstado();
                break;
            case "ajustes": // la página acaba de guardar algo
                AplicarAjustes();
                break;
            case "demo":
                PonerDemo(datos.TryGetProperty("activo", out var activo) && activo.ValueKind == JsonValueKind.True,
                    datos.TryGetProperty("como", out var como) && como.ValueKind == JsonValueKind.String ? como.GetString() : "");
                break;
            case "reintentarTosu": // no se pudo descargar, o el descargado no funciona
                _ = PrepararAsync(deNuevo: true);
                break;
            case "abrir":
                AbrirArchivo(datos.TryGetProperty("que", out var que) ? que.GetString() : null);
                break;
        }
    }

    // ------------------------------ cada medio segundo ------------------------------

    void AlTic(object? _, EventArgs e)
    {
        vueltas++;
        if (ajustes.SiCambio()) AplicarAjustes(yaLeidos: true);
        if (vueltas % 2 == 0)
        {
            servicios.Revisar();
            EnviarEstado();
        }
        if (vueltas % 6 == 0 && !preparandoYa) _ = servicios.ReabrirTosuSiSeAtascoAsync();
        if (!paginaLista && vueltas % 6 == 0) _ = ReintentarConfiguracionAsync();
    }

    void AplicarAjustes(bool yaLeidos = false)
    {
        if (!yaLeidos) ajustes.SiCambio();
        if (Textos.Poner(ajustes.Texto("idiomaPrograma"))) // otro idioma: las páginas, de nuevo
        {
            capa?.Recargar();
            stream?.Recargar();
        }
        atajo.Poner(ajustes.Texto("atajoOcultar"));
        AplicarVentanas();
        capa?.RecargarAjustes();
        stream?.RecargarAjustes();
    }

    // El estado del programa, para la página (Estado → Marcador, tosu…).
    void EnviarEstado()
    {
        if (!paginaLista || web.CoreWebView2 == null) return;
        var partes = new List<string>();
        if (capa != null) partes.Add(T("Encima del juego") + ": " + capa.Estado());
        if (stream != null) partes.Add(T("Ventana para stream") + ": " + stream.Estado());
        if (partes.Count == 0) partes.Add(T("sin ventanas: solo la fuente de navegador (OBS)"));
        web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new
        {
            tipo = "estado",
            marcador = string.Join("\n", partes),
            tosu = new
            {
                estado = servicios.EstadoTosu,
                detalle = servicios.DetalleTosu,
                version = servicios.VersionTosu,
                carpeta = servicios.CarpetaTosu,
            },
            ocultoConAtajo = capa is { Activada: false },
            demo,
            demoComo,
            aviso,
            preparando,
            fallo = falloAlPreparar,
            version = paquete?.Version,
        }));
    }

    // ------------------------------ las ventanas hijas ------------------------------

    /// <summary>Abrir o cerrar la capa encima del juego y la ventana para stream, cada una según su interruptor.</summary>
    void AplicarVentanas()
    {
        if (entorno == null || cerrado) return;
        bool encima = ajustes.Booleano("encimaDelJuego", true);
        bool soloSobreOsu = ajustes.Booleano("soloSobreOsu", true);
        if (encima && capa == null)
        {
            capa = new CapaEncimaDelJuego(PaginaMarcador, soloSobreOsu, Ejemplo);
            _ = capa.IniciarAsync(entorno);
            Registro.Escribir("dibujando encima del juego");
        }
        else if (!encima && capa != null)
        {
            capa.Dispose();
            capa = null;
            Registro.Escribir("ya no se dibuja encima del juego");
        }
        if (capa != null && capa.SoloSobreOsu != soloSobreOsu)
        {
            capa.SoloSobreOsu = soloSobreOsu;
            capa.Actualizar();
        }

        bool quiereStream = ajustes.Booleano("ventanaStream", false);
        if (!quiereStream && stream != null)
        {
            var ventana = stream;
            stream = null;
            ventana.CerrarDesdeElPrograma();
        }
        else if (quiereStream && stream == null)
        {
            stream = new VentanaStream(PaginaMarcador, Ejemplo, entorno);
            stream.FormClosed += AlCerrarStream;
            stream.Show();
            Registro.Escribir("ventana para stream abierta");
        }
    }

    void AlCerrarStream(object? ventana, FormClosedEventArgs e)
    {
        // La cerraste tú (no la configuración): se apaga su interruptor.
        if (ventana is VentanaStream v && !v.CerradaPorElPrograma && v == stream)
        {
            stream = null;
            if (!cerrado) ajustes.Cambiar(new() { ["ventanaStream"] = false });
        }
    }

    void PonerDemo(bool siONo, string? como)
    {
        demo = siONo;
        demoComo = siONo && como is "stable" or "lazer" ? como : "";
        capa?.ConEjemplo(Ejemplo);
        stream?.ConEjemplo(Ejemplo);
        EnviarEstado();
    }

    /// <summary>Lo que se agrega a la dirección del marcador para ver el ejemplo ("" = sin ejemplo).</summary>
    string Ejemplo => !demo ? "" : demoComo == "" ? "&fuente=demo" : "&fuente=demo&aspecto=" + demoComo;

    /// <summary>Lo que piden --alternar, --salir o abrir el programa otra vez (Programa.cs).</summary>
    public string Ordenar(string orden)
    {
        if (orden.Contains("--salir"))
        {
            BeginInvoke(new Action(Close));
            return "cerrando";
        }
        if (orden.Contains("--alternar"))
        {
            if (capa == null) return "no hay marcador encima del juego («Encima del juego» está apagado)";
            capa.Alternar();
            return capa.Activada ? "marcador activado" : "marcador desactivado";
        }
        // Ya estaba abierto: traerlo al frente.
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        Win32.SetForegroundWindow(Handle);
        return "ya estaba abierto";
    }

    // ------------------------------ pedidos de la página ------------------------------

    void AbrirArchivo(string? que)
    {
        try
        {
            if (que == "registro")
            {
                Process.Start(new ProcessStartInfo(Registro.Archivo) { UseShellExecute = true });
            }
            else if (que == "partidas")
            {
                string carpeta = Path.Combine(paquete != null ? Paquete.CarpetaDatos : Path.Combine(raiz, "datos"), "partidas");
                Directory.CreateDirectory(carpeta);
                Process.Start(new ProcessStartInfo("explorer.exe", $"\"{carpeta}\""));
            }
        }
        catch (Exception error)
        {
            Registro.Escribir($"no se pudo abrir {que}: {error.Message}");
        }
    }

    static void AbrirAfuera(string direccion)
    {
        if (!Uri.TryCreate(direccion, UriKind.Absolute, out var uri) || (uri.Scheme != "https" && uri.Scheme != "http")) return;
        try
        {
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
        }
        catch
        {
            // sin navegador predeterminado
        }
    }

    /// <summary>
    /// ¿El programa o el importador compilados son más viejos que su código? (Por ejemplo, si se
    /// cambió el código en la otra computadora.) Se avisa en la configuración.
    /// </summary>
    string? AvisoDeCompilacion()
    {
        if (paquete != null) return null; // ya viene compilado
        try
        {
            string importador = Path.Combine(Programa.CarpetaLocal, "compilado", "bin", "Importador", "release", "Importador.dll");
            if (!File.Exists(importador))
                return "El importador no está compilado: tus replays de lazer no se importan. Cierra el programa y usa " +
                       "«Compilar GhostBoard» (menú Inicio → GhostBoard).";
            DateTime MasNuevo(string carpeta) => Directory.GetFiles(Path.Combine(raiz, carpeta))
                .Where(a => a.EndsWith(".cs") || a.EndsWith(".csproj")).Select(File.GetLastWriteTimeUtc).DefaultIfEmpty().Max();
            var que = new List<string>();
            if (MasNuevo("ventana-windows") > File.GetLastWriteTimeUtc(typeof(Configuracion).Assembly.Location)) que.Add("el programa");
            if (MasNuevo(Path.Combine("herramientas", "importador")) > File.GetLastWriteTimeUtc(importador)) que.Add("el importador");
            if (que.Count > 0)
                return $"Hay cambios sin compilar en {string.Join(" y ", que)}. Cierra el programa y usa " +
                       "«Compilar GhostBoard» (menú Inicio → GhostBoard).";
        }
        catch
        {
            // no se pudo revisar: sin aviso
        }
        return null;
    }

    // ------------------------------ al cerrar ------------------------------

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (!e.Cancel) CerrarTodo();
    }

    void CerrarTodo()
    {
        if (cerrado) return;
        cerrado = true;
        alCerrar.Cancel(); // una descarga a medias
        reloj.Stop();
        atajo.Dispose();
        ajustes.Cambiar(new() { ["vistaPrevia"] = false }); // que no quede puesta en el stream
        capa?.Dispose();
        capa = null;
        if (stream != null)
        {
            var ventana = stream;
            stream = null;
            ventana.CerrarDesdeElPrograma();
        }
        servicios.Dispose(); // cierra el grabador y tosu (si los abrió el programa)
        Registro.Escribir("cerrado");
    }
}
