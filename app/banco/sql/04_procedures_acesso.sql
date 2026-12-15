/*
  04 - Cadastro, entrada, passkeys, sessões e recuperação.

  Erros que a API traduz para o usuário:
  51001 e-mail já cadastrado       51002 limite de passkeys
  51003 último meio de entrada     51004 quantidade de códigos
  51005 usuário sem senha
*/
USE [$(banco)];
GO

-- Cria o usuário com CPF, conta e histórico fictícios
CREATE OR ALTER PROCEDURE acesso.usp_criar_usuario
    @nome       nvarchar(100),
    @email      nvarchar(254),
    @senha_hash varchar(255)
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @id_usuario int, @id_conta int, @cpf char(11);
    SET @email = LOWER(TRIM(@email));

    BEGIN TRY
        BEGIN TRANSACTION;
        EXEC interno.usp_gerar_cpf_ficticio @cpf OUTPUT;
        INSERT INTO acesso.usuario (tipo, nome, email, cpf_ficticio, senha_hash, senha_alterada_em)
        VALUES ('cliente', TRIM(@nome), @email, @cpf, @senha_hash, SYSUTCDATETIME());
        SET @id_usuario = SCOPE_IDENTITY();
        EXEC interno.usp_abrir_conta @id_usuario, @id_conta OUTPUT;
        EXEC interno.usp_registrar_evento @id_usuario, 'conta_criada';
        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        IF ERROR_NUMBER() = 2627 AND ERROR_MESSAGE() LIKE '%uq_usuario_email%'
            THROW 51001, N'E-mail já cadastrado.', 1;
        THROW;
    END CATCH;

    SELECT id_usuario, id_publico, nome, email FROM acesso.usuario WHERE id_usuario = @id_usuario;
END;
GO

-- Cada visitante recebe uma conta própria. Assim um não mexe no saldo do outro.
CREATE OR ALTER PROCEDURE acesso.usp_criar_demonstracao
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @id_usuario int, @id_conta int, @cpf char(11);

    BEGIN TRANSACTION;
    EXEC interno.usp_gerar_cpf_ficticio @cpf OUTPUT;
    INSERT INTO acesso.usuario (tipo, nome, email, cpf_ficticio)
    VALUES ('demonstracao', N'Marina Duarte', CONCAT('demo-', LOWER(CONVERT(varchar(36), NEWID())), '@example.com'), @cpf);
    SET @id_usuario = SCOPE_IDENTITY();
    EXEC interno.usp_abrir_conta @id_usuario, @id_conta OUTPUT;
    EXEC interno.usp_registrar_evento @id_usuario, 'demonstracao_criada';
    COMMIT;

    SELECT id_usuario, id_publico, nome, email FROM acesso.usuario WHERE id_usuario = @id_usuario;
END;
GO

-- Dados para a API conferir a senha. Sempre devolve uma linha, exista o e-mail ou não.
CREATE OR ALTER PROCEDURE acesso.usp_obter_para_entrada
    @email      nvarchar(254),
    @email_hash binary(32)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT u.id_usuario, u.senha_hash, f.bloqueado_ate
    FROM (SELECT @email_hash AS email_hash) AS p
    LEFT JOIN acesso.usuario       AS u ON u.email = LOWER(TRIM(@email)) AND u.tipo = 'cliente'
    LEFT JOIN acesso.falha_entrada AS f ON f.email_hash = p.email_hash AND f.bloqueado_ate > SYSUTCDATETIME();
END;
GO

-- 5 falhas bloqueiam a senha por 15 minutos. A contagem recomeça 15 minutos depois da última falha.
CREATE OR ALTER PROCEDURE acesso.usp_registrar_falha
    @email_hash binary(32),
    @id_usuario int = NULL
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @agora datetime2(3) = SYSUTCDATETIME(), @falhas tinyint, @bloqueado_ate datetime2(3);

    BEGIN TRANSACTION;
    SELECT @falhas = IIF(ultima_falha_em < DATEADD(minute, -15, @agora), 0, falhas), @bloqueado_ate = bloqueado_ate
    FROM acesso.falha_entrada WITH (UPDLOCK, HOLDLOCK)
    WHERE email_hash = @email_hash;

    -- Durante o bloqueio, novas tentativas não aumentam o prazo
    IF @bloqueado_ate IS NULL OR @bloqueado_ate <= @agora
    BEGIN
        IF @bloqueado_ate <= @agora SET @falhas = 0;
        SET @falhas = COALESCE(@falhas, 0) + 1;
        SET @bloqueado_ate = IIF(@falhas >= 5, DATEADD(minute, 15, @agora), NULL);

        UPDATE acesso.falha_entrada
        SET falhas = @falhas, ultima_falha_em = @agora, bloqueado_ate = @bloqueado_ate
        WHERE email_hash = @email_hash;
        IF @@ROWCOUNT = 0
            INSERT INTO acesso.falha_entrada (email_hash, falhas, ultima_falha_em, bloqueado_ate)
            VALUES (@email_hash, @falhas, @agora, @bloqueado_ate);

        IF @id_usuario IS NOT NULL
        BEGIN
            EXEC interno.usp_registrar_evento @id_usuario, 'senha_incorreta';
            IF @bloqueado_ate IS NOT NULL EXEC interno.usp_registrar_evento @id_usuario, 'senha_bloqueada';
        END;
    END;
    COMMIT;

    SELECT @bloqueado_ate AS bloqueado_ate;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_limpar_falhas
    @email_hash binary(32)
