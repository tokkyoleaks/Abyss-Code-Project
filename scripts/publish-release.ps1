# Publica AbyssCode en la release de GitHub.
#
# Compila el instalador, sube el exe y las partes del modelo, y comprueba que lo
# que quedo en la release es exactamente lo que se compilo aqui. Cada vez que
# cambie la app o el modelo, se ejecuta esto y la release queda al dia.
#
#   pnpm release            compila y publica
#   pnpm release -SkipBuild solo sube lo que ya esta en release/
#   pnpm release -NoModel   no vuelve a subir las partes del modelo (solo cambio la app)
#
# Requiere `gh auth login` hecho en este equipo.

param(
  [switch]$SkipBuild,
  [switch]$NoModel,
  [string]$Message = '',
  [string]$Version = ''
)

# Los comandos de fuera escriben avisos por stderr; eso no es un fallo. Cada
# paso se comprueba por su codigo de salida.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $Version) {
  $Version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
}
$tag = "v$Version"
$setup = Join-Path $root "release\AbyssCode-Setup-$Version.exe"
$parts = Join-Path $env:LOCALAPPDATA 'AbyssCode\model-parts'
$joiner = Join-Path $root 'unir-modelo.ps1'

function Step($text) { Write-Host "== $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host $text -ForegroundColor Red; exit 1 }
function Run($log, [scriptblock]$block) {
  & $block *> $log
  return $LASTEXITCODE
}

# 1. Commit del codigo. Va antes de compilar porque el instalador guarda el
#    commit del que salio, y asi "Check Update" compara contra el correcto.
Step 'Revisando el repositorio'
$dirty = @(git status --porcelain=v1 2>$null)
if ($dirty.Count -gt 0) {
  if (-not $Message) { $Message = "Actualiza AbyssCode a $tag" }
  git add -A 2>$null | Out-Null
  git commit -m $Message 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail 'No se pudo hacer el commit.' }
}
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
$head = (git rev-parse HEAD).Trim()

# 2. Compilar
if (-not $SkipBuild) {
  Step "Compilando $tag desde $($head.Substring(0, 7))"
  $buildInfo = Join-Path $root 'resources\build.json'
  $stamp = @{ version = $Version; commit = $head; built = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json
  # UTF-8 sin BOM: con BOM, JSON.parse del build.json falla en la app y Check Update
  # creeria siempre que esta al dia.
  [System.IO.File]::WriteAllText($buildInfo, $stamp, (New-Object System.Text.UTF8Encoding $false))
  $log = Join-Path $env:TEMP "abyss-build-$Version.log"
  $code = Run $log { pnpm dist }
  if ($code -ne 0) {
    Get-Content $log -Tail 25
    Fail "La compilacion fallo. Log: $log"
  }
  if (-not (Test-Path $setup)) { Fail "No aparecio el instalador: $setup" }
}

if (-not (Test-Path $setup)) { Fail "Falta el instalador: $setup" }

# 3. Push del codigo
Step "Subiendo $branch a GitHub"
$push = Run (Join-Path $env:TEMP 'abyss-push.log') { git push origin $branch }
if ($push -ne 0) { Get-Content (Join-Path $env:TEMP 'abyss-push.log') -Tail 10; Fail 'El push fallo.' }

# 4. Subir a la release
Step "Subiendo a la release $tag"
$assets = @($setup)
if (-not $NoModel) {
  if (Test-Path $parts) { $assets += (Get-ChildItem $parts -Filter '*.part*' -File | ForEach-Object { $_.FullName }) }
  if (Test-Path $joiner) { $assets += $joiner }
}
$upload = Run (Join-Path $env:TEMP 'abyss-upload.log') { gh release upload $tag @assets --clobber }
if ($upload -ne 0) { Get-Content (Join-Path $env:TEMP 'abyss-upload.log') -Tail 10; Fail "La subida a la release $tag fallo." }

# 5. Comprobar que lo publicado es lo compilado
Step 'Comprobando la descarga'
$check = Join-Path $env:TEMP "abyss-release-check-$Version"
Remove-Item $check -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $check | Out-Null
gh release download $tag -p "AbyssCode-Setup-$Version.exe" -D $check 2>$null
$local = (Get-FileHash $setup -Algorithm SHA256).Hash
$remote = (Get-FileHash (Join-Path $check "AbyssCode-Setup-$Version.exe") -Algorithm SHA256).Hash
if ($local -ne $remote) { Fail 'El exe de la release no coincide con el compilado.' }

$listed = (gh release view $tag --json assets | ConvertFrom-Json).assets
Write-Host ''
Write-Host "Release $tag al dia (commit $($head.Substring(0, 7)))" -ForegroundColor Green
foreach ($asset in $listed) {
  '{0,-40} {1,14:N0}  {2}' -f $asset.name, $asset.size, $asset.updatedAt
}
