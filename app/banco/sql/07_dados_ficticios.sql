/*
  07 - Contatos fictícios que recebem transferências. Eles não podem entrar no site.
  Pode ser executado mais de uma vez.
*/
USE [$(banco)];
GO

SET NOCOUNT, XACT_ABORT ON;
DECLARE @contatos table (ordem int PRIMARY KEY, nome nvarchar(100), email nvarchar(254));
INSERT INTO @contatos
VALUES (1, N'Lívia Prado', N'livia@example.com'), (2, N'Rafael Nunes', N'rafael@example.com'), (3, N'Téo Martins', N'teo@example.com');

DECLARE @i int = 1, @nome nvarchar(100), @email nvarchar(254), @cpf char(11), @id_usuario int, @id_conta int;
WHILE @i <= 3
BEGIN
    SELECT @nome = nome, @email = email FROM @contatos WHERE ordem = @i;
    IF NOT EXISTS (SELECT 1 FROM acesso.usuario WHERE email = @email)
    BEGIN
        BEGIN TRANSACTION;
        EXEC interno.usp_gerar_cpf_ficticio @cpf OUTPUT;
        INSERT INTO acesso.usuario (tipo, nome, email, cpf_ficticio) VALUES ('contato', @nome, @email, @cpf);
        SET @id_usuario = SCOPE_IDENTITY();
        EXEC interno.usp_abrir_conta @id_usuario, @id_conta OUTPUT;
        COMMIT;
    END;
    SET @i += 1;
END;
GO
