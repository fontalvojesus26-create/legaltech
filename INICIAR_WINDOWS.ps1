# Ejecute desde PowerShell con Node.js 22.16+ instalado, en la carpeta extraída.
# Nunca utilice información real en este prototipo.
Set-Location $PSScriptRoot
node --version
if ($LASTEXITCODE -ne 0) { throw 'Instale Node.js 22.16 o superior para ejecutar este prototipo.' }
npm run migrate
if (!(Test-Path './data/.demo_seeded')) {
  $env:DEMO_SEED='1'
  npm run seed
  Remove-Item Env:\DEMO_SEED -ErrorAction SilentlyContinue
  if ($LASTEXITCODE -eq 0) { New-Item -Path './data/.demo_seeded' -ItemType File | Out-Null }
}
Write-Host 'Abrir: http://127.0.0.1:7777'
Start-Process 'http://127.0.0.1:7777'
npm start
