# Baja las librerías de interfaces que AbyssCode usa al construir páginas.
$dest = Join-Path $env:LOCALAPPDATA 'AbyssCode\web-repos'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$repos = @(
  @{ n = 'hyperui'; u = 'https://github.com/markmead/hyperui.git' },
  @{ n = 'magicui'; u = 'https://github.com/magicuidesign/magicui.git' },
  @{ n = 'shadcn'; u = 'https://github.com/shadcn-ui/ui.git' },
  @{ n = 'flowbite'; u = 'https://github.com/themesberg/flowbite.git' },
  @{ n = 'floatui'; u = 'https://github.com/MarsX-dev/floatui.git' },
  @{ n = 'daisyui'; u = 'https://github.com/saadeghi/daisyui.git' },
  @{ n = 'tremor'; u = 'https://github.com/tremorlabs/tremor.git' },
  @{ n = 'background-snippets'; u = 'https://github.com/ibelick/background-snippets.git' },
  @{ n = 'preline'; u = 'https://github.com/htmlstreamofficial/preline.git' },
  @{ n = 'open-react'; u = 'https://github.com/cruip/open-react-template.git' }
)
foreach ($r in $repos) {
  $dir = Join-Path $dest $r.n
  if (Test-Path (Join-Path $dir '.git')) { Write-Host "ya esta $($r.n)"; continue }
  Write-Host "bajando $($r.n)"
  git clone --depth 1 $r.u $dir
}
Write-Host "Listo: $dest"
