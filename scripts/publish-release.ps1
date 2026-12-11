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

$ErrorActionPreference = 'Stop'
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

# 1. Commit del codigo. Va antes de compilar porque el instalador guarda el
#    commit del que salio, y asi "Check Update" compara contra el correcto.
Step 'Revisando el repositorio'
$dirty = @(git status --porcelain=v1)
if ($dirty.Count -gt 0) {
  if (-not $Message) { $Message = "Actualiza AbyssCode a $tag" }
  git add -A
  git commit -m $Message | Out-Null
}
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
$head = (git rev-parse HEAD).Trim()

# 2. Compilar
if (-not $SkipBuild) {
  Step "Compilando $tag desde $($head.Substring(0, 7))"
  $buildInfo = Join-Path $root 'resources\build.json'
  Set-Content -Path $buildInfo -Encoding UTF8 -Value (@{ version = $Version; commit = $head; built = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json)
  $log = Join-Path $env:TEMP "abyss-build-$Version.log"
  & pnpm dist *> $log
  if ($LASTEXITCODE -ne 0) {
    Get-Content $log -Tail 25
    throw "La compilacion fallo. Log: $log"
  }
  if (-not (Test-Path $setup)) { throw "No aparecio el instalador: $setup" }
}

if (-not (Test-Path $setup)) { throw "Falta el instalador: $setup" }

# 3. Push del codigo
git push origin $branch

# 3. Subir a la release
Step "Subiendo a la release $tag"
$assets = @($setup)
if (-not $NoModel) {
  if (Test-Path $parts) { $assets += (Get-ChildItem $parts -Filter '*.part*' -File | ForEach-Object { $_.FullName }) }
  if (Test-Path $joiner) { $assets += $joiner }
}

& gh release upload $tag @assets --clobber
if ($LASTEXITCODE -ne 0) { throw "La subida a la release $tag fallo." }

# 4. Comprobar que lo publicado es lo compilado
Step 'Comprobando la descarga'
$check = Join-Path $env:TEMP "abyss-release-check-$Version"
Remove-Item $check -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $check | Out-Null
& gh release download $tag -p "AbyssCode-Setup-$Version.exe" -D $check
$local = (Get-FileHash $setup -Algorithm SHA256).Hash
$remote = (Get-FileHash (Join-Path $check "AbyssCode-Setup-$Version.exe") -Algorithm SHA256).Hash
if ($local -ne $remote) { throw "El exe de la release no coincide con el compilado." }

$listed = (gh release view $tag --json assets | ConvertFrom-Json).assets
Write-Host ''
Write-Host "Release $tag al dia (commit $head)" -ForegroundColor Green
foreach ($asset in $listed) {
  '{0,-40} {1,14:N0}  {2}' -f $asset.name, $asset.size, $asset.updatedAt
}
