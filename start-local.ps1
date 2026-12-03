$ErrorActionPreference = 'Stop'
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) { throw 'Install Node.js LTS, then run this launcher again.' }
Start-Process 'http://localhost:5173/'
& $nodeCommand.Source (Join-Path $PSScriptRoot 'server.mjs')
