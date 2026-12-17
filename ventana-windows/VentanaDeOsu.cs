using System.Diagnostics;

namespace OsuMod;

/// <summary>Dónde está osu! y si se ve (lo que en Linux hace ventana/hyprland.py).</summary>
/// <param name="Visible">no está minimizado ni en otro escritorio virtual</param>
/// <param name="ConFoco">es la ventana activa (la que recibe el teclado)</param>
/// <param name="Monitor">el monitor donde está (píxeles reales)</param>
/// <param name="Area">su zona de juego en la pantalla (sin bordes ni barra de título)</param>
record InfoOsu(bool Visible, bool ConFoco, Rectangle Monitor, Rectangle Area);

/// <summary>
/// Busca la ventana de osu! (lazer y stable: el proceso se llama "osu!" en los dos). Solo lee:
/// nunca la mueve ni la enfoca.
/// </summary>
static class VentanaDeOsu
{
    static HashSet<uint> procesos = new();
    static long proximaRevision; // (ms desde que arrancó Windows; 0 = revisar ya)

    public static InfoOsu? Buscar()
    {
        // La lista de procesos se revisa cada 2 s (recorrerla es lo más caro).
        // (Antes era "ahora - revisadosEn > 2000" con revisadosEn = long.MinValue: la resta se
        // desbordaba, nunca se revisaba y osu! no se encontraba nunca.)
        if (Environment.TickCount64 >= proximaRevision)
        {
            proximaRevision = Environment.TickCount64 + 2000;
            var nuevos = new HashSet<uint>();
            foreach (var p in Process.GetProcessesByName("osu!"))
            {
                nuevos.Add((uint)p.Id);
                p.Dispose();
            }
            procesos = nuevos;
        }
        if (procesos.Count == 0) return null;

        // Su ventana más grande que esté a la vista (osu! puede tener otras pequeñas u ocultas).
        IntPtr juego = IntPtr.Zero;
        long mayor = 0;
        Win32.EnumWindows((hwnd, _) =>
        {
            Win32.GetWindowThreadProcessId(hwnd, out uint pid);
            if (procesos.Contains(pid) && Win32.IsWindowVisible(hwnd) && Win32.GetWindowRect(hwnd, out var r))
            {
                long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
                if (area > mayor)
                {
                    mayor = area;
                    juego = hwnd;
                }
            }
            return true;
        }, IntPtr.Zero);
        if (juego == IntPtr.Zero)
        {
            proximaRevision = 0; // ¿se cerró? revisar de nuevo la próxima vez
            return null;
        }

        bool tapada = Win32.DwmGetWindowAttribute(juego, Win32.DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0;
        bool visible = !Win32.IsIconic(juego) && !tapada;
        Win32.GetWindowThreadProcessId(Win32.GetForegroundWindow(), out uint pidConFoco);
        bool conFoco = procesos.Contains(pidConFoco);

        Win32.GetClientRect(juego, out var cliente);
        var esquina = new Win32.POINT();
        Win32.ClientToScreen(juego, ref esquina);
        var zona = new Rectangle(esquina.X, esquina.Y, cliente.Right - cliente.Left, cliente.Bottom - cliente.Top);
        var monitor = Win32.RectanguloDe(Win32.MonitorFromWindow(juego, Win32.MONITOR_DEFAULTTONEAREST));
        return new InfoOsu(visible, conFoco, monitor, zona);
    }

    /// <summary>El monitor principal (para la demo, o si osu! no está abierto).</summary>
    public static Rectangle MonitorPrincipal() => Screen.PrimaryScreen!.Bounds;
}
