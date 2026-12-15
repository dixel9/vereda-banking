/*
  06 - Papel usado pela API.
  A API só executa as procedures de acesso e banco. Ela não lê nem grava tabela alguma diretamente,
  então não consegue mudar saldo, lançamento ou auditoria por fora das regras.
*/
USE [$(banco)];
GO

IF DATABASE_PRINCIPAL_ID(N'papel_api') IS NULL CREATE ROLE papel_api;
-- No PC, a API entra com o login do Windows, que pode ser administrador, e assume este usuário a cada chamada.
-- Ele não tem login: ninguém se conecta com ele.
IF DATABASE_PRINCIPAL_ID(N'usuario_api') IS NULL CREATE USER usuario_api WITHOUT LOGIN;
IF IS_ROLEMEMBER(N'papel_api', N'usuario_api') = 0 ALTER ROLE papel_api ADD MEMBER usuario_api;
GO

GRANT EXECUTE ON SCHEMA::acesso TO papel_api;
GRANT EXECUTE ON SCHEMA::banco  TO papel_api;
GO