AS
BEGIN
    SET NOCOUNT ON;
    DELETE FROM acesso.falha_entrada WHERE email_hash = @email_hash;
END;
GO

-- A sessão dura no máximo 12 horas e termina após 10 minutos sem uso
CREATE OR ALTER PROCEDURE acesso.usp_criar_sessao
    @id_usuario int,
    @token_hash binary(32),
    @metodo     varchar(15),
    @aparelho   nvarchar(100)
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    BEGIN TRANSACTION;
    INSERT INTO acesso.sessao (id_usuario, token_hash, metodo, aparelho, expira_em)
    VALUES (@id_usuario, @token_hash, @metodo, @aparelho, DATEADD(hour, 12, SYSUTCDATETIME()));
    DECLARE @id_sessao int = SCOPE_IDENTITY(), @detalhe nvarchar(200) = CONCAT(@metodo, N', ', @aparelho);
    EXEC interno.usp_registrar_evento @id_usuario, 'entrada', @detalhe;
    COMMIT;
    SELECT @id_sessao AS id_sessao;
END;
GO

-- Confere a sessão e renova o prazo. Sem linha no retorno, a sessão não vale.
CREATE OR ALTER PROCEDURE acesso.usp_validar_sessao
    @token_hash binary(32)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @agora datetime2(3) = SYSUTCDATETIME();
    DECLARE @s table (id_sessao int, id_usuario int, metodo varchar(15), criada_em datetime2(3));

    UPDATE acesso.sessao
    SET ultimo_uso_em = @agora
    OUTPUT inserted.id_sessao, inserted.id_usuario, inserted.metodo, inserted.criada_em INTO @s
    WHERE token_hash = @token_hash
      AND encerrada_em IS NULL
      AND expira_em > @agora
      AND ultimo_uso_em > DATEADD(minute, -10, @agora);

    SELECT s.id_sessao, s.id_usuario, s.metodo, u.id_publico, u.nome, u.email, u.tipo, s.criada_em
    FROM @s AS s
    JOIN acesso.usuario AS u ON u.id_usuario = s.id_usuario;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_listar_sessoes
    @id_usuario int
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @agora datetime2(3) = SYSUTCDATETIME();
    SELECT id_sessao, aparelho, metodo, criada_em, ultimo_uso_em
    FROM acesso.sessao
    WHERE id_usuario = @id_usuario AND encerrada_em IS NULL AND expira_em > @agora AND ultimo_uso_em > DATEADD(minute, -10, @agora)
    ORDER BY ultimo_uso_em DESC;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_encerrar_sessao
    @id_usuario int,
    @id_sessao  int
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @linhas int;
    BEGIN TRANSACTION;
    UPDATE acesso.sessao SET encerrada_em = SYSUTCDATETIME()
    WHERE id_sessao = @id_sessao AND id_usuario = @id_usuario AND encerrada_em IS NULL;
    SET @linhas = @@ROWCOUNT;
    IF @linhas > 0 EXEC interno.usp_registrar_evento @id_usuario, 'sessao_encerrada';
    COMMIT;
    SELECT @linhas AS encerradas;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_encerrar_outras_sessoes
    @id_usuario      int,
    @id_sessao_atual int
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @linhas int;
    BEGIN TRANSACTION;
    UPDATE acesso.sessao SET encerrada_em = SYSUTCDATETIME()
    WHERE id_usuario = @id_usuario AND id_sessao <> @id_sessao_atual AND encerrada_em IS NULL;
    SET @linhas = @@ROWCOUNT;
    IF @linhas > 0 EXEC interno.usp_registrar_evento @id_usuario, 'outras_sessoes_encerradas';
    COMMIT;
    SELECT @linhas AS encerradas;
