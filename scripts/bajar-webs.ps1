# Baja las librerías de interfaces que AbyssCode usa al construir páginas.
# Prioridad: HTML + Tailwind puro y plantillas completas estáticas, porque
# build_page entrega una página de un solo archivo sin dependencias. Los repos
# React (shadcn, magicui, tremor, open-react) se mantienen como referencia.
$dest = Join-Path $env:LOCALAPPDATA 'AbyssCode\web-repos'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$repos = @(
  # --- HTML + Tailwind puro (se copian directos a una página estática) ---
  @{ n = 'hyperui'; u = 'https://github.com/markmead/hyperui.git' },
  @{ n = 'preline'; u = 'https://github.com/htmlstreamofficial/preline.git' },
  @{ n = 'flowbite'; u = 'https://github.com/themesberg/flowbite.git' },
  @{ n = 'meraki-ui'; u = 'https://github.com/merakiui/merakiui.git' },
  @{ n = 'tailblocks'; u = 'https://github.com/mertJF/tailblocks.git' },
  @{ n = 'floatui'; u = 'https://github.com/MarsX-dev/floatui.git' },
  @{ n = 'daisyui'; u = 'https://github.com/saadeghi/daisyui.git' },
  # --- Componentes de CSS puro (ideales para el modelo local, cero deps) ---
  @{ n = 'uiverse'; u = 'https://github.com/uiverse-io/galaxy.git' },
  # --- Fondos y efectos ---
  @{ n = 'background-snippets'; u = 'https://github.com/ibelick/background-snippets.git' },
  # --- Plantillas COMPLETAS estáticas (para el modo adaptar plantilla) ---
  @{ n = 'tpl-agency'; u = 'https://github.com/StartBootstrap/startbootstrap-agency.git' },
  @{ n = 'tpl-creative'; u = 'https://github.com/StartBootstrap/startbootstrap-creative.git' },
  @{ n = 'tpl-landing'; u = 'https://github.com/StartBootstrap/startbootstrap-landing-page.git' },
  @{ n = 'tpl-admin'; u = 'https://github.com/StartBootstrap/startbootstrap-sb-admin-2.git' },
  @{ n = 'tpl-tailadmin'; u = 'https://github.com/TailAdmin/tailadmin-free-tailwind-dashboard-template.git' },
  # --- Iconos SVG en línea (dan el acabado profesional) ---
  @{ n = 'icons-lucide'; u = 'https://github.com/lucide-icons/lucide.git' },
  @{ n = 'icons-heroicons'; u = 'https://github.com/tailwindlabs/heroicons.git' },
  @{ n = 'icons-tabler'; u = 'https://github.com/tabler/tabler-icons.git' },
  # --- Referencia React (no se copian directos; inspiran el diseño) ---
  @{ n = 'magicui'; u = 'https://github.com/magicuidesign/magicui.git' },
  @{ n = 'shadcn'; u = 'https://github.com/shadcn-ui/ui.git' },
  @{ n = 'tremor'; u = 'https://github.com/tremorlabs/tremor.git' },
  @{ n = 'open-react'; u = 'https://github.com/cruip/open-react-template.git' },
  @{ n = 'cruip-landing'; u = 'https://github.com/cruip/tailwind-landing-page-template.git' }
)
foreach ($r in $repos) {
  $dir = Join-Path $dest $r.n
  if (Test-Path (Join-Path $dir '.git')) { Write-Host "ya esta $($r.n)"; continue }
  Write-Host "bajando $($r.n)"
  git clone --depth 1 $r.u $dir
}
Write-Host "Listo: $dest"
