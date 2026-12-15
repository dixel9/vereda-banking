# Monta o pacote de publicação em app\pacote e em app\pacote.zip. Não envia nada para a internet.
param(
    # Chave pública do Turnstile, do painel da Cloudflare. Não é segredo: ela aparece na página.
    [Parameter(Mandatory)][string]$ChaveDoCaptcha,
    # Aceita a chave de teste, para experimentar o pacote no PC
    [switch]$Teste
)
$ErrorActionPreference = 'Stop'
if (-not $Teste -and $ChaveDoCaptcha -match '^[123]x0+') { throw 'Esta é uma chave de teste, que não protege o site. Use a chave real ou acrescente -Teste.' }

# npm.cmd, porque o npm.ps1 não recebe argumentos repassados por uma função
function Invoke-Npm { npm.cmd @args; if ($LASTEXITCODE -ne 0) { throw "Falha em: npm $args" } }

$api = Join-Path $PSScriptRoot 'api'
$web = Join-Path $PSScriptRoot 'web'
$pacote = Join-Path $PSScriptRoot 'pacote'
$zip = "$pacote.zip"

Invoke-Npm --prefix $api run tipos
$anterior = $env:VITE_TURNSTILE_CHAVE
try {
    $env:VITE_TURNSTILE_CHAVE = $ChaveDoCaptcha
    Invoke-Npm --prefix $web run build
}
finally { $env:VITE_TURNSTILE_CHAVE = $anterior }

foreach ($antigo in $pacote, $zip) { if (Test-Path $antigo) { Remove-Item $antigo -Recurse -Force } }
New-Item -ItemType Directory $pacote | Out-Null
# Só o necessário: o .env, os testes e o banco ficam de fora
Copy-Item (Join-Path $api 'src'), (Join-Path $api 'package.json'), (Join-Path $api 'package-lock.json') $pacote -Recurse
Copy-Item (Join-Path $web 'dist') (Join-Path $pacote 'telas') -Recurse
# Sem o conector do Windows, que é opcional, nada depende do sistema. O mesmo pacote roda no Linux.
Invoke-Npm --prefix $pacote ci --omit=dev --omit=optional --ignore-scripts

if (Get-ChildItem $pacote -Recurse -Include '*.node', '.env*' -Force) { throw 'O pacote tem arquivo que não devia: binário do Windows ou .env.' }
Compress-Archive (Join-Path $pacote '*') $zip
Write-Host ('Pacote pronto: {0} ({1:N1} MB)' -f $zip, ((Get-Item $zip).Length / 1MB))
