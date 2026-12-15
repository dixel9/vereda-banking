/**
 * API simulada, usada só no build de demonstração. Tudo fica na memória da página e some ao recarregar.
 * Segue as regras das procedures em app/banco/sql, mas não tem a segurança delas: não há servidor, senha nem outra pessoa.
 */
import type { Comprovante, Conta, Contato, Extrato, Lancamento, Seguranca, SessaoAberta, TipoDeLancamento, Transferencia } from './api.ts';
import { ErroApi } from './api.ts';
import { diaDoInstante, reais } from './formato.ts';

type Pedido = Transferencia & { chave: string; chaveIdempotencia: string; comprovante?: Comprovante };
type Linha = Omit<Lancamento, 'dia' | 'saldoDia'> & { saldoApos: number };

const NOME = 'Marina Duarte';
const NUMERO = '30960-5';
const LIMITE = 100_000;
const CONTATOS = [
  { nome: 'Lívia Prado', chave: 'livia@example.com', conta: '30951-6' },
  { nome: 'Rafael Nunes', chave: 'rafael@example.com', conta: '30952-4' },
  { nome: 'Téo Martins', chave: 'teo@example.com', conta: '30953-2' },
];

const DIA = 1440;
// O mesmo histórico de interno.usp_abrir_conta: minutos atrás, categoria, tipo, descrição e centavos
const HISTORICO: [number, string, TipoDeLancamento, string, number][] = [
  [45 * DIA, 'Entradas', 'saldo_inicial', 'Saldo inicial', 80_000],
  [43 * DIA, 'Assinaturas', 'pagamento', 'Assinatura de filmes', -3_990],
  [40 * DIA, 'Entradas', 'salario', 'Estúdio Aroeira', 520_000],
  [40 * DIA, 'Moradia', 'pagamento', 'Aluguel', -165_000],
  [36 * DIA, 'Moradia', 'pagamento', 'Conta de luz', -15_820],
  [33 * DIA, 'Mercado', 'compra', 'Mercado Bom Dia', -61_235],
  [30 * DIA, 'Lazer', 'compra', 'Viagem de férias', -240_000],
  [25 * DIA, 'Saúde', 'compra', 'Farmácia Central', -13_245],
  [13 * DIA, 'Assinaturas', 'pagamento', 'Assinatura de filmes', -3_990],
  [10 * DIA, 'Entradas', 'salario', 'Estúdio Aroeira', 520_000],
  [10 * DIA, 'Moradia', 'pagamento', 'Aluguel', -165_000],
  [7 * DIA, 'Saúde', 'compra', 'Farmácia Central', -5_790],
  [5 * DIA, 'Moradia', 'pagamento', 'Conta de luz', -16_430],
  [3 * DIA, 'Entradas', 'salario', 'Trabalho extra', 35_000],
  [1 * DIA, 'Mercado', 'compra', 'Mercado Bom Dia', -23_860],
  [60, 'Lazer', 'compra', 'Cinema', -12_000],
];

let entrouEm = '';
let saldo = 0;
let linhas: Linha[] = [];
let pedidos: Pedido[] = [];
let atividade: Seguranca['atividade'] = [];

const agora = () => new Date().toISOString();
const conta = (): Conta => ({ agencia: '0001', numero: NUMERO, saldo, limiteTransferencia: LIMITE });

function lancar(ocorridoEm: string, categoria: string, tipo: TipoDeLancamento, descricao: string, valor: number, idTransferencia: string | null = null) {
  saldo += valor;
  linhas.push({ id: String(linhas.length + 1), ocorridoEm, categoria, tipo, descricao, valor, idTransferencia, saldoApos: saldo });
}

function abrir() {
  entrouEm = agora();
  saldo = 0;
  linhas = [];
  pedidos = [];
  for (const [minutos, categoria, tipo, descricao, valor] of HISTORICO) {
    lancar(new Date(Date.now() - minutos * 60_000).toISOString(), categoria, tipo, descricao, valor);
  }
  atividade = [
    { evento: 'entrada', detalhe: 'demonstracao', ocorridoEm: entrouEm },
    { evento: 'demonstracao_criada', detalhe: null, ocorridoEm: entrouEm },
  ];
}

function extrato(filtros: URLSearchParams): Extrato {
  const [inicio, fim, tipo] = [filtros.get('inicio')!, filtros.get('fim')!, filtros.get('tipo')];
  const comDia = linhas.map((l) => ({ ...l, dia: diaDoInstante(l.ocorridoEm) }));
  const periodo = comDia.filter((l) => l.dia >= inicio && l.dia <= fim);
  const somar = (lista: { valor: number }[]) => lista.reduce((total, l) => total + l.valor, 0);
  const saidas = periodo.filter((l) => l.valor < 0);
  // Como no banco, o saldo do dia não muda com o filtro de tipo
  const saldoDia = new Map(periodo.map((l) => [l.dia, l.saldoApos]));
  return {
    resumo: {
      saldoInicial: comDia.findLast((l) => l.dia < inicio)?.saldoApos ?? 0,
      entradas: somar(periodo.filter((l) => l.valor > 0)),
      saidas: -somar(saidas),
      saldoFinal: comDia.findLast((l) => l.dia <= fim)?.saldoApos ?? 0,
    },
    lancamentos: periodo
      .filter((l) => !tipo || l.tipo === tipo)
      .map(({ saldoApos: _, ...l }) => ({ ...l, saldoDia: saldoDia.get(l.dia)! }))
      .reverse(),
    categorias: [...Map.groupBy(saidas, (l) => l.categoria)]
      .map(([categoria, lista]) => ({ categoria, total: -somar(lista) }))
      .sort((a, b) => b.total - a.total),
  };
}

