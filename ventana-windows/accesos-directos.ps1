# Crea (o actualiza) los accesos directos de GhostBoard (versión de desarrollo) en ESTA computadora:
#   - "GhostBoard" en el escritorio y en el menú Inicio (carpeta GhostBoard);
#   - "Compilar GhostBoard", también en los dos.
# Hacen falta porque Windows no deja abrir con doble clic un .cmd o un .exe desde la carpeta de
# red (el disco compartido de la PC con Linux). Lo llama compilar.cmd al terminar.
$programa = Join-Path $env:LOCALAPPDATA 'GhostBoard\compilado\bin\OsuMod\release\osu-mod.exe'
$compilar = Join-Path $PSScriptRoot 'compilar.cmd'
$escritorio = [Environment]::GetFolderPath('Desktop')
$inicio = Join-Path ([Environment]::GetFolderPath('Programs')) 'GhostBoard'
$inicioViejo = Join-Path ([Environment]::GetFolderPath('Programs')) 'osu_mod'
New-Item -ItemType Directory -Path $inicio -Force | Out-Null

$shell = New-Object -ComObject WScript.Shell
# Los de antes del cambio de nombre (2026-12-16), solo si son los que creaba este script.
foreach ($carpeta in @($escritorio, $inicioViejo)) {
    $viejos = @('Marcador fantasma.lnk', 'Compilar el marcador fantasma.lnk')
    if ($carpeta -eq $inicioViejo) { $viejos += 'GhostBoard.lnk', 'Compilar GhostBoard.lnk' }
    foreach ($viejo in $viejos) {
        $ruta = Join-Path $carpeta $viejo
        if ((Test-Path $ruta) -and $shell.CreateShortcut($ruta).Description -like 'osu_mod:*') { Remove-Item $ruta }
    }
}
if ((Test-Path $inicioViejo) -and -not (Get-ChildItem $inicioViejo -Force)) { Remove-Item $inicioViejo }

foreach ($carpeta in @($escritorio, $inicio)) {
    $acceso = $shell.CreateShortcut((Join-Path $carpeta 'GhostBoard.lnk'))
    $acceso.TargetPath = $programa
    $acceso.WorkingDirectory = Split-Path $programa
    $acceso.Description = 'osu_mod: GhostBoard, version de desarrollo' # (sin acentos: PowerShell 5.1)
    $acceso.Save()
}

# Compilar: cmd lee el .cmd de la carpeta de red (leerlo sí se puede). /k deja la ventana abierta
# para ver el resultado. También en el escritorio (en el menú Inicio no se encontraba).
foreach ($carpeta in @($escritorio, $inicio)) {
    $acceso = $shell.CreateShortcut((Join-Path $carpeta 'Compilar GhostBoard.lnk'))
    $acceso.TargetPath = $env:ComSpec
    $acceso.Arguments = "/k `"$compilar`""
    $acceso.WorkingDirectory = $env:USERPROFILE
    $acceso.Description = 'osu_mod: volver a compilar el programa y el importador'
    $acceso.Save()
}

# osu! stable, si está donde lo instala osu! (y donde lazer lo busca para importar).
$stable = Join-Path $env:LOCALAPPDATA 'osu!\osu!.exe'
if (Test-Path $stable) {
    $acceso = $shell.CreateShortcut((Join-Path $escritorio 'osu! (stable).lnk'))
    $acceso.TargetPath = $stable
    $acceso.WorkingDirectory = Split-Path $stable
    $acceso.Description = 'osu! stable'
    $acceso.Save()
}

Write-Host "Accesos directos: escritorio y menu Inicio (carpeta GhostBoard)."
