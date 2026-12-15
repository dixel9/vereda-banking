/*
  01 - Cria o banco do internet banking no SQL Server do PC.
  Pode ser executado mais de uma vez: só cria o que ainda não existe.
  No Azure SQL este script não roda, porque lá o banco é criado no portal.

  O nome do banco vem da variável $(banco) do sqlcmd. Use criar_banco.ps1.
*/
USE master;
GO

IF DB_ID(N'$(banco)') IS NULL
    CREATE DATABASE [$(banco)];
GO

-- Leitura não bloqueia escrita. É também o padrão do Azure SQL.
IF EXISTS (SELECT 1 FROM sys.databases WHERE name = N'$(banco)' AND is_read_committed_snapshot_on = 0)
    ALTER DATABASE [$(banco)] SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
ALTER DATABASE [$(banco)] SET RECOVERY SIMPLE;
GO
