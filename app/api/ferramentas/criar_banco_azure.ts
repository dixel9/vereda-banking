/**
 * Roda os scripts SQL no Azure SQL, em ordem e numa conexão só. Quem chama é o criar_banco.ps1.
 * A entrada é pelo navegador: este programa nunca vê a senha.
 * Não usa o sqlcmd porque o driver ODBC não abre a janela para contas Microsoft pessoais.
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { InteractiveBrowserCredential } from '@azure/identity';
import mssql from 'mssql';

const { values, positionals: arquivos } = parseArgs({
  allowPositionals: true,
  options: {
    servidor: { type: 'string' },
    banco: { type: 'string' },
    usuario: { type: 'string' },
    diretorio: { type: 'string' },
    site: { type: 'string', default: '' },
  },
});
const { servidor, banco, usuario, diretorio, site } = values;
if (!servidor || !banco || !usuario || !diretorio || !arquivos.length) throw new Error('Use pelo criar_banco.ps1.');

console.log(`Entre no navegador com ${usuario}.`);
const credencial = new InteractiveBrowserCredential({ tenantId: diretorio, loginHint: usuario, redirectUri: 'http://localhost' });
const { token } = await credencial.getToken('https://database.windows.net/.default', { abortSignal: AbortSignal.timeout(300_000) });

const pool = new mssql.ConnectionPool({
  server: servidor,
  database: banco,
  authentication: { type: 'azure-active-directory-access-token', options: { token } },
  options: { encrypt: true },
  // O banco gratuito dorme sem uso e leva até um minuto para acordar
  connectionTimeout: 90_000,
  requestTimeout: 120_000,
  pool: { min: 1, max: 1 },
});

let atual = 'a conexão';
try {
  for (let tentativa = 1; !pool.connected; tentativa++) {
    try {
      await pool.connect();
    } catch (erro) {
      // 40613: o banco está acordando
      if (tentativa === 6 || !/40613|not currently available/.test(String(erro))) throw erro;
      console.log('O banco está acordando...');
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
  for (const arquivo of arquivos) {
    atual = basename(arquivo);
    console.log(atual);
    const sql = (await readFile(arquivo, 'utf8'))
      .replace(/^﻿/, '')
      .replaceAll('$(banco)', banco)
      .replaceAll('$(site)', site);
    for (const lote of sql.split(/^[ \t]*GO[ \t]*\r?$/im)) {
      if (!lote.trim()) continue;
      const { recordsets } = await pool.request().batch(lote);
      for (const linha of (recordsets as Record<string, unknown>[][]).flat()) console.log('  ' + Object.values(linha).join(' | '));
    }
  }
} catch (erro) {
  console.error(`Falha em ${atual}: ${erro instanceof Error ? erro.message : erro}`);
  process.exitCode = 1;
} finally {
  await pool.close();
}
