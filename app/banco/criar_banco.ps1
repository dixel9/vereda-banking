# Cria ou atualiza o banco. Pode ser executado mais de uma vez: não apaga dados.
# No PC:    criar_banco.ps1
# No Azure: criar_banco.ps1 -Servidor nome.database.windows.net -Usuario voce@exemplo.com -Diretorio ID -Site nome-do-site
param(
    [string]$Servidor = 'localhost',
    [ValidatePattern('^[A-Za-z0-9_]+$')][string]$Banco = 'vereda_app',
    # Administrador do Azure SQL. A senha é pedida pela Microsoft no navegador, nunca por este script.
    [string]$Usuario,
    # ID do diretório (locatário), na página do Microsoft Entra ID no portal
    [ValidatePattern('^[0-9a-fA-F-]*$')][string]$Diretorio,
    # Nome do App Service, que entra no banco com a própria identidade
    [ValidatePattern('^[A-Za-z0-9-]*$')][string]$Site
)
$ErrorActionPreference = 'Stop'
$nuvem = $Servidor -like '*.database.windows.net'
$scripts = @(Get-ChildItem (Join-Path $PSScriptRoot 'sql') -Filter '*.sql' | Sort-Object Name)

if ($nuvem) {
    if (-not $Usuario -or -not $Diretorio) { throw 'Informe -Usuario, o e-mail do administrador do Azure SQL, e -Diretorio, o ID do diretório.' }
    # O banco já existe, criado no portal com a oferta gratuita. Um CREATE DATABASE daqui seria cobrado.
    $arquivos = @($scripts | Where-Object Name -ne '01_criar_banco.sql' | ForEach-Object FullName)
    if ($Site) { $arquivos += Join-Path $PSScriptRoot 'azure\usuario_do_site.sql' }
    $executor = Join-Path $PSScriptRoot '..\api\ferramentas\criar_banco_azure.ts'
    node $executor --servidor $Servidor --banco $Banco --usuario $Usuario --diretorio $Diretorio "--site=$Site" @arquivos
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar o banco no Azure.' }
    return
}

$scripts | ForEach-Object {
    Write-Host $_.Name
    $saida = sqlcmd -S $Servidor -E -C -I -b -f 65001 -W -v banco=$Banco -i $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Falha em $($_.Name):`n$($saida | Select-Object -Last 10 | Out-String)" }
    $saida
}
