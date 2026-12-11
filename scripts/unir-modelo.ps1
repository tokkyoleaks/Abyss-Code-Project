# Junta las partes de AbyssCode-30B-Albitrated.gguf que vienen en la release.
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$parts = Get-ChildItem -Path $here -Filter 'AbyssCode-30B-Albitrated.gguf.part*' | Sort-Object Name
if ($parts.Count -eq 0) {
  Write-Host 'No hay partes en esta carpeta.'
  exit 1
}
$out = Join-Path $here 'AbyssCode-30B-Albitrated.gguf'
$stream = [System.IO.File]::Create($out)
try {
  foreach ($part in $parts) {
    Write-Host $part.Name
    $input = [System.IO.File]::OpenRead($part.FullName)
    try { $input.CopyTo($stream) } finally { $input.Dispose() }
  }
} finally {
  $stream.Dispose()
}
Write-Host "Listo: $out"
