import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import sql from 'mssql/msnodesqlv8.js';
import { criarApp } from '../src/app.ts';
import { conectar, type Banco } from '../src/banco.ts';
import { lerConfig } from '../src/config.ts';
import { Autenticador } from './autenticador.ts';

const config = lerConfig();
assert.match('odbc' in config.banco ? config.banco.odbc : '', /Database=vereda_app_teste_api;/, 'Os testes só rodam no banco de teste.');

let banco: Banco;
let app: FastifyInstance;
let admin: sql.ConnectionPool;
const conferirCaptcha = async (token: string) => token === 'humano';

before(async () => {
  banco = await conectar(config);
  app = await criarApp({ config, banco, conferirCaptcha, limitePorMinuto: 1000, log: false });
  admin = await new sql.ConnectionPool({ connectionString: (config.banco as { odbc: string }).odbc } as unknown as sql.config).connect();
});
after(async () => {
  await app.close();
  await banco.fechar();
  await admin.close();
});

/** Um navegador: guarda o próprio cookie */
class Navegador {
  cookie = '';
  async pedir(metodo: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, corpo?: object, cabecalhos: Record<string, string> = {}) {
    const r = await app.inject({
      method: metodo, url, payload: corpo,
      headers: { origin: config.origem, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537 Edg/140', ...(this.cookie && { cookie: this.cookie }), ...cabecalhos },
    });
    const c = r.cookies.find((x) => x.name === 'sessao');
    if (c) this.cookie = c.value ? `sessao=${c.value}` : '';
    return { status: r.statusCode, corpo: r.body ? r.json() : undefined, cabecalhos: r.headers, cookies: r.cookies };
  }
}

const SENHA = 'uma frase bem comprida';
let n = 0;
async function novoCliente() {
  const nav = new Navegador();
  const email = `cliente${++n}@example.com`;
  const r = await nav.pedir('POST', '/api/cadastro', { nome: 'Ana Teste', email, senha: SENHA, aceite: true, captcha: 'humano' });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return { nav, email };
}
async function comPasskey() {
  const cliente = await novoCliente();
  const aparelho = new Autenticador();
  const { corpo } = await cliente.nav.pedir('POST', '/api/passkeys/opcoes');
  const r = await cliente.nav.pedir('POST', '/api/passkeys', { idDesafio: corpo.idDesafio, resposta: aparelho.criar(corpo.opcoes), apelido: 'Meu computador' });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return { ...cliente, aparelho };
}
const iniciar = (nav: Navegador, valor = 25000, chaveIdempotencia: string = randomUUID()) =>
  nav.pedir('POST', '/api/transferencias', { chave: 'livia@example.com', valor, mensagem: 'Passagem', chaveIdempotencia });
const saldo = async (nav: Navegador) => (await nav.pedir('GET', '/api/conta')).corpo.saldo;

test('cadastro abre a sessão com cookie protegido e saldo inicial', async () => {
  const nav = new Navegador();
  const r = await nav.pedir('POST', '/api/cadastro', { nome: 'Ana', email: 'Cadastro@Example.com', senha: SENHA, aceite: true, captcha: 'humano' });
  assert.equal(r.status, 201);
  const c = r.cookies[0] as unknown as Record<string, unknown>;
  assert.equal(c.httpOnly, true);
  assert.equal(c.sameSite, 'Strict');
  assert.equal(r.cabecalhos['cache-control'], 'no-store');
  assert.deepEqual((await nav.pedir('GET', '/api/sessao')).corpo, { nome: 'Ana', email: 'cadastro@example.com', tipo: 'cliente', metodo: 'cadastro' });
  assert.equal(await saldo(nav), 428640);
});

test('cadastro recusa robô, senha curta, falta de aceite e e-mail repetido', async () => {
  const nav = new Navegador();
  const base = { nome: 'Ana', email: 'recusas@example.com', senha: SENHA, aceite: true, captcha: 'humano' };
  assert.equal((await nav.pedir('POST', '/api/cadastro', { ...base, captcha: 'robo' })).corpo.codigo, 'captcha_recusado');
  assert.equal((await nav.pedir('POST', '/api/cadastro', { ...base, senha: 'curta' })).corpo.campos[0].campo, 'senha');
  assert.equal((await nav.pedir('POST', '/api/cadastro', { ...base, aceite: false })).corpo.campos[0].campo, 'aceite');
  assert.equal((await nav.pedir('POST', '/api/cadastro', base)).status, 201);
  assert.equal((await nav.pedir('POST', '/api/cadastro', base)).corpo.codigo, 'email_em_uso');
});

test('entrada por senha não revela se o e-mail existe e bloqueia na 5ª falha', async () => {
  const { email } = await novoCliente();
  for (const alvo of [email, 'ninguem@example.com']) {
    const nav = new Navegador();
    const tentar = (senha: string) => nav.pedir('POST', '/api/entrada/senha', { email: alvo, senha });
    for (let i = 0; i < 4; i++) assert.equal((await tentar('errada')).corpo.codigo, 'senha_incorreta');
    assert.equal((await tentar('errada')).corpo.codigo, 'senha_bloqueada');
    assert.equal((await tentar(SENHA)).corpo.codigo, 'senha_bloqueada');
    assert.equal(nav.cookie, '');
  }
});

test('entrar com a senha certa, sair e não reaproveitar o cookie', async () => {
  const { email } = await novoCliente();
  const nav = new Navegador();
  assert.equal((await nav.pedir('POST', '/api/entrada/senha', { email: email.toUpperCase(), senha: SENHA })).status, 204);
  const antigo = nav.cookie;
  assert.equal((await nav.pedir('DELETE', '/api/sessao')).status, 204);
  nav.cookie = antigo;
  assert.equal((await nav.pedir('GET', '/api/conta')).status, 401);
});

test('pedido vindo de outro site é recusado', async () => {
  const { nav } = await novoCliente();
  assert.equal((await nav.pedir('DELETE', '/api/sessao', undefined, { origin: 'https://golpe.example' })).corpo.codigo, 'origem_recusada');
  assert.equal((await nav.pedir('GET', '/api/sessao')).status, 200);
});

test('toda rota com dados exige sessão', async () => {
  const nav = new Navegador();
  for (const url of ['/api/sessao', '/api/sessoes', '/api/seguranca', '/api/passkeys', '/api/conta', '/api/contatos', '/api/extrato?inicio=2026-01-01&fim=2026-01-31', `/api/transferencias/${randomUUID()}`]) {
    assert.equal((await nav.pedir('GET', url)).status, 401, url);
  }
  for (const url of ['/api/codigos', '/api/passkeys', '/api/passkeys/opcoes', '/api/sessoes/encerrar-outras', '/api/chaves/buscar', '/api/transferencias', `/api/transferencias/${randomUUID()}/confirmar`]) {
    assert.equal((await nav.pedir('POST', url, {})).status, 401, url);
  }
});

test('passkey: cadastra e entra sem digitar e-mail', async () => {
  const { aparelho } = await comPasskey();
  const nav = new Navegador();
  const { corpo } = await nav.pedir('POST', '/api/entrada/passkey/opcoes');
  const resposta = aparelho.assinar(corpo.opcoes);
  assert.equal((await nav.pedir('POST', '/api/entrada/passkey', { idDesafio: corpo.idDesafio, resposta })).status, 204);
  assert.equal((await nav.pedir('GET', '/api/sessao')).corpo.metodo, 'passkey');
  // A mesma assinatura não entra de novo
  const outro = new Navegador();
  assert.equal((await outro.pedir('POST', '/api/entrada/passkey', { idDesafio: corpo.idDesafio, resposta })).corpo.codigo, 'biometria_invalida');
});

test('passkey: recusa site falso, falta de biometria, aparelho desconhecido e assinatura trocada', async () => {
  const { aparelho } = await comPasskey();
  const nav = new Navegador();
  const tentar = async (assinar: (opcoes: any) => any) => {
    const { corpo } = await nav.pedir('POST', '/api/entrada/passkey/opcoes');
    return (await nav.pedir('POST', '/api/entrada/passkey', { idDesafio: corpo.idDesafio, resposta: assinar(corpo.opcoes) })).corpo?.codigo;
  };
  aparelho.origem = 'https://vereda-golpe.example';
  assert.equal(await tentar((o) => aparelho.assinar(o)), 'biometria_invalida');
  aparelho.origem = config.origem;
  assert.equal(await tentar((o) => aparelho.assinar(o, { comBiometria: false })), 'biometria_invalida');
  assert.equal(await tentar((o) => new Autenticador().assinar(o)), 'biometria_invalida');
  assert.equal(await tentar((o) => {
    const r = aparelho.assinar(o);
    r.response.signature = new Autenticador().assinar(o).response.signature;
    return r;
  }), 'biometria_invalida');
  assert.equal(await tentar((o) => aparelho.assinar(o)), undefined);
});

test('transferência com passkey move o dinheiro uma vez e gera comprovante', async () => {
  const { nav, aparelho } = await comPasskey();
  const t = await iniciar(nav);
  assert.equal(t.corpo.saldoDepois, 403640);
  assert.equal(await saldo(nav), 428640);
  const { corpo } = await nav.pedir('POST', `/api/transferencias/${t.corpo.id}/passkey/opcoes`);
  const r = await nav.pedir('POST', `/api/transferencias/${t.corpo.id}/confirmar`, { metodo: 'passkey', idDesafio: corpo.idDesafio, resposta: aparelho.assinar(corpo.opcoes) });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.match(r.corpo.codigo, /^VRD-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(r.corpo.destino.nome, 'Lívia Prado');
  assert.equal(await saldo(nav), 403640);
  assert.equal((await nav.pedir('GET', `/api/transferencias/${t.corpo.id}`)).corpo.codigo, r.corpo.codigo);
});

test('a biometria de uma transferência não confirma outra, nem a conta de outra pessoa', async () => {
  const a = await comPasskey();
  const b = await comPasskey();
  const t1 = (await iniciar(a.nav, 100)).corpo.id;
  const t2 = (await iniciar(a.nav, 90000)).corpo.id;
  const op = (await a.nav.pedir('POST', `/api/transferencias/${t1}/passkey/opcoes`)).corpo;
  const trocada = await a.nav.pedir('POST', `/api/transferencias/${t2}/confirmar`, { metodo: 'passkey', idDesafio: op.idDesafio, resposta: a.aparelho.assinar(op.opcoes) });
  assert.equal(trocada.corpo.codigo, 'confirmacao_invalida');
  const op2 = (await a.nav.pedir('POST', `/api/transferencias/${t1}/passkey/opcoes`)).corpo;
  const alheia = await a.nav.pedir('POST', `/api/transferencias/${t1}/confirmar`, { metodo: 'passkey', idDesafio: op2.idDesafio, resposta: b.aparelho.assinar(op2.opcoes) });
  assert.equal(alheia.corpo.codigo, 'biometria_invalida');
  assert.equal((await b.nav.pedir('POST', `/api/transferencias/${t1}/confirmar`, { metodo: 'senha', senha: SENHA })).status, 404);
  assert.equal(await saldo(a.nav), 428640);
});

test('transferência com senha: errada não passa, certa passa, repetir não cobra de novo', async () => {
  const { nav } = await novoCliente();
  const { id } = (await iniciar(nav, 1)).corpo;
  const confirmar = (senha: string) => nav.pedir('POST', `/api/transferencias/${id}/confirmar`, { metodo: 'senha', senha });
  assert.equal((await confirmar('errada')).corpo.codigo, 'senha_incorreta');
  assert.equal((await nav.pedir('POST', `/api/transferencias/${id}/confirmar`, { metodo: 'sessao' })).corpo.codigo, 'confirmacao_invalida');
  assert.equal((await confirmar(SENHA)).status, 200);
  assert.equal((await confirmar(SENHA)).status, 200);
  assert.equal(await saldo(nav), 428639);
});

test('transferência recusa valor inválido, acima do limite, chave sem conta e a própria conta', async () => {
  const { nav, email } = await novoCliente();
  for (const valor of [0, -100, 10.5]) assert.equal((await iniciar(nav, valor)).status, 400);
  assert.equal((await iniciar(nav, 100001)).corpo.codigo, 'acima_do_limite');
  const para = (chave: string) => nav.pedir('POST', '/api/transferencias', { chave, valor: 100, chaveIdempotencia: randomUUID() });
  assert.equal((await para('ninguem@example.com')).corpo.codigo, 'chave_nao_encontrada');
  assert.equal((await para(email)).corpo.codigo, 'propria_conta');
});

test('conta de demonstração confirma sem senha e não cria passkey', async () => {
  const nav = new Navegador();
  assert.equal((await nav.pedir('POST', '/api/demonstracao', { captcha: 'robo' })).status, 400);
  assert.equal((await nav.pedir('POST', '/api/demonstracao', { captcha: 'humano' })).status, 201);
  const { id } = (await iniciar(nav, 1000)).corpo;
  assert.equal((await nav.pedir('POST', `/api/transferencias/${id}/confirmar`, { metodo: 'sessao' })).status, 200);
  assert.equal((await nav.pedir('POST', '/api/passkeys/opcoes')).status, 409);
});

test('código de recuperação entra uma vez e permite trocar a senha', async () => {
  const { nav, email } = await novoCliente();
  const { codigos } = (await nav.pedir('POST', '/api/codigos')).corpo;
  assert.equal(new Set(codigos).size, 8);
  const outro = new Navegador();
  const usar = (codigo: string) => outro.pedir('POST', '/api/recuperacao', { email, codigo, captcha: 'humano' });
  assert.equal((await usar('AAAA-AAAA')).corpo.codigo, 'codigo_incorreto');
  assert.equal((await usar(codigos[0].toLowerCase().replace('-', ' '))).status, 204);
  assert.equal((await outro.pedir('PUT', '/api/senha', { senhaNova: 'outra frase bem comprida' })).status, 204);
  assert.equal((await nav.pedir('GET', '/api/sessao')).status, 401, 'trocar a senha encerra as outras sessões');
  assert.equal((await usar(codigos[0])).corpo.codigo, 'codigo_incorreto');
  assert.equal((await outro.pedir('POST', '/api/entrada/senha', { email, senha: SENHA })).status, 400);
  assert.equal((await outro.pedir('POST', '/api/entrada/senha', { email, senha: 'outra frase bem comprida' })).status, 204);
  assert.equal((await outro.pedir('GET', '/api/seguranca')).corpo.codigosRestantes, 7);
});

test('adivinhar código de recuperação bloqueia na 5ª falha, sem bloquear a senha', async () => {
  const { nav, email } = await novoCliente();
  const { codigos } = (await nav.pedir('POST', '/api/codigos')).corpo;
  const usar = (codigo: string) => new Navegador().pedir('POST', '/api/recuperacao', { email, codigo, captcha: 'humano' });
  for (let i = 0; i < 4; i++) assert.equal((await usar('AAAA-AAAA')).status, 400);
  assert.equal((await usar('AAAA-AAAA')).corpo.codigo, 'codigo_bloqueado');
  assert.equal((await usar(codigos[0])).corpo.codigo, 'codigo_bloqueado');
  assert.equal((await new Navegador().pedir('POST', '/api/entrada/senha', { email, senha: SENHA })).status, 204);
});

test('trocar a senha exige a atual', async () => {
  const { nav } = await novoCliente();
  const trocar = (senhaAtual?: string) => nav.pedir('PUT', '/api/senha', { senhaAtual, senhaNova: 'outra frase bem comprida' });
  assert.equal((await trocar()).corpo.codigo, 'falta_senha_atual');
  assert.equal((await trocar('errada')).corpo.codigo, 'senha_incorreta');
  assert.equal((await trocar(SENHA)).status, 204);
});

test('sessão com mais de 15 minutos não muda a segurança da conta', async () => {
  const { nav, email } = await novoCliente();
  await admin.request().input('email', email).query(
    'UPDATE s SET criada_em = DATEADD(minute, -16, criada_em) FROM acesso.sessao s JOIN acesso.usuario u ON u.id_usuario = s.id_usuario WHERE u.email = @email');
  for (const url of ['/api/codigos', '/api/passkeys/opcoes']) assert.equal((await nav.pedir('POST', url)).corpo.codigo, 'entrada_antiga');
  assert.equal((await nav.pedir('GET', '/api/conta')).status, 200);
});

test('sessões: lista, marca a atual e não encerra a de outra pessoa', async () => {
  const a = await novoCliente();
  const b = await novoCliente();
  const [sessaoB] = (await b.nav.pedir('GET', '/api/sessoes')).corpo;
  assert.equal(sessaoB.aparelho, 'Edge no Windows');
  assert.equal(sessaoB.atual, true);
  assert.equal((await a.nav.pedir('DELETE', `/api/sessoes/${sessaoB.id}`)).status, 404);
  assert.equal((await b.nav.pedir('GET', '/api/sessao')).status, 200);
});

test('extrato fecha a conta e o filtro não muda os totais', async () => {
  const { nav } = await novoCliente();
  const dia = (atras: number) => new Date(Date.now() - atras * 86_400_000).toISOString().slice(0, 10);
  const tudo = (await nav.pedir('GET', `/api/extrato?inicio=${dia(60)}&fim=${dia(-1)}`)).corpo;
  const { saldoInicial, entradas, saidas, saldoFinal } = tudo.resumo;
  assert.equal(saldoInicial + entradas - saidas, saldoFinal);
  assert.equal(saldoFinal, 428640);
  assert.equal(tudo.lancamentos.length, 16);
  assert.equal(tudo.categorias.reduce((t: number, c: any) => t + c.total, 0), saidas);
  const compras = (await nav.pedir('GET', `/api/extrato?inicio=${dia(60)}&fim=${dia(-1)}&tipo=compra`)).corpo;
  assert.deepEqual(compras.resumo, tudo.resumo);
  assert.ok(compras.lancamentos.every((l: any) => l.tipo === 'compra'));
  assert.equal((await nav.pedir('GET', '/api/extrato?inicio=2026-02-30&fim=2026-03-01')).status, 400);
});

test('texto malicioso é tratado como texto', async () => {
  const { nav } = await novoCliente();
  const mensagem = "'); DROP TABLE banco.lancamento; --";
  const t = await nav.pedir('POST', '/api/transferencias', { chave: 'teo@example.com', valor: 100, mensagem, chaveIdempotencia: randomUUID() });
  assert.equal(t.corpo.mensagem, mensagem);
  assert.equal(await saldo(nav), 428640);
});

test('a API roda como usuário restrito, mesmo sem parâmetros e depois de erro', async () => {
  const restrito = await conectar(config);
  try {
    for (let i = 0; i < 3; i++) await restrito.executar('acesso.usp_criar_demonstracao');
    await assert.rejects(restrito.executar('interno.usp_lancar' as any), /EXECUTE|permiss/i);
    await assert.rejects(restrito.executar('interno.usp_lancar' as any, { id_conta: 1 }), /EXECUTE|permiss/i);
    assert.ok((await restrito.executar('banco.usp_obter_conta', { id_usuario: 1 }))[0]![0]);
  } finally {
    await restrito.fechar();
  }
});

test('muitos pedidos são barrados e erro interno não vaza detalhe', async () => {
  const apertado = await criarApp({ config, banco, conferirCaptcha, limitePorMinuto: 3, log: false });
  const entrar = () => apertado.inject({ method: 'POST', url: '/api/entrada/passkey/opcoes', headers: { origin: config.origem } });
  for (let i = 0; i < 3; i++) assert.equal((await entrar()).statusCode, 200);
  const r = await entrar();
  assert.equal(r.statusCode, 429);
  assert.equal(r.json().codigo, 'muitos_pedidos');
  await apertado.close();

  const quebrado: Banco = { executar: async () => { throw new Error('senha do banco: 123'); }, acordar: async () => {}, fechar: async () => {} };
  const ruim = await criarApp({ config, banco: quebrado, conferirCaptcha, log: false });
  const e = await ruim.inject({ method: 'POST', url: '/api/entrada/passkey/opcoes', headers: { origin: config.origem } });
  assert.equal(e.statusCode, 500);
  assert.ok(!e.body.includes('123'));
  await ruim.close();
});

test('produção recusa http e a chave de teste do captcha', () => {
  const ambiente = { ...process.env, NODE_ENV: 'production' };
  assert.throws(() => lerConfig(ambiente), /https[\s\S]*Turnstile/);
  assert.equal(lerConfig({ ...ambiente, ORIGEM: 'https://vereda.example', TURNSTILE_SEGREDO: '0xreal' }).https, true);
});

test('a API entrega as telas sem esconder erro da própria API', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'vereda-'));
  mkdirSync(join(pasta, 'assets'));
  writeFileSync(join(pasta, 'index.html'), '<title>Vereda</title>');
  writeFileSync(join(pasta, 'assets', 'a.js'), '1');
  const site = await criarApp({ config: { ...config, telas: pasta }, banco, conferirCaptcha, log: false });
  for (const url of ['/', '/extrato?mes=2026-11']) {
    const r = await site.inject(url);
    assert.equal(r.statusCode, 200);
    assert.match(r.body, /Vereda/);
    assert.equal(r.headers['cache-control'], 'no-cache');
    assert.match(String(r.headers['content-security-policy']), /frame-ancestors 'none'/);
  }
  assert.match(String((await site.inject('/assets/a.js')).headers['cache-control']), /immutable/);
  for (const url of ['/api/nada', '/assets/nada.js', '/..%2f..%2fpackage.json']) assert.ok(!(await site.inject(url)).body.includes('"dependencies"'));
  assert.equal((await site.inject('/api/nada')).statusCode, 404);
  assert.equal((await site.inject('/assets/nada.js')).statusCode, 404);
  await site.close();
  rmSync(pasta, { recursive: true });
});

test('em produção, o limite conta por visitante e não aceita endereço inventado', async () => {
  const site = await criarApp({ config: { ...config, producao: true }, banco, conferirCaptcha, limitePorMinuto: 2, log: false });
  const pedir = async (xff: string) => (await site.inject({ url: '/api/acordar', headers: { 'x-forwarded-for': xff } })).statusCode;
  assert.equal(await pedir('203.0.113.9:1000'), 200);
  assert.equal(await pedir('203.0.113.9:2000'), 200);
  assert.equal(await pedir('198.51.100.1, 203.0.113.9:3000'), 429);
  assert.equal(await pedir('203.0.113.10:1000'), 200);
  await site.close();
});
