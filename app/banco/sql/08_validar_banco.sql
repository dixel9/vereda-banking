/*
  08 - Confere os dados (somente leitura). O esperado é 0 em todas as linhas.
*/
USE [$(banco)];
GO

SET NOCOUNT ON;
WITH corrida AS
(
    SELECT id_conta, valor, saldo_apos,
           LAG(saldo_apos, 1, 0) OVER (PARTITION BY id_conta ORDER BY id_lancamento) AS saldo_antes
    FROM banco.lancamento
)
SELECT 'Conta com saldo diferente da soma dos lançamentos' AS conferencia, COUNT(*) AS problemas
FROM banco.conta AS c
WHERE c.saldo <> COALESCE((SELECT SUM(valor) FROM banco.lancamento AS l WHERE l.id_conta = c.id_conta), 0)
UNION ALL
SELECT 'Lançamento com saldo que não bate com o anterior', COUNT(*) FROM corrida WHERE saldo_antes + valor <> saldo_apos
UNION ALL
SELECT 'Transferência concluída sem os dois lançamentos', COUNT(*)
FROM banco.transferencia AS t
WHERE t.situacao = 'concluida'
  AND (SELECT COUNT(*) FROM banco.lancamento AS l
       WHERE l.id_transferencia = t.id_transferencia
         AND ((l.id_conta = t.id_conta_origem AND l.valor = -t.valor) OR (l.id_conta = t.id_conta_destino AND l.valor = t.valor))) <> 2
UNION ALL
SELECT 'Lançamento de transferência não concluída', COUNT(*)
FROM banco.lancamento AS l
JOIN banco.transferencia AS t ON t.id_transferencia = l.id_transferencia
WHERE t.situacao <> 'concluida'
UNION ALL
SELECT 'CPF fictício que passa na validação oficial', COUNT(*)
FROM acesso.usuario WHERE interno.fn_digitos_cpf(LEFT(cpf_ficticio, 9)) = RIGHT(cpf_ficticio, 2)
UNION ALL
SELECT 'Usuário sem conta', COUNT(*)
FROM acesso.usuario AS u WHERE NOT EXISTS (SELECT 1 FROM banco.conta AS c WHERE c.id_usuario = u.id_usuario);
GO
