Set-Location $PSScriptRoot
node --version
if ($LASTEXITCODE -ne 0) { throw 'Instale Node.js 22.16 o superior.' }
Write-Host '777 LEGALTECH v0.9 · Supabase · Solo datos ficticios'
Write-Host 'Abrir http://127.0.0.1:7777 cuando aparezca el mensaje de inicio.'
npm run start:portal
