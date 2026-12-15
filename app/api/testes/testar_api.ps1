# Testa a API em um banco descartável, criado no começo e apagado no fim.
param([string]$Servidor = 'localhost')
$ErrorActionPreference = 'Stop'
$banco = 'vereda_app_teste_api'
$apagar = "IF DB_ID('$banco') IS NOT NULL BEGIN ALTER DATABASE [$banco] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$banco]; END"

sqlcmd -S $Servidor -E -C -b -Q $apagar
try {
    & (Join-Path $PSScriptRoot '..\..\banco\criar_banco.ps1') -Servidor $Servidor -Banco $banco | Out-Null
    $env:ORIGEM = 'http://localhost:5173'
    $env:BANCO_CONEXAO = "Driver={ODBC Driver 18 for SQL Server};Server=$Servidor;Database=$banco;Trusted_Connection=yes;TrustServerCertificate=yes;"
    $env:BANCO_USUARIO = 'usuario_api'
    $env:CHAVE_HMAC = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    $env:TURNSTILE_SEGREDO = '1x0000000000000000000000000000000AA'
    Push-Location (Join-Path $PSScriptRoot '..')
    node --test --test-force-exit testes/*.test.ts
    $resultado = $LASTEXITCODE
}
finally {
    Pop-Location -ErrorAction SilentlyContinue
    sqlcmd -S $Servidor -E -C -b -Q $apagar
}
exit $resultado