END;
GO

-- Trocar a senha encerra as outras sessões
CREATE OR ALTER PROCEDURE acesso.usp_trocar_senha
    @id_usuario      int,
    @id_sessao_atual int,
    @senha_hash      varchar(255)
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    BEGIN TRANSACTION;
    UPDATE acesso.usuario SET senha_hash = @senha_hash, senha_alterada_em = SYSUTCDATETIME()
    WHERE id_usuario = @id_usuario AND tipo = 'cliente';
    IF @@ROWCOUNT <> 1 THROW 51005, N'Este usuário não tem senha.', 1;
    UPDATE acesso.sessao SET encerrada_em = SYSUTCDATETIME()
    WHERE id_usuario = @id_usuario AND id_sessao <> @id_sessao_atual AND encerrada_em IS NULL;
    EXEC interno.usp_registrar_evento @id_usuario, 'senha_trocada';
    COMMIT;
END;
GO

-- Desafio do WebAuthn, válido por 5 minutos
CREATE OR ALTER PROCEDURE acesso.usp_criar_desafio
    @valor                    varbinary(64),
    @finalidade               varchar(15),
    @id_usuario               int = NULL,
    @id_publico_transferencia uniqueidentifier = NULL
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @id_transferencia bigint, @id uniqueidentifier = NEWID();

    IF @id_publico_transferencia IS NOT NULL
    BEGIN
        SELECT @id_transferencia = t.id_transferencia
        FROM banco.transferencia AS t
        JOIN banco.conta AS c ON c.id_conta = t.id_conta_origem
        WHERE t.id_publico = @id_publico_transferencia AND c.id_usuario = @id_usuario AND t.situacao = 'pendente';
        IF @id_transferencia IS NULL THROW 52001, N'Transferência não encontrada.', 1;
    END;

    -- Aproveita para apagar desafios vencidos, sem precisar de tarefa agendada
    DELETE TOP (100) FROM acesso.desafio WHERE criado_em < DATEADD(day, -1, SYSUTCDATETIME());

    INSERT INTO acesso.desafio (id_desafio, valor, finalidade, id_usuario, id_transferencia, expira_em)
    VALUES (@id, @valor, @finalidade, @id_usuario, @id_transferencia, DATEADD(minute, 5, SYSUTCDATETIME()));
    SELECT @id AS id_desafio;
END;
GO

-- Marca como usado e devolve, em um só comando: dois pedidos iguais nunca passam juntos
CREATE OR ALTER PROCEDURE acesso.usp_consumir_desafio
    @id_desafio uniqueidentifier,
    @finalidade varchar(15),
    @id_usuario int = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @agora datetime2(3) = SYSUTCDATETIME();
    DECLARE @d table (valor varbinary(64));
    UPDATE acesso.desafio
    SET usado_em = @agora
    OUTPUT inserted.valor INTO @d
    WHERE id_desafio = @id_desafio
      AND finalidade = @finalidade
      AND (id_usuario = @id_usuario OR (id_usuario IS NULL AND @id_usuario IS NULL))
      AND usado_em IS NULL
      AND expira_em > @agora;
    SELECT valor FROM @d;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_adicionar_passkey
    @id_usuario    int,
    @credencial    varbinary(1023),
    @chave_publica varbinary(1024),
    @contador      bigint,
    @transportes   varchar(100),
    @sincronizada  bit,
    @apelido       nvarchar(60)
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @total int;
    BEGIN TRANSACTION;
    SELECT @total = COUNT(*) FROM acesso.passkey WITH (UPDLOCK, HOLDLOCK) WHERE id_usuario = @id_usuario;
    IF @total >= 10 THROW 51002, N'Limite de 10 aparelhos atingido.', 1;
    INSERT INTO acesso.passkey (id_usuario, credencial, chave_publica, contador, transportes, sincronizada, apelido)
    VALUES (@id_usuario, @credencial, @chave_publica, @contador, @transportes, @sincronizada, @apelido);
    DECLARE @id int = SCOPE_IDENTITY();
    EXEC interno.usp_registrar_evento @id_usuario, 'passkey_criada', @apelido;
    COMMIT;
    SELECT @id AS id_passkey;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_obter_passkey
    @credencial varbinary(1023)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT p.id_passkey, p.id_usuario, u.id_publico, p.credencial, p.chave_publica, p.contador, p.transportes
    FROM acesso.passkey AS p
    JOIN acesso.usuario AS u ON u.id_usuario = p.id_usuario
    WHERE p.credencial = @credencial;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_registrar_uso_passkey
    @id_passkey int,
    @contador   bigint
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE acesso.passkey SET contador = @contador, ultimo_uso_em = SYSUTCDATETIME() WHERE id_passkey = @id_passkey;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_listar_passkeys
    @id_usuario int
