/*
  Testes das regras. Rode por testar_banco.ps1, que usa um banco descartável.
  O script se recusa a rodar em um banco cujo nome não termine em _teste.
*/
USE [$(banco)];
GO
IF DB_NAME() NOT LIKE '%[_]teste'
BEGIN
    RAISERROR ('Os testes só rodam em um banco com nome terminado em _teste.', 16, 1);
    SET NOEXEC ON;
END;
GO
CREATE SCHEMA teste;
GO
CREATE TABLE teste.resultado (id int IDENTITY PRIMARY KEY, nome nvarchar(200) NOT NULL, passou bit NOT NULL, obtido nvarchar(400) NULL);
GO
CREATE PROCEDURE teste.usp_confere @nome nvarchar(200), @passou bit, @obtido nvarchar(400) = NULL
AS
    INSERT INTO teste.resultado (nome, passou, obtido) VALUES (@nome, COALESCE(@passou, 0), @obtido);
GO
CREATE PROCEDURE teste.usp_espera_erro @nome nvarchar(200), @sql nvarchar(max), @erro int
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @obtido nvarchar(400) = N'nenhum erro', @numero int = 0;
    BEGIN TRY
        EXEC (@sql);
    END TRY
    BEGIN CATCH
        SELECT @numero = ERROR_NUMBER(), @obtido = CONCAT(ERROR_NUMBER(), N': ', ERROR_MESSAGE());
        IF @@TRANCOUNT > 0 ROLLBACK;
    END CATCH;
    DECLARE @ok bit = IIF(@numero = @erro, 1, 0);
    EXEC teste.usp_confere @nome, @ok, @obtido;
END;
GO

SET NOCOUNT ON;
DECLARE @ok bit, @n int, @obtido nvarchar(400), @sql nvarchar(max);
DECLARE @hash varchar(255) = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdGRldGVzdGU$aGFzaGRldGVzdGU';

------------------------------------------------------------ cadastro
EXEC acesso.usp_criar_usuario N'Ana Teste', N'  ANA@example.com ', @hash;
EXEC acesso.usp_criar_usuario N'Beto Teste', N'beto@example.com', @hash;
EXEC acesso.usp_criar_demonstracao;
EXEC acesso.usp_criar_demonstracao;
DECLARE @ana int = (SELECT id_usuario FROM acesso.usuario WHERE email = 'ana@example.com');
DECLARE @beto int = (SELECT id_usuario FROM acesso.usuario WHERE email = 'beto@example.com');
DECLARE @demo int = (SELECT MIN(id_usuario) FROM acesso.usuario WHERE tipo = 'demonstracao');

SET @ok = IIF((SELECT saldo FROM banco.conta WHERE id_usuario = @ana) = 4286.40, 1, 0);
EXEC teste.usp_confere N'Conta nova nasce com saldo de R$ 4.286,40', @ok;
SET @ok = IIF((SELECT COUNT(*) FROM acesso.usuario WHERE tipo = 'demonstracao') = 2, 1, 0);
EXEC teste.usp_confere N'Cada visitante recebe a própria conta de demonstração', @ok;
EXEC teste.usp_espera_erro N'E-mail repetido é recusado, mesmo com maiúsculas',
    N'EXEC acesso.usp_criar_usuario N''Outra'', N''Ana@Example.com'', ''$argon2id$x''', 51001;
EXEC teste.usp_espera_erro N'Senha sem hash Argon2id é recusada',
    N'EXEC acesso.usp_criar_usuario N''Cris'', N''cris@example.com'', ''senha em texto''', 547;
SET @ok = IIF(interno.fn_digitos_cpf('529982247') = '25' AND interno.fn_digitos_cpf('111444777') = '35', 1, 0);
EXEC teste.usp_confere N'Cálculo do dígito do CPF confere com exemplos conhecidos', @ok;

