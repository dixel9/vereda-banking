/*
  05 - Saldo, extrato e transferências.
  Períodos são datas do horário de Brasília, com início e fim incluídos.

  Erros que a API traduz para o usuário:
  52001 transferência não encontrada   52002 chave sem conta
  52003 transferência para si          52004 acima do limite
  52005 saldo insuficiente             52006 transferência expirada
  52007 confirmação inválida           52008 pedido repetido com outros dados
  52009 valor inválido
*/
USE [$(banco)];
GO

-- Começo do dia de Brasília, em UTC
CREATE OR ALTER FUNCTION interno.fn_inicio_dia_utc (@dia date)
RETURNS datetime2(3)
AS
BEGIN
    RETURN CAST(CAST(@dia AS datetime2(3)) AT TIME ZONE 'E. South America Standard Time' AT TIME ZONE 'UTC' AS datetime2(3));
END;
GO

CREATE OR ALTER PROCEDURE banco.usp_obter_conta
    @id_usuario int
AS
BEGIN
    SET NOCOUNT ON;
    SELECT agencia, numero, saldo, limite_transferencia FROM banco.conta WHERE id_usuario = @id_usuario;
END;
GO

-- Três resultados: resumo do período, lançamentos e saídas por categoria
CREATE OR ALTER PROCEDURE banco.usp_obter_extrato
    @id_usuario int,
    @inicio     date,
    @fim        date,
    @tipo       varchar(15) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id_conta int = (SELECT id_conta FROM banco.conta WHERE id_usuario = @id_usuario);
    DECLARE @de datetime2(3) = interno.fn_inicio_dia_utc(@inicio), @ate datetime2(3) = interno.fn_inicio_dia_utc(DATEADD(day, 1, @fim));

    SELECT
        COALESCE((SELECT TOP (1) saldo_apos FROM banco.lancamento
                  WHERE id_conta = @id_conta AND ocorrido_em < @de ORDER BY ocorrido_em DESC, id_lancamento DESC), 0) AS saldo_inicial,
        COALESCE(SUM(IIF(valor > 0, valor, 0)), 0)  AS entradas,
        COALESCE(-SUM(IIF(valor < 0, valor, 0)), 0) AS saidas,
        COALESCE((SELECT TOP (1) saldo_apos FROM banco.lancamento
                  WHERE id_conta = @id_conta AND ocorrido_em < @ate ORDER BY ocorrido_em DESC, id_lancamento DESC), 0) AS saldo_final
    FROM banco.lancamento
    WHERE id_conta = @id_conta AND ocorrido_em >= @de AND ocorrido_em < @ate;

    -- O saldo do dia é calculado antes do filtro de tipo, para não mudar com ele
    WITH periodo AS
    (
        SELECT l.id_lancamento, l.ocorrido_em, l.descricao, l.tipo, l.valor, l.saldo_apos, l.id_categoria, l.id_transferencia,
               CAST(l.ocorrido_em AT TIME ZONE 'UTC' AT TIME ZONE 'E. South America Standard Time' AS date) AS dia
        FROM banco.lancamento AS l
        WHERE l.id_conta = @id_conta AND l.ocorrido_em >= @de AND l.ocorrido_em < @ate
    ),
    com_saldo AS
    (
        SELECT *, FIRST_VALUE(saldo_apos) OVER (PARTITION BY dia ORDER BY ocorrido_em DESC, id_lancamento DESC) AS saldo_dia
        FROM periodo
    )
    SELECT p.id_lancamento, p.dia, p.ocorrido_em, p.descricao, p.tipo, c.nome AS categoria, p.valor, p.saldo_dia, t.id_publico AS id_transferencia
    FROM com_saldo AS p
    JOIN banco.categoria AS c ON c.id_categoria = p.id_categoria
    LEFT JOIN banco.transferencia AS t ON t.id_transferencia = p.id_transferencia
    WHERE @tipo IS NULL OR p.tipo = @tipo
    ORDER BY p.ocorrido_em DESC, p.id_lancamento DESC;

    SELECT c.nome AS categoria, -SUM(l.valor) AS total
    FROM banco.lancamento AS l
    JOIN banco.categoria AS c ON c.id_categoria = l.id_categoria
    WHERE l.id_conta = @id_conta AND l.ocorrido_em >= @de AND l.ocorrido_em < @ate AND l.valor < 0
    GROUP BY c.nome
    ORDER BY total DESC;
END;
GO

-- Para quem o usuário já enviou e os contatos fictícios, que servem para testar
CREATE OR ALTER PROCEDURE banco.usp_listar_contatos
    @id_usuario int
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id_conta int = (SELECT id_conta FROM banco.conta WHERE id_usuario = @id_usuario);

    SELECT TOP (6) u.nome, u.email AS chave, c.numero AS conta, CAST(IIF(e.ultimo IS NULL, 0, 1) AS bit) AS ja_enviou
    FROM acesso.usuario AS u
    JOIN banco.conta AS c ON c.id_usuario = u.id_usuario
    LEFT JOIN (SELECT id_conta_destino, MAX(concluida_em) AS ultimo
               FROM banco.transferencia
               WHERE id_conta_origem = @id_conta AND situacao = 'concluida'
               GROUP BY id_conta_destino) AS e ON e.id_conta_destino = c.id_conta
    WHERE u.id_usuario <> @id_usuario AND (e.ultimo IS NOT NULL OR u.tipo = 'contato')
    ORDER BY e.ultimo DESC, u.nome;
