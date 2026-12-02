$ErrorActionPreference='Stop'
$node=Get-Command node -ErrorAction SilentlyContinue
if(-not $node){throw 'Install Node.js LTS, then run this launcher again.'}
$envFile=Join-Path $PSScriptRoot '.env'
if(-not(Test-Path -LiteralPath $envFile)){Copy-Item (Join-Path $PSScriptRoot '.env.example') $envFile;Write-Host 'Created .env. Add your Supabase project URL and publishable key, then run again.';notepad.exe $envFile;exit 0}
Start-Process 'http://localhost:5173'
& $node.Source (Join-Path $PSScriptRoot 'server.mjs')