function contatos(): Contato[] {
  const enviados = pedidos.filter((p) => p.comprovante).map((p) => p.chave);
  return CONTATOS
    .map((c) => ({ ...c, jaEnviou: enviados.includes(c.chave) }))
    .sort((a, b) => enviados.lastIndexOf(b.chave) - enviados.lastIndexOf(a.chave));
}

function acharContato(chave: string) {
  const contato = CONTATOS.find((c) => c.chave === chave.trim().toLowerCase());
  if (!contato) throw new ErroApi('chave_nao_encontrada', 'Nenhuma conta com esta chave. Nesta demonstração, use um dos contatos da página.');
  return contato;
}

function conferirValor(valor: number) {
  if (!(valor > 0)) throw new ErroApi('valor_invalido', 'Informe um valor maior que zero.');
  if (valor > LIMITE) throw new ErroApi('acima_do_limite', 'Valor acima do limite por transferência.');
  if (valor > saldo) throw new ErroApi('saldo_insuficiente', 'Saldo insuficiente.');
}

function iniciar(c: { chave: string; valor: number; mensagem?: string; chaveIdempotencia: string }): Transferencia {
  const { nome, conta: numero, chave } = acharContato(c.chave);
  let pedido = pedidos.find((p) => p.chaveIdempotencia === c.chaveIdempotencia);
  if (!pedido) {
    conferirValor(c.valor);
    pedido = {
      id: crypto.randomUUID(), situacao: 'pendente', valor: c.valor, mensagem: c.mensagem?.trim() || null,
      expiraEm: new Date(Date.now() + 5 * 60_000).toISOString(), destino: { nome, conta: numero }, saldoDepois: saldo - c.valor,
      chave, chaveIdempotencia: c.chaveIdempotencia,
    };
    pedidos.push(pedido);
  }
  return pedido;
}

function confirmar(id: string): Comprovante {
  const pedido = pedidos.find((p) => p.id === id);
  if (!pedido) throw new ErroApi('transferencia_nao_encontrada', 'Transferência não encontrada.');
  // Repetir a confirmação devolve o mesmo comprovante e não cobra de novo
  if (pedido.comprovante) return pedido.comprovante;
  if (pedido.expiraEm <= agora()) throw new ErroApi('transferencia_vencida', 'O prazo para confirmar terminou.');
  conferirValor(pedido.valor);
  const concluidaEm = agora();
  const codigo = crypto.randomUUID().slice(0, 8).toUpperCase();
  lancar(concluidaEm, 'Pix enviado', 'pix_enviado', pedido.destino.nome, -pedido.valor, id);
  atividade.unshift({ evento: 'transferencia_confirmada', detalhe: `${reais(pedido.valor)}, sessao`, ocorridoEm: concluidaEm });
  pedido.situacao = 'concluida';
  pedido.comprovante = {
    id, valor: pedido.valor, mensagem: pedido.mensagem, confirmacao: 'sessao', codigo: `VRD-${codigo.slice(0, 4)}-${codigo.slice(4)}`, concluidaEm,
    origem: { nome: NOME, conta: NUMERO }, destino: pedido.destino,
  };
  return pedido.comprovante;
}

function comprovante(id: string): Comprovante {
  const achado = pedidos.find((p) => p.id === id)?.comprovante;
  if (!achado) throw new ErroApi('nao_encontrado', 'Não encontramos o que você pediu.');
  return achado;
}

export function responder(metodo: string, endereco: string, corpo?: any): unknown {
  const { pathname, searchParams } = new URL(endereco, 'http://simulada');
  const pedido = `${metodo} ${pathname}`;
  if (pedido === 'POST /demonstracao') return abrir();
  if (!entrouEm) throw new ErroApi('sem_sessao', 'Sua sessão terminou. Entre de novo.');

  const [, id, confirmando] = pathname.match(/^\/transferencias\/([^/]+)(\/confirmar)?$/) ?? [];
  if (id) return metodo === 'POST' && confirmando ? confirmar(id) : comprovante(id);

  switch (pedido) {
    case 'DELETE /sessao': entrouEm = ''; return undefined;
    case 'GET /sessao': return { nome: NOME, email: null, tipo: 'demonstracao', metodo: 'demonstracao' };
    case 'GET /conta': return conta();
    case 'GET /extrato': return extrato(searchParams);
    case 'GET /contatos': return contatos();
    case 'POST /chaves/buscar': { const { nome, conta: numero } = acharContato(corpo.chave); return { nome, conta: numero }; }
    case 'POST /transferencias': return iniciar(corpo);
    case 'GET /seguranca': return { senhaAlteradaEm: null, codigosRestantes: 0, passkeys: 0, atividade: [...atividade] } satisfies Seguranca;
    case 'GET /passkeys': return [];
    case 'GET /sessoes': return [{ id: 1, aparelho: 'Este navegador', atual: true, criadaEm: entrouEm, ultimoUsoEm: agora() }] satisfies SessaoAberta[];
    default: throw new ErroApi('fora_da_demonstracao', 'Isto não faz parte da demonstração.');
  }
}
