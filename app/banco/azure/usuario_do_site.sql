/*
  Só no Azure: libera a entrada do site no banco, com a identidade gerenciada dele.
  Não existe senha. O site recebe apenas o papel da API, que só executa procedures.

  O nome do site vem da variável $(site). Use criar_banco.ps1 -Site.
*/
IF DATABASE_PRINCIPAL_ID(N'$(site)') IS NULL CREATE USER [$(site)] FROM EXTERNAL PROVIDER;
IF IS_ROLEMEMBER(N'papel_api', N'$(site)') = 0 ALTER ROLE papel_api ADD MEMBER [$(site)];
GO
