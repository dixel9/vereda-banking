import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Contexto } from './app.ts';
import { ErroApp, naoEncontrado } from './erros.ts';
import * as v from './validacao.ts';

// A API troca valores em centavos, sempre inteiros, para não haver erro de arredondamento
const centavos = (reais: number) => Math.round(reais * 100);
const emReais = (valor: number) => `${Math.floor(valor / 100)}.${String(valor % 100).padStart(2, '0')}`;
const soData = (dia: Date) => dia.toISOString().slice(0, 10);

const TIPOS = ['saldo_inicial', 'salario', 'compra', 'pagamento', 'pix_enviado', 'pix_recebido'] as const;

export function rotasDeBanking(app: FastifyInstance, { banco, sessoes, passkeys, conferirSenha, limite }: Contexto) {
  app.get('/api/conta', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const c = (await banco.executar('banco.usp_obter_conta', { id_usuario: s.idUsuario }))[0]![0]!;
    return { agencia: c.agencia, numero: c.numero, saldo: centavos(c.saldo), limiteTransferencia: centavos(c.limite_transferencia) };
  });

  app.get('/api/extrato', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const c = z
      .object({ inicio: v.data, fim: v.data, tipo: z.enum(TIPOS).optional() })
      .refine((d) => d.inicio <= d.fim, 'O início precisa vir antes do fim.')
      .refine((d) => Date.parse(d.fim) - Date.parse(d.inicio) <= 366 * 86_400_000, 'Escolha um período de até um ano.')
      .parse(pedido.query);
    const [resumo, lancamentos, categorias] = await banco.executar('banco.usp_obter_extrato', {
      id_usuario: s.idUsuario, inicio: c.inicio, fim: c.fim, tipo: c.tipo ?? null,
    });
    const r = resumo![0]!;
    return {
      resumo: { saldoInicial: centavos(r.saldo_inicial), entradas: centavos(r.entradas), saidas: centavos(r.saidas), saldoFinal: centavos(r.saldo_final) },
      lancamentos: lancamentos!.map((l) => ({
        id: String(l.id_lancamento), dia: soData(l.dia), ocorridoEm: l.ocorrido_em, descricao: l.descricao, tipo: l.tipo,
        categoria: l.categoria, valor: centavos(l.valor), saldoDia: centavos(l.saldo_dia), idTransferencia: l.id_transferencia,
      })),
      categorias: categorias!.map((l) => ({ categoria: l.categoria, total: centavos(l.total) })),
    };
  });

  app.get('/api/contatos', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const [linhas] = await banco.executar('banco.usp_listar_contatos', { id_usuario: s.idUsuario });
    return linhas!.map((l) => ({ nome: l.nome, chave: l.chave, conta: l.conta, jaEnviou: l.ja_enviou }));
  });

  // POST para o e-mail não ficar em endereço nem em log. O limite dificulta varrer e-mails.
  app.post('/api/chaves/buscar', limite, async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const c = z.object({ chave: v.email }).parse(pedido.body);
    const [linhas] = await banco.executar('banco.usp_buscar_chave', { id_usuario: s.idUsuario, chave: c.chave });
    const l = linhas![0];
    if (!l) throw new ErroApp(404, 'chave_nao_encontrada', 'Nenhuma conta com esta chave.');
    return { nome: l.nome, conta: l.conta };
  });

  app.post('/api/transferencias', limite, async (pedido, resposta) => {
    const s = await sessoes.exigir(pedido);
    const c = z
      .object({
        chave: v.email,
        valor: z.number().int('Informe o valor em centavos.').positive('Informe um valor maior que zero.').max(1_000_000_000),
        mensagem: z.string().trim().max(140).optional(),
        chaveIdempotencia: v.guid,
      })
      .parse(pedido.body);
    const [linhas] = await banco.executar('banco.usp_iniciar_transferencia', {
      id_usuario: s.idUsuario, chave: c.chave, valor: emReais(c.valor), mensagem: c.mensagem ?? null, chave_idempotencia: c.chaveIdempotencia,
    });
    const t = linhas![0]!;
    return resposta.code(201).send({
      id: t.id_publico, situacao: t.situacao, valor: centavos(t.valor), mensagem: t.mensagem, expiraEm: t.expira_em,
      destino: { nome: t.destino_nome, conta: t.destino_conta }, saldoDepois: centavos(t.saldo_depois),
    });
  });

  const idDaRota = (parametros: unknown) => z.object({ id: v.guid }).parse(parametros).id;

  const comprovante = (t: Record<string, any>) => ({
    id: t.id_publico, valor: centavos(t.valor), mensagem: t.mensagem, confirmacao: t.metodo_confirmacao, codigo: t.codigo, concluidaEm: t.concluida_em,
    origem: { nome: t.origem_nome, conta: t.origem_conta }, destino: { nome: t.destino_nome, conta: t.destino_conta },
  });

  app.post('/api/transferencias/:id/passkey/opcoes', limite, async (pedido) => {
    const s = await sessoes.exigir(pedido);
    return passkeys.opcoesDeTransferencia(s, idDaRota(pedido.params));
  });

  app.post('/api/transferencias/:id/confirmar', limite, async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const id = idDaRota(pedido.params);
    const c = z
      .discriminatedUnion('metodo', [
        z.object({ metodo: z.literal('passkey'), idDesafio: v.guid, resposta: v.respostaWebAuthn }),
        z.object({ metodo: z.literal('senha'), senha: v.senhaDigitada }),
        z.object({ metodo: z.literal('sessao') }),
      ])
      .parse(pedido.body);

    if (c.metodo === 'passkey') await passkeys.conferirTransferencia(s, c.idDesafio, c.resposta as unknown as AuthenticationResponseJSON);
    if (c.metodo === 'senha') await conferirSenha(s.email, c.senha);

    // O banco recusa 'sessao' para quem não é conta de demonstração
    const [linhas] = await banco.executar('banco.usp_confirmar_transferencia', {
      id_usuario: s.idUsuario, id_publico: id, metodo: c.metodo, id_desafio: c.metodo === 'passkey' ? c.idDesafio : null,
    });
    return comprovante(linhas![0]!);
  });

  app.get('/api/transferencias/:id', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const [linhas] = await banco.executar('banco.usp_obter_comprovante', { id_usuario: s.idUsuario, id_publico: idDaRota(pedido.params) });
    if (!linhas![0]) throw naoEncontrado();
    return comprovante(linhas![0]);
  });
}