------------------------------------------------------------ bloqueio de senha
DECLARE @h1 binary(32) = HASHBYTES('SHA2_256', 'ana'), @h2 binary(32) = HASHBYTES('SHA2_256', 'nao existe');
SET @n = 1;
WHILE @n <= 4 BEGIN EXEC acesso.usp_registrar_falha @h1, @ana; SET @n += 1; END;
SET @ok = IIF((SELECT bloqueado_ate FROM acesso.falha_entrada WHERE email_hash = @h1) IS NULL, 1, 0);
EXEC teste.usp_confere N'4 senhas erradas ainda não bloqueiam', @ok;
EXEC acesso.usp_registrar_falha @h1, @ana;
DECLARE @bloqueio datetime2(3) = (SELECT bloqueado_ate FROM acesso.falha_entrada WHERE email_hash = @h1);
SET @ok = IIF(DATEDIFF(second, SYSUTCDATETIME(), @bloqueio) BETWEEN 890 AND 901, 1, 0);
EXEC teste.usp_confere N'A 5ª senha errada bloqueia por 15 minutos', @ok;
EXEC acesso.usp_registrar_falha @h1, @ana;
SET @ok = IIF((SELECT bloqueado_ate FROM acesso.falha_entrada WHERE email_hash = @h1) = @bloqueio, 1, 0);
EXEC teste.usp_confere N'Insistir durante o bloqueio não aumenta o prazo', @ok;
UPDATE acesso.falha_entrada SET bloqueado_ate = DATEADD(second, -1, SYSUTCDATETIME()) WHERE email_hash = @h1;
EXEC acesso.usp_registrar_falha @h1, @ana;
SET @ok = IIF((SELECT falhas FROM acesso.falha_entrada WHERE email_hash = @h1) = 1, 1, 0);
EXEC teste.usp_confere N'Depois do bloqueio, a contagem recomeça', @ok;
SET @n = 1;
WHILE @n <= 5 BEGIN EXEC acesso.usp_registrar_falha @h2; SET @n += 1; END;
SET @ok = IIF((SELECT bloqueado_ate FROM acesso.falha_entrada WHERE email_hash = @h2) IS NOT NULL, 1, 0);
EXEC teste.usp_confere N'E-mail sem conta bloqueia igual', @ok;

------------------------------------------------------------ sessões
DECLARE @t1 binary(32) = HASHBYTES('SHA2_256', 't1'), @t2 binary(32) = HASHBYTES('SHA2_256', 't2'), @t3 binary(32) = HASHBYTES('SHA2_256', 't3');
DECLARE @s table (id_sessao int, id_usuario int, metodo varchar(15), id_publico uniqueidentifier, nome nvarchar(100), email nvarchar(254), tipo varchar(15), criada_em datetime2(3));
EXEC acesso.usp_criar_sessao @ana, @t1, 'senha', N'Edge no Windows';
EXEC acesso.usp_criar_sessao @ana, @t2, 'passkey', N'Chrome no Android';
EXEC acesso.usp_criar_sessao @beto, @t3, 'senha', N'Firefox no Linux';
INSERT INTO @s EXEC acesso.usp_validar_sessao @t1;
SET @ok = IIF((SELECT id_usuario FROM @s) = @ana, 1, 0);
EXEC teste.usp_confere N'Sessão ativa é aceita', @ok;
DECLARE @s1 int = (SELECT id_sessao FROM acesso.sessao WHERE token_hash = @t1), @s3 int = (SELECT id_sessao FROM acesso.sessao WHERE token_hash = @t3);
EXEC acesso.usp_encerrar_sessao @ana, @s3;
SET @ok = IIF((SELECT encerrada_em FROM acesso.sessao WHERE id_sessao = @s3) IS NULL, 1, 0);
EXEC teste.usp_confere N'Um usuário não encerra a sessão de outro', @ok;
EXEC acesso.usp_encerrar_outras_sessoes @ana, @s1;
DELETE FROM @s; INSERT INTO @s EXEC acesso.usp_validar_sessao @t2;
SET @ok = IIF(NOT EXISTS (SELECT 1 FROM @s) AND (SELECT encerrada_em FROM acesso.sessao WHERE id_sessao = @s1) IS NULL, 1, 0);
EXEC teste.usp_confere N'Encerrar as outras mantém só a atual', @ok;
UPDATE acesso.sessao SET ultimo_uso_em = DATEADD(minute, -11, SYSUTCDATETIME()) WHERE id_sessao = @s1;
DELETE FROM @s; INSERT INTO @s EXEC acesso.usp_validar_sessao @t1;
SET @ok = IIF(NOT EXISTS (SELECT 1 FROM @s), 1, 0);
EXEC teste.usp_confere N'Sessão parada há 11 minutos é recusada', @ok;
UPDATE acesso.sessao SET ultimo_uso_em = SYSUTCDATETIME(), expira_em = DATEADD(second, -1, SYSUTCDATETIME()) WHERE id_sessao = @s1;
DELETE FROM @s; INSERT INTO @s EXEC acesso.usp_validar_sessao @t1;
SET @ok = IIF(NOT EXISTS (SELECT 1 FROM @s), 1, 0);
EXEC teste.usp_confere N'Sessão com mais de 12 horas é recusada', @ok;

