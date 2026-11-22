# Installs Talabia for all users into C:\Program Files\Talabia (one UAC prompt: the owner presses Yes).
#
# Why this script exists: with "/D=C:\Program Files\Talabia" the installer cut the path at the space and Talabia
# landed in C:\Program twice. NSIS wants /D= last and unquoted, and the electron-builder installer re-launches
# itself for /allusers, splitting a spaced path on the way. So /D= gets the space-free 8.3 name (C:\PROGRA~1\...),
# the arguments are ONE string, and the result is checked afterwards (installed exe + version, nothing in C:\Program).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\install.ps1 [-Setup <path>] [-Target <dir>] [-DryRun]
#   -DryRun prints the exact command line and stops (no UAC, nothing installed).
param(
  [string]$Setup = '',
  [string]$Target = (Join-Path $env:ProgramFiles 'Talabia'),
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Get-ShortDir([string]$dir) {
  # the 8.3 name has no spaces (C:\Program Files -> C:\PROGRA~1). The electron-builder installer re-launches itself
  # for /allusers and splits a spaced /D on the way, so a space must never reach it.
  $dir = $dir.TrimEnd('\')
  if ($dir -notmatch ' ') { return $dir }
  $fso = New-Object -ComObject Scripting.FileSystemObject
  $parent = Split-Path -Parent $dir; $leaf = Split-Path -Leaf $dir
  if (Test-Path $dir) { $short = $fso.GetFolder($dir).ShortPath }
  else { $short = Join-Path $fso.GetFolder($parent).ShortPath $leaf }
  if ($short -match ' ') { throw ('no space-free (8.3) name for ' + $dir + ' - install with the setup wizard instead') }
  return $short
}
function Get-InstallArgs([string]$dir) {
  if ($dir -match '"') { throw 'the target folder must not contain quotes' }
  # one string; /D= last, unquoted and space-free
  return '/S /allusers /D=' + (Get-ShortDir $dir)
}

if (-not $Setup) {
  $Setup = Get-ChildItem (Join-Path $root 'installer') -Filter 'Talabia-Setup-*.exe' |
    Sort-Object { [version]($_.BaseName -replace '^Talabia-Setup-', '') } -Descending |
    Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Setup -or -not (Test-Path $Setup)) { throw 'installer not found: ' + $Setup }
$argLine = Get-InstallArgs $Target
Write-Output ('setup : ' + $Setup)
Write-Output ('args  : ' + $argLine)
if ($DryRun) { return }

$running = Get-Process -Name 'Talabia' -ErrorAction SilentlyContinue
if ($running) { throw 'Talabia is open - close it first (nothing was installed)' }

$cutDir = Join-Path (Split-Path -Qualifier $Target) (($Target.Substring(3)) -split ' ')[0]
$cutBefore = Test-Path (Join-Path $cutDir 'Talabia.exe')

$p = Start-Process -FilePath $Setup -ArgumentList $argLine -Verb RunAs -Wait -PassThru
Write-Output ('exit  : ' + $p.ExitCode)

$exe = Join-Path $Target 'Talabia.exe'
if (-not (Test-Path $exe)) { throw ('NOT installed in ' + $Target) }
$ver = (Get-Item $exe).VersionInfo.ProductVersion
Write-Output ('ok    : ' + $exe + '  version ' + $ver)
if (-not $cutBefore -and (Test-Path (Join-Path $cutDir 'Talabia.exe'))) { throw ('a copy also landed in ' + $cutDir + ' - the path was cut') }
