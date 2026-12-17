using System.Runtime.InteropServices;

namespace OsuMod;

/// <summary>
/// Funciones de Windows que no trae .NET: ventanas, monitores, el "trabajo" que cierra a los
/// procesos hijos y DirectComposition (para la capa transparente). Todo es de solo lectura sobre
/// las ventanas de otros programas: nunca se mueve, enfoca ni toca la ventana de osu!.
/// </summary>
static class Win32
{
    public const int WS_POPUP = unchecked((int)0x80000000);
    public const int WS_EX_TOPMOST = 0x00000008;
    public const int WS_EX_TRANSPARENT = 0x00000020; // con WS_EX_LAYERED: los clics la atraviesan
    public const int WS_EX_TOOLWINDOW = 0x00000080; // sin botón en la barra de tareas ni en Alt+Tab
    public const int WS_EX_LAYERED = 0x00080000;
    public const int WS_EX_NOREDIRECTIONBITMAP = 0x00200000; // la dibuja DirectComposition
    public const int WS_EX_NOACTIVATE = 0x08000000; // nunca toma el foco
    public const uint LWA_ALPHA = 0x2;

    public static readonly IntPtr HWND_TOPMOST = new(-1);
    public const uint SWP_NOSIZE = 0x0001, SWP_NOMOVE = 0x0002, SWP_NOACTIVATE = 0x0010;
    public const int SW_HIDE = 0, SW_SHOWNOACTIVATE = 4;
    public const uint MONITOR_DEFAULTTONEAREST = 2;
    public const int DWMWA_CLOAKED = 14; // ventana "tapada" (otro escritorio virtual)

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left, Top, Right, Bottom;
        public readonly Rectangle Rectangulo => Rectangle.FromLTRB(Left, Top, Right, Bottom);
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT
    {
        public int X, Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO
    {
        public int cbSize;
        public RECT rcMonitor, rcWork;
        public uint dwFlags;
    }

    public delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint colorKey, byte alpha, uint flags);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr despuesDe, int x, int y, int ancho, int alto, uint flags);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int como);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc alEncontrar, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hwnd, ref POINT punto);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT punto, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
    [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr monitor, int tipo, out uint dpiX, out uint dpiY);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int atributo, out int valor, int tamano);

    /// <summary>¿Está pulsada esta tecla ahora? Solo mira: la tecla sigue llegando a todos los programas.</summary>
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int tecla);
    public static bool TeclaPulsada(Keys tecla) => (GetAsyncKeyState((int)tecla) & 0x8000) != 0;

    /// <summary>El rectángulo de un monitor (en píxeles reales).</summary>
    public static Rectangle RectanguloDe(IntPtr monitor)
    {
        var info = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
        return GetMonitorInfo(monitor, ref info) ? info.rcMonitor.Rectangulo : Screen.PrimaryScreen!.Bounds;
    }

    /// <summary>Cuántos píxeles reales por píxel de la página en ese monitor (1 = 100 %, 1.5 = 150 %).</summary>
    public static double EscalaDe(Rectangle monitor)
    {
        var centro = new POINT { X = monitor.X + monitor.Width / 2, Y = monitor.Y + monitor.Height / 2 };
        return GetDpiForMonitor(MonitorFromPoint(centro, MONITOR_DEFAULTTONEAREST), 0, out uint dpi, out _) == 0 && dpi > 0 ? dpi / 96.0 : 1;
    }

    // ------------------------------------------------------------------
    //  "Trabajo" (job object): los programas que abrimos (tosu, el grabador y lo que este abra,
    //  como el importador) se cierran solos cuando se cierra este programa, aunque se cierre mal.
    // ------------------------------------------------------------------

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr seguridad, string? nombre);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr trabajo, int clase, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, int tamano);
    [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr trabajo, IntPtr proceso);

    public static IntPtr CrearTrabajoQueCierraTodo()
    {
        IntPtr trabajo = CreateJobObject(IntPtr.Zero, null);
        var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        info.BasicLimitInformation.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        SetInformationJobObject(trabajo, 9, ref info, Marshal.SizeOf<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>()); // 9 = ExtendedLimitInformation
        return trabajo;
    }

    // ------------------------------------------------------------------
    //  DirectComposition: la capa encima del juego muestra la página con fondo transparente de
    //  verdad (por píxel), como hace el propio Edge. Solo hace falta crear un "visual" raíz y
    //  dárselo a WebView2 (CoreWebView2CompositionController.RootVisualTarget).
    // ------------------------------------------------------------------

    [DllImport("dcomp.dll")]
    public static extern int DCompositionCreateDevice2(IntPtr dispositivoDeDibujo, ref Guid iid,
        [MarshalAs(UnmanagedType.IUnknown)] out object dispositivo);
}

// Solo los métodos que se usan, en el orden de dcomp.h (el orden importa).
[ComImport, Guid("C37EA93A-E7AA-450D-B16F-9746CB0407F3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDCompositionDevice
{
    void Commit();
    void WaitForCommitCompletion();
    void GetFrameStatistics(IntPtr estadisticas);
    IDCompositionTarget CreateTargetForHwnd(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool encima);
    IDCompositionVisual CreateVisual();
}

[ComImport, Guid("eacdd04c-117e-4e17-88f4-d1b12b0e3d89"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDCompositionTarget
{
    void SetRoot(IDCompositionVisual visual);
}

// No se llama a ninguno de sus métodos: solo se pasa a WebView2.
[ComImport, Guid("4d93059d-097b-4651-9a60-f0f25116e2f3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDCompositionVisual
{
}
