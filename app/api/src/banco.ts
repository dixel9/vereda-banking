import type sql from 'mssql';
import type { Config } from './config.ts';
import { ErroApp } from './erros.ts';

export type Parametros = Record<string, string | number | boolean | Buffer | null>;
type Linha = Record<string, any>;

export type Banco = {
  /** Executa uma procedure e devolve todos os resultados, um por SELECT. */
  executar: (procedure: `${'acesso' | 'banco'}.usp_${string}`, parametros?: Parametros) => Promise<Linha[][]>;
  /** Abre a conexão, se preciso. No plano gratuito, o banco dorme quando ninguém usa. */
  acordar: () => Promise<void>;
  fechar: () => Promise<void>;
};

/** O conector do PC depende do Windows. Na nuvem ele nem é instalado. */
async function carregar(banco: Config['banco']): Promise<{ mssql: typeof sql; opcoes: sql.config }> {
  if ('odbc' in banco) {
    const { default: mssql } = await import('mssql/msnodesqlv8.js');
    return { mssql: mssql as unknown as typeof sql, opcoes: { connectionString: banco.odbc, pool: { max: 10 } } as unknown as sql.config };
  }
  const { default: mssql } = await import('mssql');
  const opcoes = {
    server: banco.servidor,
    database: banco.nome,
    authentication: { type: banco.entrada, options: {} },
    options: { encrypt: true },
    connectionTimeout: 30_000,
    // Sem conexões paradas, o banco consegue dormir e poupar a cota gratuita
    pool: { min: 0, max: 10, idleTimeoutMillis: 30_000 },
  };
  return { mssql, opcoes: opcoes as unknown as sql.config };
}

export async function conectar(config: Config): Promise<Banco> {
  const { mssql, opcoes } = await carregar(config.banco);
  const pool = new mssql.ConnectionPool(opcoes);
  // Uma conexão que cai fora de um pedido não pode derrubar a API
  pool.on('error', () => {});

  let abrindo: Promise<unknown> | undefined;
  async function abrir() {
    if (pool.connected) return;
    abrindo ??= pool.connect().finally(() => (abrindo = undefined));
    try {
      await abrindo;
    } catch (erro) {
      // Nada foi executado ainda, então quem pediu pode tentar de novo sem risco
      throw traduzirQueda(erro);
    }
  }

  // Passa a valer o usuário restrito, mesmo que a conexão tenha sido aberta por um administrador
  const assumir = config.bancoUsuario
    ? `IF USER_NAME() <> '${config.bancoUsuario}' EXECUTE AS USER = '${config.bancoUsuario}'; `
    : '';

  return {
    async acordar() {
      await abrir();
      await pool.request().query('SELECT 1 AS acordado;').catch((erro) => {
        throw traduzirQueda(erro);
      });
    },
    async executar(procedure, parametros = {}) {
      await abrir();
      const pedido = pool.request();
      const nomes = Object.keys(parametros);
      for (const nome of nomes) {
        const valor = parametros[nome]!;
        if (typeof valor === 'number' && !Number.isInteger(valor)) throw new Error(`O parâmetro ${nome} precisa ser inteiro ou texto.`);
        if (Buffer.isBuffer(valor)) pedido.input(nome, mssql.VarBinary(mssql.MAX), valor);
        else if (typeof valor === 'number') pedido.input(nome, mssql.BigInt, valor);
        else pedido.input(nome, valor);
      }
      // Os nomes vêm do código, nunca do usuário. Os valores vão sempre como parâmetro.
      const argumentos = nomes.map((nome) => `@${nome} = @${nome}`).join(', ');
      const resultado = await pedido.query(`${assumir}EXEC ${procedure} ${argumentos};`).catch((erro) => {
        throw traduzirQueda(erro);
      });
      return resultado.recordsets as Linha[][];
    },
    fechar: () => pool.close(),
  };
}

/** Falha ao conectar acontece antes de qualquer comando. Queda no meio de um pedido não entra aqui, porque ele pode ter sido executado. */
function traduzirQueda(erro: any): unknown {
  // 42119: a cota gratuita do mês acabou e o banco só volta no mês seguinte
  if (erro?.number === 42119 || /\b42119\b|free (amount|allowance)/i.test(String(erro?.message))) {
    return new ErroApp(503, 'cota_acabou', 'O banco gratuito atingiu o limite do mês. Ele volta no mês que vem.', { cause: erro });
  }
  if (erro?.name === 'ConnectionError' || erro?.number === 40613) {
    return new ErroApp(503, 'banco_acordando', 'O banco está acordando. Tente de novo em um minuto.', { cause: erro });
  }
  return erro;
}
