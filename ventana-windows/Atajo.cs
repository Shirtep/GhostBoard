namespace OsuMod;

/// <summary>
/// La tecla para ocultar y mostrar el marcador encima del juego (ajuste atajoOcultar: "F9",
/// "Ctrl+Alt+M"…). La elige la página de configuración.
///
/// Solo MIRA esa combinación cada 30 ms (GetAsyncKeyState): no la reserva ni la bloquea, así que
/// el juego la recibe igual, como si este programa no existiera. (RegisterHotKey se la quitaría.)
/// Sin tecla elegida no mira nada.
/// </summary>
sealed class Atajo : IDisposable
{
    readonly System.Windows.Forms.Timer reloj = new() { Interval = 30 };
    string elegido = "";
    Keys tecla;
    bool ctrl, alt, mayus;
    bool estabaPulsado;

    public event Action? AlPulsar;

    public Atajo() => reloj.Tick += (_, _) =>
    {
        bool pulsado = Win32.TeclaPulsada(tecla) && Win32.TeclaPulsada(Keys.ControlKey) == ctrl &&
                       Win32.TeclaPulsada(Keys.Menu) == alt && Win32.TeclaPulsada(Keys.ShiftKey) == mayus;
        if (pulsado && !estabaPulsado) AlPulsar?.Invoke();
        estabaPulsado = pulsado;
    };

    /// <summary>"Ctrl+Alt+M" → esa combinación; vacío o no reconocida → ninguna.</summary>
    public void Poner(string texto)
    {
        if (texto == elegido) return;
        elegido = texto;
        string[] partes = texto.Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        ctrl = partes.Contains("Ctrl");
        alt = partes.Contains("Alt");
        mayus = partes.Contains("Shift");
        tecla = partes.Length > 0 && Enum.TryParse(partes[^1], out Keys leida) && (int)leida < 256 ? leida : Keys.None;
        // Letras y números, solo con Ctrl o Alt: solos se usan para jugar.
        if (tecla is >= Keys.D0 and <= Keys.Z && !ctrl && !alt) tecla = Keys.None;
        estabaPulsado = true; // al elegirla está pulsada: que no cuente hasta soltarla
        reloj.Enabled = tecla != Keys.None;
        Registro.Escribir(tecla == Keys.None ? "sin tecla para ocultar el marcador" : $"tecla para ocultar el marcador: {texto}");
    }

    public void Dispose() => reloj.Dispose();
}
