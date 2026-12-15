# Testa as regras em um banco descartável, criado no começo e apagado no fim.
param([string]$Servidor = 'localhost')
$ErrorActionPreference = 'Stop'
$banco = 'vereda_app_teste'

function Invoke-Consulta([string]$Sql, [string]$Em = $banco) {
    $saida = sqlcmd -S $Servidor -E -C -I -b -f 65001 -h -1 -W -s '|' -d $Em -Q "SET NOCOUNT ON; $Sql"
    if ($LASTEXITCODE -ne 0) { throw ($saida -join "`n") }
    $saida
}
function Remove-BancoTeste {
    Invoke-Consulta "IF DB_ID('$banco') IS NOT NULL BEGIN ALTER DATABASE [$banco] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$banco]; END" 'master' | Out-Null
}

Remove-BancoTeste
try {
    & (Join-Path $PSScriptRoot '..\criar_banco.ps1') -Servidor $Servidor -Banco $banco | Out-Null
    # Rodar de novo prova que o script não quebra nem duplica dados
    & (Join-Path $PSScriptRoot '..\criar_banco.ps1') -Servidor $Servidor -Banco $banco | Out-Null

    $saida = sqlcmd -S $Servidor -E -C -I -b -f 65001 -v banco=$banco -i (Join-Path $PSScriptRoot 'testes.sql')
    if ($LASTEXITCODE -ne 0) { throw ($saida | Select-Object -Last 15 | Out-String) }

    # Saque simultâneo: 20 transferências de R$ 400 disputam R$ 4.286,40. Só 10 cabem.
    $hash = '$argon2id$v=19$teste'
    Invoke-Consulta "EXEC acesso.usp_criar_usuario N'Caio Teste', N'caio@example.com', '$hash'; EXEC acesso.usp_criar_usuario N'Dora Teste', N'dora@example.com', '$hash';" | Out-Null
    $caio = [int](Invoke-Consulta "SELECT id_usuario FROM acesso.usuario WHERE email = 'caio@example.com'")
    $dora = [int](Invoke-Consulta "SELECT id_usuario FROM acesso.usuario WHERE email = 'dora@example.com'")

    $pedidos = {
        param($usuario, $chave, $valor, $vezes)
        1..$vezes | ForEach-Object {
            Invoke-Consulta "DECLARE @k uniqueidentifier = NEWID(); EXEC banco.usp_iniciar_transferencia $usuario, N'$chave', $valor, NULL, @k;" | Out-Null
        }
        Invoke-Consulta "SELECT CONCAT('$usuario', ';', t.id_publico) FROM banco.transferencia t JOIN banco.conta c ON c.id_conta = t.id_conta_origem WHERE c.id_usuario = $usuario AND t.situacao = 'pendente'"
    }
    $confirmar = {
        param($lista)
        $lista | ForEach-Object -ThrottleLimit 20 -Parallel {
            $u, $p = $_ -split ';'
            $r = sqlcmd -S $using:Servidor -E -C -I -b -h -1 -W -d $using:banco -Q "SET NOCOUNT ON; EXEC banco.usp_confirmar_transferencia $u, '$p', 'senha';"
            if ($LASTEXITCODE -eq 0) { 'ok' } elseif (($r -join ' ') -match '52005') { 'sem saldo' } else { "outro: $r" }
        }
    }

    $r = & $confirmar (& $pedidos $caio 'livia@example.com' 400 20)
    $ok = ($r -eq 'ok').Count; $sem = ($r -eq 'sem saldo').Count
    $saldo = Invoke-Consulta "SELECT saldo FROM banco.conta WHERE id_usuario = $caio"
    $passou = [int]($ok -eq 10 -and $sem -eq 10 -and $saldo -eq '286.40')
    Invoke-Consulta "EXEC teste.usp_confere N'20 transferências ao mesmo tempo não deixam o saldo negativo', $passou, N'$ok concluídas, $sem sem saldo, saldo $saldo'"

    # Transferências cruzadas: Dora e Eva enviam um ao outro ao mesmo tempo
    Invoke-Consulta "EXEC acesso.usp_criar_usuario N'Eva Teste', N'eva@example.com', '$hash';" | Out-Null
    $eva = [int](Invoke-Consulta "SELECT id_usuario FROM acesso.usuario WHERE email = 'eva@example.com'")
    $lista = @(& $pedidos $dora 'eva@example.com' 10 15) + @(& $pedidos $eva 'dora@example.com' 10 15) | Sort-Object { Get-Random }
    $r = & $confirmar $lista
    $ok = ($r -eq 'ok').Count; $passou = [int]($ok -eq 30)
    $outros = (($r | Where-Object { $_ -ne 'ok' } | Select-Object -First 1) -replace "'", '')
    Invoke-Consulta "EXEC teste.usp_confere N'30 transferências cruzadas terminam sem travar', $passou, N'$ok de 30 $outros'"

    # As conferências do script 08 devem continuar zeradas depois de tudo
    $problemas = (sqlcmd -S $Servidor -E -C -I -b -f 65001 -h -1 -W -s '|' -v banco=$banco -i (Join-Path $PSScriptRoot '..\sql\08_validar_banco.sql')) |
        Where-Object { $_ -match '\|(\d+)$' -and $Matches[1] -ne '0' }
    Invoke-Consulta "EXEC teste.usp_confere N'Saldos e lançamentos batem no final', $([int](-not $problemas)), N'$($problemas -join ', ')'"

    Invoke-Consulta "SELECT CONCAT(IIF(passou = 1, 'OK     ', 'FALHOU '), nome, IIF(passou = 1, '', CONCAT(' -> ', obtido))) FROM teste.resultado ORDER BY id"
    $falhas = [int](Invoke-Consulta 'SELECT COUNT(*) FROM teste.resultado WHERE passou = 0')
    $total = [int](Invoke-Consulta 'SELECT COUNT(*) FROM teste.resultado')
    Write-Host "`n$($total - $falhas) de $total testes passaram."
}
finally {
    Remove-BancoTeste
}
if ($falhas -gt 0) { exit 1 }
