# Instala as bibliotecas e cria o .env com uma chave aleatória. Não altera um .env que já existe.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

npm ci
if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar as bibliotecas.' }

if (Test-Path .env) {
    Write-Host 'O .env já existe. Nada foi alterado.'
}
else {
    $chave = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
    (Get-Content .env.example -Raw) -replace '(?m)^CHAVE_HMAC=\r?$', "CHAVE_HMAC=$chave" | Set-Content .env -NoNewline
    Write-Host '.env criado.'
}
