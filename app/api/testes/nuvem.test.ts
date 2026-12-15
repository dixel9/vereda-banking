import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarApp } from '../src/app.ts';
import { conectar } from '../src/banco.ts';
import { lerConfig } from '../src/config.ts';

// Fica em arquivo separado porque a biblioteca mssql só aceita um conector por processo.
// Sem um banco no Azure, só dá para testar a falha: o SQL Server do PC não aceita conexão por TCP.
const { BANCO_CONEXAO: _odbc, BANCO_USUARIO: _usuario, ...ambiente } = process.env;

test('banco dormindo vira aviso, sem derrubar a API nem vazar detalhe', async () => {
  const config = lerConfig({ ...ambiente, BANCO_SERVIDOR: 'localhost', BANCO_NOME: 'x' });
  assert.deepEqual(config.banco, { servidor: 'localhost', nome: 'x', entrada: 'azure-active-directory-msi-app-service' });
  const banco = await conectar(config);
  const site = await criarApp({ config, banco, conferirCaptcha: async () => true, log: false });
  for (let i = 0; i < 2; i++) {
    const r = await site.inject('/api/acordar');
    assert.equal(r.statusCode, 503);
    assert.deepEqual(r.json(), { codigo: 'banco_acordando', mensagem: 'O banco está acordando. Tente de novo em um minuto.' });
  }
  assert.equal((await site.inject('/api/saude')).statusCode, 200);
  await site.close();
  await banco.fechar();
});

test('a configuração exige um banco e aceita a porta do App Service', () => {
  assert.throws(() => lerConfig(ambiente), /BANCO_CONEXAO/);
  assert.equal(lerConfig({ ...ambiente, BANCO_SERVIDOR: 'a', BANCO_NOME: 'b', PORT: '8080' }).porta, 8080);
});