END;
GO

CREATE OR ALTER PROCEDURE banco.usp_buscar_chave
    @id_usuario int,
    @chave      nvarchar(254)
AS
BEGIN
    SET NOCOUNT ON;
    SELECT u.nome, c.numero AS conta
    FROM acesso.usuario AS u
    JOIN banco.conta AS c ON c.id_usuario = u.id_usuario
    WHERE u.email = LOWER(TRIM(@chave)) AND u.id_usuario <> @id_usuario AND u.tipo <> 'demonstracao';
END;
GO

-- Primeira etapa: registra o pedido. Nenhum dinheiro muda de conta.
CREATE OR ALTER PROCEDURE banco.usp_iniciar_transferencia
    @id_usuario         int,
    @chave              nvarchar(254),
    @valor              decimal(15, 2),
    @mensagem           nvarchar(140),
    @chave_idempotencia uniqueidentifier
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @origem int, @saldo decimal(15, 2), @limite decimal(15, 2), @destino int, @id bigint, @agora datetime2(3) = SYSUTCDATETIME();
    DECLARE @destino_anterior int, @valor_anterior decimal(15, 2), @situacao varchar(10), @expira datetime2(3);
    SET @mensagem = NULLIF(TRIM(@mensagem), N'');

    SELECT @origem = id_conta, @saldo = saldo, @limite = limite_transferencia FROM banco.conta WHERE id_usuario = @id_usuario;
    SELECT @destino = c.id_conta
    FROM acesso.usuario AS u
    JOIN banco.conta AS c ON c.id_usuario = u.id_usuario
    WHERE u.email = LOWER(TRIM(@chave)) AND (u.tipo <> 'demonstracao' OR u.id_usuario = @id_usuario);

    IF @valor IS NULL OR @valor <= 0 THROW 52009, N'Informe um valor maior que zero.', 1;
    IF @destino IS NULL              THROW 52002, N'Nenhuma conta com esta chave.', 1;
    IF @destino = @origem            THROW 52003, N'Não dá para transferir para a própria conta.', 1;
    IF @valor > @limite              THROW 52004, N'Valor acima do limite por transferência.', 1;

    BEGIN TRANSACTION;
    SELECT @id = id_transferencia, @destino_anterior = id_conta_destino, @valor_anterior = valor, @situacao = situacao, @expira = expira_em
    FROM banco.transferencia WITH (UPDLOCK, HOLDLOCK)
    WHERE id_conta_origem = @origem AND chave_idempotencia = @chave_idempotencia;

    IF @id IS NULL
    BEGIN
        -- O saldo é conferido de novo na confirmação, com a conta travada
        IF @valor > @saldo THROW 52005, N'Saldo insuficiente.', 1;
        INSERT INTO banco.transferencia (id_conta_origem, id_conta_destino, valor, mensagem, chave_idempotencia, criada_em, expira_em)
        VALUES (@origem, @destino, @valor, @mensagem, @chave_idempotencia, @agora, DATEADD(minute, 5, @agora));
        SET @id = SCOPE_IDENTITY();
    END
    ELSE IF @destino_anterior <> @destino OR @valor_anterior <> @valor
        THROW 52008, N'Este pedido já foi usado com outros dados.', 1;
    ELSE IF @situacao <> 'concluida' AND @expira <= @agora
        THROW 52006, N'O prazo para confirmar terminou.', 1;
    COMMIT;

    SELECT t.id_publico, t.situacao, t.valor, t.mensagem, t.expira_em, u.nome AS destino_nome, c.numero AS destino_conta,
           IIF(t.situacao = 'pendente', @saldo - t.valor, @saldo) AS saldo_depois
    FROM banco.transferencia AS t
    JOIN banco.conta    AS c ON c.id_conta = t.id_conta_destino
    JOIN acesso.usuario AS u ON u.id_usuario = c.id_usuario
    WHERE t.id_transferencia = @id;
END;
GO

CREATE OR ALTER PROCEDURE banco.usp_obter_comprovante
    @id_usuario int,
    @id_publico uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;
    SELECT t.id_publico, t.situacao, t.valor, t.mensagem, t.metodo_confirmacao, t.codigo, t.concluida_em,
           uo.nome AS origem_nome, co.numero AS origem_conta, ud.nome AS destino_nome, cd.numero AS destino_conta
    FROM banco.transferencia AS t
    JOIN banco.conta    AS co ON co.id_conta = t.id_conta_origem
    JOIN acesso.usuario AS uo ON uo.id_usuario = co.id_usuario
    JOIN banco.conta    AS cd ON cd.id_conta = t.id_conta_destino
    JOIN acesso.usuario AS ud ON ud.id_usuario = cd.id_usuario
    WHERE t.id_publico = @id_publico AND t.situacao = 'concluida' AND @id_usuario IN (co.id_usuario, cd.id_usuario);
