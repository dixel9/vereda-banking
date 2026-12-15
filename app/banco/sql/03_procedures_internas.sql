/*
  03 - Rotinas internas. A API não pode chamar nada deste schema.
*/
USE [$(banco)];
GO

-- Dígitos verificadores de um CPF, a partir dos 9 primeiros números
CREATE OR ALTER FUNCTION interno.fn_digitos_cpf (@base char(9))
RETURNS char(2)
AS
BEGIN
    DECLARE @i int = 1, @soma1 int = 0, @soma2 int = 0, @d1 int, @d2 int;
    WHILE @i <= 9
    BEGIN
        SET @soma1 += CAST(SUBSTRING(@base, @i, 1) AS int) * (11 - @i);
        SET @soma2 += CAST(SUBSTRING(@base, @i, 1) AS int) * (12 - @i);
        SET @i += 1;
    END;
    SET @d1 = (@soma1 * 10) % 11 % 10;
    SET @d2 = ((@soma2 + @d1 * 2) * 10) % 11 % 10;
    RETURN CONCAT(@d1, @d2);
END;
GO

-- Gera um CPF que nunca é válido: o último dígito é sempre o errado
CREATE OR ALTER PROCEDURE interno.usp_gerar_cpf_ficticio
    @cpf char(11) OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @base char(9), @digitos char(2);
    SET @cpf = NULL;
    WHILE @cpf IS NULL OR EXISTS (SELECT 1 FROM acesso.usuario WHERE cpf_ficticio = @cpf)
    BEGIN
        SET @base = RIGHT(CONCAT('000000000', CAST(CRYPT_GEN_RANDOM(6) AS bigint) % 1000000000), 9);
        SET @digitos = interno.fn_digitos_cpf(@base);
        SET @cpf = CONCAT(@base, LEFT(@digitos, 1), (CAST(RIGHT(@digitos, 1) AS int) + 1) % 10);
    END;
END;
GO

CREATE OR ALTER PROCEDURE interno.usp_registrar_evento
    @id_usuario int,
    @evento     varchar(40),
    @detalhe    nvarchar(200) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO auditoria.evento (id_usuario, evento, detalhe) VALUES (@id_usuario, @evento, @detalhe);
END;
GO

-- Único lugar que muda saldo. Saldo e lançamento mudam juntos.
CREATE OR ALTER PROCEDURE interno.usp_lancar
    @id_conta         int,
    @id_categoria     tinyint,
    @tipo             varchar(15),
    @descricao        nvarchar(100),
    @valor            decimal(15, 2),
    @ocorrido_em      datetime2(3),
    @id_transferencia bigint = NULL
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    IF @@TRANCOUNT = 0 THROW 59001, N'usp_lancar precisa de uma transação aberta.', 1;

    DECLARE @saldo table (saldo decimal(15, 2));
    UPDATE banco.conta SET saldo += @valor OUTPUT inserted.saldo INTO @saldo WHERE id_conta = @id_conta;
    IF @@ROWCOUNT <> 1 THROW 59002, N'Conta não encontrada ao lançar.', 1;

    INSERT INTO banco.lancamento (id_conta, id_categoria, id_transferencia, tipo, descricao, valor, saldo_apos, ocorrido_em)
    SELECT @id_conta, @id_categoria, @id_transferencia, @tipo, @descricao, @valor, saldo, @ocorrido_em FROM @saldo;
END;
GO

-- Abre a conta com um histórico de 45 dias, para as telas não nascerem vazias
CREATE OR ALTER PROCEDURE interno.usp_abrir_conta
    @id_usuario int,
    @id_conta   int OUTPUT
AS
BEGIN
    SET NOCOUNT, XACT_ABORT ON;
    IF @@TRANCOUNT = 0 THROW 59001, N'usp_abrir_conta precisa de uma transação aberta.', 1;

    DECLARE @agora datetime2(3) = SYSUTCDATETIME(), @n int = NEXT VALUE FOR interno.numero_conta;
    -- Dígito da conta: módulo 11 com pesos de 2 a 6
    DECLARE @soma int = (@n % 10) * 2 + (@n / 10 % 10) * 3 + (@n / 100 % 10) * 4 + (@n / 1000 % 10) * 5 + (@n / 10000 % 10) * 6;

    INSERT INTO banco.conta (id_usuario, numero, aberta_em)
    VALUES (@id_usuario, CONCAT(@n, '-', (@soma * 10) % 11 % 10), DATEADD(day, -45, @agora));
    SET @id_conta = SCOPE_IDENTITY();

    DECLARE @historico table
    (
        ordem int PRIMARY KEY, minutos_atras int, id_categoria tinyint, tipo varchar(15), descricao nvarchar(100), valor decimal(15, 2)
    );
    INSERT INTO @historico (ordem, minutos_atras, id_categoria, tipo, descricao, valor)
    VALUES
        ( 1, 45 * 1440, 1, 'saldo_inicial', N'Saldo inicial',          800.00),
        ( 2, 43 * 1440, 5, 'pagamento',     N'Assinatura de filmes',   -39.90),
        ( 3, 40 * 1440, 1, 'salario',       N'Estúdio Aroeira',       5200.00),
        ( 4, 40 * 1440, 2, 'pagamento',     N'Aluguel',              -1650.00),
        ( 5, 36 * 1440, 2, 'pagamento',     N'Conta de luz',          -158.20),
        ( 6, 33 * 1440, 3, 'compra',        N'Mercado Bom Dia',       -612.35),
        ( 7, 30 * 1440, 6, 'compra',        N'Viagem de férias',     -2400.00),
        ( 8, 25 * 1440, 4, 'compra',        N'Farmácia Central',      -132.45),
        ( 9, 13 * 1440, 5, 'pagamento',     N'Assinatura de filmes',   -39.90),
        (10, 10 * 1440, 1, 'salario',       N'Estúdio Aroeira',       5200.00),
        (11, 10 * 1440, 2, 'pagamento',     N'Aluguel',              -1650.00),
        (12,  7 * 1440, 4, 'compra',        N'Farmácia Central',       -57.90),
        (13,  5 * 1440, 2, 'pagamento',     N'Conta de luz',          -164.30),
        (14,  3 * 1440, 1, 'salario',       N'Trabalho extra',         350.00),
        (15,  1 * 1440, 3, 'compra',        N'Mercado Bom Dia',       -238.60),
        (16,        60, 6, 'compra',        N'Cinema',                -120.00);

    DECLARE @ordem int = 1, @cat tinyint, @tipo varchar(15), @desc nvarchar(100), @valor decimal(15, 2), @quando datetime2(3);
    WHILE @ordem <= 16
    BEGIN
        SELECT @cat = id_categoria, @tipo = tipo, @desc = descricao, @valor = valor, @quando = DATEADD(minute, -minutos_atras, @agora)
        FROM @historico WHERE ordem = @ordem;
        EXEC interno.usp_lancar @id_conta, @cat, @tipo, @desc, @valor, @quando;
        SET @ordem += 1;
    END;
END;
GO