------------------------------------------------------------ recuperação
DECLARE @json nvarchar(max) =
    (SELECT CONCAT('[', STRING_AGG(CONCAT('"', CONVERT(varchar(64), HASHBYTES('SHA2_256', CONCAT('cod', value)), 2), '"'), ','), ']') FROM GENERATE_SERIES(1, 8));
DECLARE @cod binary(32) = HASHBYTES('SHA2_256', 'cod1');
DECLARE @u table (id_usuario int);
EXEC acesso.usp_trocar_codigos @ana, @json;
INSERT INTO @u EXEC acesso.usp_usar_codigo N'ana@example.com', @cod;
SET @ok = IIF((SELECT COUNT(*) FROM @u) = 1, 1, 0);
EXEC teste.usp_confere N'Código de recuperação funciona uma vez', @ok;
DELETE FROM @u; INSERT INTO @u EXEC acesso.usp_usar_codigo N'ana@example.com', @cod;
SET @ok = IIF(NOT EXISTS (SELECT 1 FROM @u), 1, 0);
EXEC teste.usp_confere N'O mesmo código não funciona de novo', @ok;
SET @sql = CONCAT(N'EXEC acesso.usp_trocar_codigos ', @ana, N', N''["', REPLICATE('A', 64), N'"]''');
EXEC teste.usp_espera_erro N'Menos de 8 códigos é recusado', @sql, 51004;
SET @ok = IIF((SELECT COUNT(*) FROM acesso.codigo_recuperacao WHERE id_usuario = @ana) = 8, 1, 0);
EXEC teste.usp_confere N'A recusa mantém os códigos anteriores', @ok;

------------------------------------------------------------ transferências
DECLARE @k1 uniqueidentifier = NEWID(), @k2 uniqueidentifier = NEWID(), @k3 uniqueidentifier = NEWID(), @k4 uniqueidentifier = NEWID();
EXEC banco.usp_iniciar_transferencia @ana, N'livia@example.com', 250, N'Passagem', @k1;
EXEC banco.usp_iniciar_transferencia @ana, N'livia@example.com', 250, N'Passagem', @k1;
SET @ok = IIF((SELECT COUNT(*) FROM banco.transferencia WHERE chave_idempotencia = @k1) = 1, 1, 0);
EXEC teste.usp_confere N'Repetir o pedido não cria outra transferência', @ok;
SET @ok = IIF((SELECT saldo FROM banco.conta WHERE id_usuario = @ana) = 4286.40, 1, 0);
EXEC teste.usp_confere N'Iniciar não move dinheiro', @ok;
DECLARE @p1 uniqueidentifier = (SELECT id_publico FROM banco.transferencia WHERE chave_idempotencia = @k1);

