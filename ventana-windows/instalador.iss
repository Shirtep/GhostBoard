; =====================================================================
;  Instalador de GhostBoard (el marcador fantasma) para Windows, con Inno Setup 6.
;
;  Lo arma herramientas/empaquetar.mjs (no hace falta abrirlo a mano):
;    ISCC /DVersion=0.1.0 /DOrigen=<la carpeta GhostBoard armada> /DSalida=<carpeta> instalador.iss
;
;  Se instala para tu usuario, sin permisos de administrador, en
;  %LOCALAPPDATA%\Programs\GhostBoard. Lo que el programa baja la primera vez (tosu y dos paquetes de
;  ppy) queda dentro de esa carpeta. Tus partidas y ajustes van aparte (%LOCALAPPDATA%\GhostBoard y
;  %APPDATA%\GhostBoard): actualizar no los borra, y al desinstalar se pregunta.
; =====================================================================

#ifndef Version
  #define Version "0.0.0"
#endif
#ifndef Origen
  #error Falta /DOrigen=<carpeta GhostBoard armada por empaquetar.mjs>
#endif
#ifndef Salida
  #define Salida "."
#endif

#define Programa "GhostBoard.exe"

[Setup]
; (El mismo AppId en todas las versiones: así una versión nueva reemplaza a la anterior.)
AppId={{453CD7C6-B8F5-45D7-83B7-5E925C5C079F}
AppName=GhostBoard
AppVersion={#Version}
AppVerName=GhostBoard {#Version}
AppPublisher=GhostBoard
VersionInfoVersion={#Version}
SetupIconFile=icono.ico
DefaultDirName={autopf}\GhostBoard
DefaultGroupName=GhostBoard
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#Salida}
OutputBaseFilename=GhostBoard-{#Version}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\{#Programa}
UninstallDisplayName=GhostBoard
; El idioma de Windows; si no está en la lista, pregunta (empezando por inglés).
ShowLanguageDialog=auto

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "ja"; MessagesFile: "compiler:Languages\Japanese.isl"
; (Inno Setup no trae el chino: es el de https://github.com/kira-96/Inno-Setup-Chinese-Simplified-Translation, MIT.)
Name: "zh"; MessagesFile: "ChineseSimplified.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "escritorio"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#Origen}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\GhostBoard"; Filename: "{app}\{#Programa}"
Name: "{autodesktop}\GhostBoard"; Filename: "{app}\{#Programa}"; Tasks: escritorio

[Run]
Filename: "{app}\{#Programa}"; Description: "{cm:LaunchProgram,GhostBoard}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; Cerrar el programa (y tosu, el grabador…) antes de borrar sus archivos.
Filename: "{app}\{#Programa}"; Parameters: "--salir"; Flags: runhidden waituntilterminated; RunOnceId: "CerrarPrograma"

[UninstallDelete]
; Lo que el programa bajó la primera vez a su carpeta: los paquetes de ppy (en la del importador:
; osu.Game.Resources, BASS…) y tosu (con su configuración y sus registros).
Type: filesandordirs; Name: "{app}\importador"
Type: filesandordirs; Name: "{app}\tosu"

[CustomMessages]
es.BorrarDatos=¿Borrar también los datos de GhostBoard?%n%nSon solo los datos propios de este programa: tus ajustes, las partidas que guardó, los replays que bajó del top en línea y los fantasmas que calculó.%n%nNo toca osu! ni tus replays: esos son del juego y quedan como están.%n%nSi piensas volver a instalarlo, elige «No» y lo encontrarás todo como lo dejaste.
ja.BorrarDatos=GhostBoard のデータも削除しますか？%n%n対象はこのプログラム自身のデータだけです：設定、保存したプレイ、オンラインランキングからダウンロードしたリプレイ、計算済みのゴースト。%n%nosu! 本体やあなたのリプレイには一切触れません。それらはゲームのもので、そのまま残ります。%n%n再インストールする予定がある場合は「いいえ」を選ぶと、すべて元のまま残ります。
zh.BorrarDatos=是否同时删除 GhostBoard 的数据？%n%n仅限本程序自己的数据：你的设置、它保存的成绩、从在线排行榜下载的回放，以及计算好的幽灵数据。%n%n不会改动 osu! 或你的回放：它们属于游戏，会保持原样。%n%n如果你打算重新安装，请选择“否”，一切都会保持原样。
en.BorrarDatos=Also delete GhostBoard’s data?%n%nThis is only this program's own data: your settings, the plays it saved, the replays it downloaded from the online ranking and the ghosts it calculated.%n%nIt does not touch osu! or your replays: those belong to the game and stay as they are.%n%nIf you plan to install it again, choose "No" and everything will be as you left it.

[Code]
// Si el programa está abierto (al actualizar), cerrarlo antes de reemplazar sus archivos.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Codigo: Integer;
begin
  if FileExists(ExpandConstant('{app}\{#Programa}')) then
  begin
    Exec(ExpandConstant('{app}\{#Programa}'), '--salir', '', SW_HIDE, ewWaitUntilTerminated, Codigo);
    Sleep(2000); // se cierra en ~1 s (con tosu y el grabador)
  end;
  Result := '';
end;

// Los datos propios del programa (nunca los de osu!): ver BorrarDatos en [CustomMessages].
procedure BorrarDatos;
var
  Local, Roaming: String;
begin
  Local := ExpandConstant('{localappdata}\GhostBoard');
  Roaming := ExpandConstant('{userappdata}\GhostBoard');
  DelTree(Local + '\datos', True, True, True);      // partidas, replays del top y fantasmas
  DelTree(Local + '\headless', True, True, True);   // el lazer sin ventana del importador
  DelTree(Local + '\webview2', True, True, True);   // lo que guarda la ventana de las páginas
  DelTree(Local + '\descargas', True, True, True);
  DelTree(Local + '\tosu', True, True, True);       // (solo si el programa estaba en OneDrive)
  DeleteFile(Local + '\mapas-stable.json');
  DeleteFile(Local + '\en-uso');
  DeleteFile(Local + '\osu-mod.log');
  DeleteFile(Local + '\osu-mod.anterior.log');
  DeleteFile(Roaming + '\ajustes.json');
  DeleteFile(Roaming + '\credenciales.json');
  RemoveDir(Local);   // las carpetas, solo si quedaron vacías
  RemoveDir(Roaming);
end;

// Al desinstalar, preguntar si borrar también los datos (por defecto, no). Sin ventanas
// (/VERYSILENT) no se borran, salvo con /BORRARDATOS=si.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep <> usPostUninstall then Exit;
  if UninstallSilent then
  begin
    if CompareText(ExpandConstant('{param:BORRARDATOS|no}'), 'si') = 0 then BorrarDatos;
  end
  else if MsgBox(CustomMessage('BorrarDatos'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    BorrarDatos;
end;