END;
GO

/*
  Segunda etapa: move o dinheiro.
  passkey = exige o desafio desta transferência, já conferido pela API
  senha   = a API conferiu a senha
  sessao  = só para contas de demonstração, que não têm senha
*/
CREATE OR ALTER PROCEDURE banco.usp_confirmar_transferencia
    @id_usuario int,
    @id_publico uniqueidentifier,
    @metodo     varchar(10),
    @id_desafio uniqueidentifier = NULL
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    DECLARE @id bigint, @origem int, @destino int, @valor decimal(15, 2), @situacao varchar(10), @expira datetime2(3);
    DECLARE @saldo decimal(15, 2), @limite decimal(15, 2), @agora datetime2(3), @menor int, @maior int, @x int;
    DECLARE @nome_origem nvarchar(100), @nome_destino nvarchar(100), @tipo_usuario varchar(15);
    DECLARE @negativo decimal(15, 2), @detalhe nvarchar(200), @h varchar(8);

    BEGIN TRANSACTION;
    SELECT @id = t.id_transferencia, @origem = t.id_conta_origem, @destino = t.id_conta_destino,
           @valor = t.valor, @situacao = t.situacao, @expira = t.expira_em
    FROM banco.transferencia AS t WITH (UPDLOCK, ROWLOCK)
    JOIN banco.conta AS c ON c.id_conta = t.id_conta_origem
    WHERE t.id_publico = @id_publico AND c.id_usuario = @id_usuario;

    IF @id IS NULL THROW 52001, N'Transferência não encontrada.', 1;

    -- Repetir a confirmação devolve o mesmo comprovante e não cobra de novo
    IF @situacao = 'concluida'
    BEGIN
        COMMIT;
        EXEC banco.usp_obter_comprovante @id_usuario, @id_publico;
        RETURN;
    END;

    IF @situacao = 'expirada' OR @expira <= SYSUTCDATETIME()
    BEGIN
        UPDATE banco.transferencia SET situacao = 'expirada' WHERE id_transferencia = @id;
        COMMIT;
        THROW 52006, N'O prazo para confirmar terminou.', 1;
    END;

    SELECT @tipo_usuario = tipo, @nome_origem = nome FROM acesso.usuario WHERE id_usuario = @id_usuario;
    IF @metodo IS NULL
       OR @metodo NOT IN ('passkey', 'senha', 'sessao')
       OR (@metodo = 'senha'  AND @tipo_usuario <> 'cliente')
       OR (@metodo = 'sessao' AND @tipo_usuario <> 'demonstracao')
       OR (@metodo = 'passkey' AND NOT EXISTS
            (SELECT 1 FROM acesso.desafio
             WHERE id_desafio = @id_desafio AND id_transferencia = @id AND id_usuario = @id_usuario
               AND usado_em > DATEADD(minute, -2, SYSUTCDATETIME())))
        THROW 52007, N'Confirmação inválida.', 1;

    -- Trava as duas contas sempre na mesma ordem, para transferências cruzadas não se bloquearem
    SELECT @menor = IIF(@origem < @destino, @origem, @destino), @maior = IIF(@origem < @destino, @destino, @origem);
    SELECT @x = id_conta FROM banco.conta WITH (UPDLOCK, ROWLOCK) WHERE id_conta = @menor;
    SELECT @x = id_conta FROM banco.conta WITH (UPDLOCK, ROWLOCK) WHERE id_conta = @maior;

    SELECT @saldo = saldo, @limite = limite_transferencia FROM banco.conta WITH (UPDLOCK, ROWLOCK) WHERE id_conta = @origem;
    IF @valor > @limite THROW 52004, N'Valor acima do limite por transferência.', 1;
    IF @valor > @saldo  THROW 52005, N'Saldo insuficiente.', 1;

    SELECT @nome_destino = u.nome
    FROM banco.conta AS c
    JOIN acesso.usuario AS u ON u.id_usuario = c.id_usuario
    WHERE c.id_conta = @destino;
    SELECT @agora = SYSUTCDATETIME(), @negativo = -@valor, @h = CONVERT(varchar(8), CRYPT_GEN_RANDOM(4), 2);

    UPDATE banco.transferencia
    SET situacao = 'concluida', concluida_em = @agora, metodo_confirmacao = @metodo, codigo = CONCAT('VRD-', LEFT(@h, 4), '-', RIGHT(@h, 4))
    WHERE id_transferencia = @id;

    EXEC interno.usp_lancar @origem,  7, 'pix_enviado',  @nome_destino, @negativo, @agora, @id;
    EXEC interno.usp_lancar @destino, 1, 'pix_recebido', @nome_origem,  @valor,    @agora, @id;

    SET @detalhe = CONCAT(N'R$ ', FORMAT(@valor, 'N2', 'pt-BR'), N', ', @metodo);
    EXEC interno.usp_registrar_evento @id_usuario, 'transferencia_confirmada', @detalhe;
    COMMIT;

    EXEC banco.usp_obter_comprovante @id_usuario, @id_publico;
END;
GO