SET @sql = CONCAT(N'EXEC banco.usp_iniciar_transferencia ', @ana, N', N''livia@example.com'', 300, NULL, ''', @k1, N'''');
EXEC teste.usp_espera_erro N'A mesma chave com outro valor é recusada', @sql, 52008;
SET @sql = CONCAT(N'DECLARE @k uniqueidentifier = NEWID(); EXEC banco.usp_iniciar_transferencia ', @ana, N', N''livia@example.com'', 1000.01, NULL, @k');
EXEC teste.usp_espera_erro N'Valor acima do limite é recusado', @sql, 52004;
SET @sql = CONCAT(N'DECLARE @k uniqueidentifier = NEWID(); EXEC banco.usp_iniciar_transferencia ', @ana, N', N''livia@example.com'', -5, NULL, @k');
EXEC teste.usp_espera_erro N'Valor negativo é recusado', @sql, 52009;
SET @sql = CONCAT(N'DECLARE @k uniqueidentifier = NEWID(); EXEC banco.usp_iniciar_transferencia ', @ana, N', N''ana@example.com'', 5, NULL, @k');
EXEC teste.usp_espera_erro N'Transferir para si é recusado', @sql, 52003;
SET @sql = CONCAT(N'DECLARE @k uniqueidentifier = NEWID(); EXEC banco.usp_iniciar_transferencia ', @ana, N', N''ninguem@example.com'', 5, NULL, @k');
EXEC teste.usp_espera_erro N'Chave sem conta é recusada', @sql, 52002;
SET @sql = CONCAT(N'EXEC banco.usp_confirmar_transferencia ', @beto, N', ''', @p1, N''', ''senha''');
EXEC teste.usp_espera_erro N'Um usuário não confirma a transferência de outro', @sql, 52001;
SET @sql = CONCAT(N'EXEC banco.usp_confirmar_transferencia ', @ana, N', ''', @p1, N''', ''passkey''');
EXEC teste.usp_espera_erro N'Passkey sem desafio é recusada', @sql, 52007;
SET @sql = CONCAT(N'EXEC banco.usp_confirmar_transferencia ', @ana, N', ''', @p1, N''', ''sessao''');
EXEC teste.usp_espera_erro N'Cliente não confirma só com a sessão', @sql, 52007;

-- O desafio de uma transferência não serve para outra
DECLARE @bytes varbinary(64) = CRYPT_GEN_RANDOM(32);
DECLARE @d table (id uniqueidentifier);
DECLARE @v table (valor varbinary(64));
EXEC banco.usp_iniciar_transferencia @ana, N'rafael@example.com', 900, NULL, @k2;
DECLARE @p2 uniqueidentifier = (SELECT id_publico FROM banco.transferencia WHERE chave_idempotencia = @k2);
INSERT INTO @d EXEC acesso.usp_criar_desafio @bytes, 'transferencia', @ana, @p1;
DECLARE @d1 uniqueidentifier = (SELECT id FROM @d);
SET @sql = CONCAT(N'EXEC banco.usp_confirmar_transferencia ', @ana, N', ''', @p1, N''', ''passkey'', ''', @d1, N'''');
EXEC teste.usp_espera_erro N'Desafio ainda não assinado é recusado', @sql, 52007;
INSERT INTO @v EXEC acesso.usp_consumir_desafio @d1, 'transferencia', @beto;
SET @ok = IIF(NOT EXISTS (SELECT 1 FROM @v), 1, 0);
EXEC teste.usp_confere N'Um usuário não usa o desafio de outro', @ok;
INSERT INTO @v EXEC acesso.usp_consumir_desafio @d1, 'transferencia', @ana;
INSERT INTO @v EXEC acesso.usp_consumir_desafio @d1, 'transferencia', @ana;
SET @ok = IIF((SELECT COUNT(*) FROM @v) = 1, 1, 0);
EXEC teste.usp_confere N'O desafio vale uma vez só', @ok;
SET @sql = CONCAT(N'EXEC banco.usp_confirmar_transferencia ', @ana, N', ''', @p2, N''', ''passkey'', ''', @d1, N'''');
EXEC teste.usp_espera_erro N'O desafio de uma transferência não confirma outra', @sql, 52007;

EXEC banco.usp_confirmar_transferencia @ana, @p1, 'passkey', @d1;
EXEC banco.usp_confirmar_transferencia @ana, @p1, 'passkey', @d1;
SET @ok = IIF((SELECT saldo FROM banco.conta WHERE id_usuario = @ana) = 4036.40, 1, 0);
EXEC teste.usp_confere N'Confirmar duas vezes cobra uma vez só', @ok;
SET @ok = IIF((SELECT c.saldo FROM banco.conta AS c JOIN acesso.usuario AS u ON u.id_usuario = c.id_usuario WHERE u.email = 'livia@example.com') = 4536.40, 1, 0);
EXEC teste.usp_confere N'Quem recebe ganha o mesmo valor', @ok;

UPDATE banco.transferencia SET expira_em = DATEADD(second, -1, SYSUTCDATETIME()) WHERE id_publico = @p2;
SET @sql = CONCAT(N'EXEC banco.usp_confirmar_transferencia ', @ana, N', ''', @p2, N''', ''senha''');
EXEC teste.usp_espera_erro N'Transferência vencida é recusada', @sql, 52006;
SET @ok = IIF((SELECT situacao FROM banco.transferencia WHERE id_publico = @p2) = 'expirada', 1, 0);
EXEC teste.usp_confere N'E fica marcada como expirada', @ok;

