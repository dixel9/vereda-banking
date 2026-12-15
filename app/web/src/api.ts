type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

export class ErroApi extends Error {
  codigo: string;
  campos: Record<string, string>;
  constructor(codigo: string, mensagem: string, campos: Record<string, string> = {}) {
    super(mensagem);
    this.codigo = codigo;
    this.campos = campos;
  }
}

export const SESSAO_TERMINOU = 'vereda:sessao-terminou';
export const SESSAO_USADA = 'vereda:sessao-usada';
/** Leva `true` quando o banco está acordando e `false` quando respondeu */
export const BANCO_ACORDANDO = 'vereda:banco-acordando';

const esperar = (ms: number) => new Promise((pronto) => setTimeout(pronto, ms));
const avisar = (acordando: boolean) => window.dispatchEvent(new CustomEvent(BANCO_ACORDANDO, { detail: acordando }));

/**
 * Chama a API. O cookie da sessão vai sozinho; o código da página nunca o vê.
 * No plano gratuito, o banco dorme quando ninguém usa. As consultas esperam ele acordar; os envios, não, para não repetir um captcha já gasto.
 */
export async function api<T = void>(metodo: Metodo, caminho: string, corpo?: object): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      const dados = await chamar<T>(metodo, caminho, corpo);
      avisar(false);
      return dados;
    } catch (erro) {
      const acordando = erro instanceof ErroApi && erro.codigo === 'banco_acordando';
      const insistir = acordando && metodo === 'GET' && tentativa < 20;
      avisar(insistir);
      if (!insistir) throw erro;
      await esperar(5000);
    }
  }
}

async function chamar<T>(metodo: Metodo, caminho: string, corpo?: object): Promise<T> {
  // Escrito por extenso, e não com a constante de modo.ts, para o build normal não levar a API simulada
  if (import.meta.env.MODE === 'demonstracao') {
    const { responder } = await import('./simulada.ts');
    try {
      const dados = responder(metodo, caminho, corpo) as T;
      window.dispatchEvent(new Event(SESSAO_USADA));
      return dados;
    } catch (erro) {
      if (erro instanceof ErroApi && erro.codigo === 'sem_sessao') window.dispatchEvent(new Event(SESSAO_TERMINOU));
      throw erro;
    }
  }
  let resposta: Response;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      headers: corpo && { 'content-type': 'application/json' },
      body: corpo && JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi('sem_conexao', 'Sem conexão com o banco. Confira sua internet e tente de novo.');
  }
  const texto = await resposta.text();
  let dados: any;
  try {
    dados = texto ? JSON.parse(texto) : undefined;
  } catch {
    dados = undefined;
  }
  if (resposta.ok) {
    window.dispatchEvent(new Event(SESSAO_USADA));
    return dados as T;
  }
  if (dados?.codigo === 'sem_sessao') window.dispatchEvent(new Event(SESSAO_TERMINOU));
  // Um campo pode ter mais de um erro. Mostra o primeiro, que é o mais básico.
  const campos: Record<string, string> = {};
  for (const c of (dados?.campos ?? []) as { campo: string; mensagem: string }[]) campos[c.campo] ??= c.mensagem;
  throw new ErroApi(dados?.codigo ?? 'sem_resposta', dados?.mensagem ?? 'O banco não respondeu. Tente de novo em instantes.', campos);
}

export type Sessao = { nome: string; email: string | null; tipo: 'cliente' | 'demonstracao'; metodo: string };
export type Conta = { agencia: string; numero: string; saldo: number; limiteTransferencia: number };
export type TipoDeLancamento = 'saldo_inicial' | 'salario' | 'compra' | 'pagamento' | 'pix_enviado' | 'pix_recebido';
export type Lancamento = {
  id: string; dia: string; ocorridoEm: string; descricao: string; tipo: TipoDeLancamento;
  categoria: string; valor: number; saldoDia: number; idTransferencia: string | null;
};
export type Extrato = {
  resumo: { saldoInicial: number; entradas: number; saidas: number; saldoFinal: number };
  lancamentos: Lancamento[];
  categorias: { categoria: string; total: number }[];
};
export type Contato = { nome: string; chave: string; conta: string; jaEnviou: boolean };
export type Transferencia = {
  id: string; situacao: 'pendente' | 'concluida'; valor: number; mensagem: string | null; expiraEm: string;
  destino: { nome: string; conta: string }; saldoDepois: number;
};
export type Comprovante = {
  id: string; valor: number; mensagem: string | null; confirmacao: 'passkey' | 'senha' | 'sessao'; codigo: string; concluidaEm: string;
  origem: { nome: string; conta: string }; destino: { nome: string; conta: string };
};
export type Seguranca = {
  senhaAlteradaEm: string | null; codigosRestantes: number; passkeys: number;
  atividade: { evento: string; detalhe: string | null; ocorridoEm: string }[];
};
export type Aparelho = { id: number; apelido: string; sincronizada: boolean; criadaEm: string; ultimoUsoEm: string | null };
export type SessaoAberta = { id: number; aparelho: string; atual: boolean; criadaEm: string; ultimoUsoEm: string };
