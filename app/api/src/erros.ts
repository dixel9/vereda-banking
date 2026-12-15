/** Erro esperado, com texto que pode aparecer para o usuário. */
export class ErroApp extends Error {
  status: number;
  codigo: string;
  constructor(status: number, codigo: string, mensagem: string, opcoes?: ErrorOptions) {
    super(mensagem, opcoes);
    this.status = status;
    this.codigo = codigo;
  }
}

export const naoAutenticado = () => new ErroApp(401, 'sem_sessao', 'Sua sessão terminou. Entre de novo.');
export const naoEncontrado = () => new ErroApp(404, 'nao_encontrado', 'Não encontramos o que você pediu.');

// Números dos THROW das procedures. A mensagem vem do próprio banco.
const ERROS_DO_BANCO: Record<number, [status: number, codigo: string]> = {
  51001: [409, 'email_em_uso'],
  51002: [409, 'limite_de_aparelhos'],
  51003: [409, 'unico_meio_de_entrada'],
  51005: [409, 'sem_senha'],
  52001: [404, 'transferencia_nao_encontrada'],
  52002: [404, 'chave_nao_encontrada'],
  52003: [422, 'propria_conta'],
  52004: [422, 'acima_do_limite'],
  52005: [422, 'saldo_insuficiente'],
  52006: [410, 'transferencia_vencida'],
  52007: [403, 'confirmacao_invalida'],
  52008: [409, 'pedido_repetido'],
  52009: [422, 'valor_invalido'],
};

export function traduzirErroDoBanco(erro: unknown): ErroApp | undefined {
  if (!(erro instanceof Error) || !('number' in erro)) return undefined;
  const [status, codigo] = ERROS_DO_BANCO[Number(erro.number)] ?? [];
  return status && codigo ? new ErroApp(status, codigo, erro.message) : undefined;
}