AS
BEGIN
    SET NOCOUNT ON;
    SELECT id_passkey, credencial, transportes, apelido, sincronizada, criada_em, ultimo_uso_em
    FROM acesso.passkey WHERE id_usuario = @id_usuario ORDER BY criada_em;
END;
GO

CREATE OR ALTER PROCEDURE acesso.usp_remover_passkey
    @id_usuario int,
    @id_passkey int
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @apelido nvarchar(60);
    DECLARE @removida table (apelido nvarchar(60));
    BEGIN TRANSACTION;
    DELETE FROM acesso.passkey OUTPUT deleted.apelido INTO @removida
    WHERE id_passkey = @id_passkey AND id_usuario = @id_usuario;
    SELECT @apelido = apelido FROM @removida;
    -- Quem não tem senha não pode ficar sem nenhuma passkey
    IF @apelido IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM acesso.passkey WHERE id_usuario = @id_usuario)
       AND EXISTS (SELECT 1 FROM acesso.usuario WHERE id_usuario = @id_usuario AND senha_hash IS NULL)
        THROW 51003, N'Este é o único meio de entrada da conta.', 1;
    IF @apelido IS NOT NULL EXEC interno.usp_registrar_evento @id_usuario, 'passkey_removida', @apelido;
    COMMIT;
    SELECT COUNT(*) AS removidas FROM @removida;
END;
GO

-- Recebe um JSON com 8 hashes em hexadecimal. Gerar novos códigos invalida os antigos.
CREATE OR ALTER PROCEDURE acesso.usp_trocar_codigos
    @id_usuario int,
    @hashes     nvarchar(max)
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    BEGIN TRANSACTION;
    DELETE FROM acesso.codigo_recuperacao WHERE id_usuario = @id_usuario;
    INSERT INTO acesso.codigo_recuperacao (id_usuario, codigo_hash)
    SELECT DISTINCT @id_usuario, CONVERT(binary(32), CAST(value AS varchar(64)), 2)
    FROM OPENJSON(@hashes) WHERE LEN(value) = 64;
    IF @@ROWCOUNT <> 8 THROW 51004, N'São necessários 8 códigos diferentes.', 1;
    EXEC interno.usp_registrar_evento @id_usuario, 'codigos_gerados';
    COMMIT;
END;
GO

-- Cada código vale uma vez. Sem linha no retorno, o código não vale.
-- A API deve limitar as tentativas com usp_registrar_falha, como faz com a senha.
CREATE OR ALTER PROCEDURE acesso.usp_usar_codigo
    @email       nvarchar(254),
    @codigo_hash binary(32)
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @id_usuario int;
    DECLARE @u table (id_usuario int);
    BEGIN TRANSACTION;
    UPDATE c
    SET usado_em = SYSUTCDATETIME()
    OUTPUT inserted.id_usuario INTO @u
    FROM acesso.codigo_recuperacao AS c
    JOIN acesso.usuario AS u ON u.id_usuario = c.id_usuario
    WHERE u.email = LOWER(TRIM(@email)) AND c.codigo_hash = @codigo_hash AND c.usado_em IS NULL;
    SELECT @id_usuario = id_usuario FROM @u;
    IF @id_usuario IS NOT NULL EXEC interno.usp_registrar_evento @id_usuario, 'codigo_usado';
    COMMIT;
    SELECT id_usuario FROM @u;
END;
GO

-- Dados da tela Segurança que não têm lista própria: situação geral e atividade recente
CREATE OR ALTER PROCEDURE acesso.usp_obter_seguranca
    @id_usuario int
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
        u.senha_alterada_em,
        (SELECT COUNT(*) FROM acesso.codigo_recuperacao AS c WHERE c.id_usuario = u.id_usuario AND c.usado_em IS NULL) AS codigos_restantes,
        (SELECT COUNT(*) FROM acesso.passkey AS p WHERE p.id_usuario = u.id_usuario) AS passkeys
    FROM acesso.usuario AS u WHERE u.id_usuario = @id_usuario;

    SELECT TOP (20) evento, detalhe, ocorrido_em
    FROM auditoria.evento WHERE id_usuario = @id_usuario ORDER BY ocorrido_em DESC, id_evento DESC;
END;
GO