SET @sql = CONCAT(N'EXEC banco.usp_iniciar_transferencia ', @ana, N', N''rafael@example.com'', 900, NULL, ''', @k2, N'''');
EXEC teste.usp_espera_erro N'Repetir um pedido vencido é recusado', @sql, 52006;

EXEC banco.usp_iniciar_transferencia @demo, N'teo@example.com', 10, NULL, @k3;
DECLARE @p3 uniqueidentifier = (SELECT id_publico FROM banco.transferencia WHERE chave_idempotencia = @k3);
EXEC banco.usp_confirmar_transferencia @demo, @p3, 'sessao';
SET @ok = IIF((SELECT saldo FROM banco.conta WHERE id_usuario = @demo) = 4276.40, 1, 0);
EXEC teste.usp_confere N'Conta de demonstração confirma pela sessão', @ok;

-- O saldo pode cair entre iniciar e confirmar
EXEC banco.usp_iniciar_transferencia @beto, N'teo@example.com', 1000, NULL, @k4;
DECLARE @p4 uniqueidentifier = (SELECT id_publico FROM banco.transferencia WHERE chave_idempotencia = @k4);
DECLARE @conta_beto int = (SELECT id_conta FROM banco.conta WHERE id_usuario = @beto), @agora datetime2(3) = SYSUTCDATETIME();
BEGIN TRANSACTION; EXEC interno.usp_lancar @conta_beto, 6, 'compra', N'Compra grande', -4000, @agora; COMMIT;
SET @sql = CONCAT(N'EXEC banco.usp_confirmar_transferencia ', @beto, N', ''', @p4, N''', ''senha''');
EXEC teste.usp_espera_erro N'Saldo que caiu antes de confirmar é recusado', @sql, 52005;

------------------------------------------------------------ extrato
DECLARE @hoje date = CAST(SYSUTCDATETIME() AT TIME ZONE 'UTC' AT TIME ZONE 'E. South America Standard Time' AS date);
DECLARE @de date = DATEADD(day, -60, @hoje);
EXEC banco.usp_obter_extrato @ana, @de, @hoje;
SET @ok = IIF(interno.fn_inicio_dia_utc('2026-12-15') = '2026-12-15T03:00:00', 1, 0);
EXEC teste.usp_confere N'O dia começa à meia-noite de Brasília', @ok;

------------------------------------------------------------ permissões da API
CREATE USER api_teste WITHOUT LOGIN;
ALTER ROLE papel_api ADD MEMBER api_teste;
GRANT EXECUTE ON SCHEMA::teste TO api_teste;
SET @sql = CONCAT(N'EXECUTE AS USER = ''api_teste''; EXEC banco.usp_obter_conta ', @ana, N'; REVERT;');
BEGIN TRY EXEC (@sql); SET @ok = 1; END TRY BEGIN CATCH SET @ok = 0; END CATCH;
EXEC teste.usp_confere N'A API executa as procedures liberadas', @ok;
EXEC teste.usp_espera_erro N'A API não lê tabela diretamente', N'EXECUTE AS USER = ''api_teste''; SELECT senha_hash FROM acesso.usuario;', 229;
EXEC teste.usp_espera_erro N'A API não muda saldo diretamente', N'EXECUTE AS USER = ''api_teste''; UPDATE banco.conta SET saldo = 999999;', 229;
EXEC teste.usp_espera_erro N'A API não apaga a auditoria', N'EXECUTE AS USER = ''api_teste''; DELETE FROM auditoria.evento;', 229;
EXEC teste.usp_espera_erro N'A API não chama rotina interna', N'EXECUTE AS USER = ''api_teste''; EXEC interno.usp_lancar 1, 1, ''salario'', N''x'', 1, ''2026-01-01'';', 229;
GO
SET NOEXEC OFF;
GO
