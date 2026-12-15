import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { nomeDoAparelho } from './aparelho.ts';
import type { Contexto } from './app.ts';
import { ErroApp, naoEncontrado } from './erros.ts';
import { criarCodigos, criarHashDeSenha, hmac, normalizarCodigo, normalizarEmail } from './segredos.ts';
import * as v from './validacao.ts';

export function rotasDeAcesso(app: FastifyInstance, { config, banco, sessoes, passkeys, conferirSenha, conferirCaptcha, limite }: Contexto) {
  const exigirPessoa = async (token: string) => {
    if (!(await conferirCaptcha(token))) throw new ErroApp(400, 'captcha_recusado', 'Não deu para confirmar que você é uma pessoa.');
  };

  // ---------- entrar e criar conta (sem sessão)

  app.post('/api/cadastro', limite, async (pedido, resposta) => {
    const c = z
      .object({ nome: v.nome, email: v.email, senha: v.senhaNova, aceite: z.literal(true, 'Confirme que não vai usar dados reais.'), captcha: v.captcha })
      .refine((d) => d.senha.toLowerCase() !== d.email, { path: ['senha'], message: 'A senha não pode ser o e-mail.' })
      .parse(pedido.body);
    await exigirPessoa(c.captcha);
    const [linhas] = await banco.executar('acesso.usp_criar_usuario', { nome: c.nome, email: c.email, senha_hash: await criarHashDeSenha(c.senha) });
    await sessoes.abrir(pedido, resposta, linhas![0]!.id_usuario, 'cadastro');
    return resposta.code(201).send({ nome: c.nome });
  });

  app.post('/api/demonstracao', limite, async (pedido, resposta) => {
    const c = z.object({ captcha: v.captcha }).parse(pedido.body);
    await exigirPessoa(c.captcha);
    const [linhas] = await banco.executar('acesso.usp_criar_demonstracao');
    await sessoes.abrir(pedido, resposta, linhas![0]!.id_usuario, 'demonstracao');
    return resposta.code(201).send({ nome: linhas![0]!.nome });
  });

  app.post('/api/entrada/senha', limite, async (pedido, resposta) => {
    const c = z.object({ email: v.email, senha: v.senhaDigitada }).parse(pedido.body);
    await sessoes.abrir(pedido, resposta, await conferirSenha(c.email, c.senha), 'senha');
    return resposta.code(204).send();
  });

  app.post('/api/entrada/passkey/opcoes', limite, () => passkeys.opcoesDeEntrada());

  app.post('/api/entrada/passkey', limite, async (pedido, resposta) => {
    const c = z.object({ idDesafio: v.guid, resposta: v.respostaWebAuthn }).parse(pedido.body);
    const idUsuario = await passkeys.entrar(c.idDesafio, c.resposta as unknown as AuthenticationResponseJSON);
    await sessoes.abrir(pedido, resposta, idUsuario, 'passkey');
    return resposta.code(204).send();
  });

  app.post('/api/recuperacao', limite, async (pedido, resposta) => {
    const c = z.object({ email: v.email, codigo: z.string().max(40), captcha: v.captcha }).parse(pedido.body);
    await exigirPessoa(c.captcha);
    // O contador de códigos é separado do de senhas: errar um não bloqueia o outro
    const falhaHash = hmac(config.chaveHmac, 'falha-codigo', normalizarEmail(c.email));
    const bloqueado = () => new ErroApp(429, 'codigo_bloqueado', 'Muitas tentativas. Espere 15 minutos para usar um código.');
    const [situacao] = await banco.executar('acesso.usp_obter_para_entrada', { email: c.email, email_hash: falhaHash });
    if (situacao![0]!.bloqueado_ate) throw bloqueado();

    const codigoHash = hmac(config.chaveHmac, 'codigo', normalizarCodigo(c.codigo));
    const [usado] = await banco.executar('acesso.usp_usar_codigo', { email: c.email, codigo_hash: codigoHash });
    if (!usado?.[0]) {
      const [falha] = await banco.executar('acesso.usp_registrar_falha', { email_hash: falhaHash });
      if (falha?.[0]?.bloqueado_ate) throw bloqueado();
      throw new ErroApp(400, 'codigo_incorreto', 'E-mail ou código incorretos.');
    }
    await banco.executar('acesso.usp_limpar_falhas', { email_hash: falhaHash });
    await sessoes.abrir(pedido, resposta, usado[0].id_usuario, 'codigo');
    return resposta.code(204).send();
  });

  // ---------- sessão

  app.get('/api/sessao', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    return { nome: s.nome, email: s.tipo === 'cliente' ? s.email : null, tipo: s.tipo, metodo: s.metodo };
  });

  app.delete('/api/sessao', async (pedido, resposta) => {
    await sessoes.encerrar(resposta, await sessoes.exigir(pedido));
    return resposta.code(204).send();
  });

  app.get('/api/sessoes', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const [linhas] = await banco.executar('acesso.usp_listar_sessoes', { id_usuario: s.idUsuario });
    return linhas!.map((l) => ({
      id: l.id_sessao, aparelho: l.aparelho, atual: l.id_sessao === s.idSessao, criadaEm: l.criada_em, ultimoUsoEm: l.ultimo_uso_em,
    }));
  });

  app.delete('/api/sessoes/:id', async (pedido, resposta) => {
    const s = await sessoes.exigir(pedido);
    const { id } = z.object({ id: v.inteiro }).parse(pedido.params);
    const [linhas] = await banco.executar('acesso.usp_encerrar_sessao', { id_usuario: s.idUsuario, id_sessao: id });
    if (!linhas![0]!.encerradas) throw naoEncontrado();
    return resposta.code(204).send();
  });

  app.post('/api/sessoes/encerrar-outras', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const [linhas] = await banco.executar('acesso.usp_encerrar_outras_sessoes', { id_usuario: s.idUsuario, id_sessao_atual: s.idSessao });
    return { encerradas: linhas![0]!.encerradas };
  });

  // ---------- segurança da conta

  app.get('/api/seguranca', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    const [geral, eventos] = await banco.executar('acesso.usp_obter_seguranca', { id_usuario: s.idUsuario });
    return {
      senhaAlteradaEm: geral![0]!.senha_alterada_em,
      codigosRestantes: geral![0]!.codigos_restantes,
      passkeys: geral![0]!.passkeys,
      atividade: eventos!.map((e) => ({ evento: e.evento, detalhe: e.detalhe, ocorridoEm: e.ocorrido_em })),
    };
  });

  app.put('/api/senha', limite, async (pedido, resposta) => {
    const s = await sessoes.exigir(pedido);
    if (s.tipo !== 'cliente') throw new ErroApp(409, 'sem_senha', 'A conta de demonstração não tem senha.');
    const c = z.object({ senhaAtual: v.senhaDigitada.optional(), senhaNova: v.senhaNova }).parse(pedido.body);
    // Quem entrou com um código de recuperação não lembra a senha atual
    if (s.metodo === 'codigo') sessoes.exigirRecente(s);
    else if (!c.senhaAtual) throw new ErroApp(400, 'falta_senha_atual', 'Informe a senha atual.');
    else await conferirSenha(s.email, c.senhaAtual);

    await banco.executar('acesso.usp_trocar_senha', {
      id_usuario: s.idUsuario, id_sessao_atual: s.idSessao, senha_hash: await criarHashDeSenha(c.senhaNova),
    });
    return resposta.code(204).send();
  });

  app.post('/api/codigos', limite, async (pedido, resposta) => {
    const s = await sessoes.exigir(pedido);
    if (s.tipo !== 'cliente') throw new ErroApp(409, 'demonstracao', 'A conta de demonstração não tem códigos de recuperação.');
    sessoes.exigirRecente(s);
    const codigos = criarCodigos();
    const hashes = codigos.map((codigo) => hmac(config.chaveHmac, 'codigo', normalizarCodigo(codigo)).toString('hex'));
    await banco.executar('acesso.usp_trocar_codigos', { id_usuario: s.idUsuario, hashes: JSON.stringify(hashes) });
    // Única vez em que os códigos aparecem: o banco guarda só os hashes
    return resposta.code(201).send({ codigos });
  });

  app.get('/api/passkeys', async (pedido) => {
    const s = await sessoes.exigir(pedido);
    return (await passkeys.listar(s.idUsuario)).map((p) => ({
      id: p.id_passkey, apelido: p.apelido, sincronizada: p.sincronizada, criadaEm: p.criada_em, ultimoUsoEm: p.ultimo_uso_em,
    }));
  });

  app.post('/api/passkeys/opcoes', limite, async (pedido) => {
    const s = await sessoes.exigir(pedido);
    if (s.tipo !== 'cliente') throw new ErroApp(409, 'demonstracao', 'Crie uma conta para ativar a biometria.');
    sessoes.exigirRecente(s);
    return passkeys.opcoesDeCadastro(s);
  });

  app.post('/api/passkeys', limite, async (pedido, resposta) => {
    const s = await sessoes.exigir(pedido);
    sessoes.exigirRecente(s);
    const c = z.object({ idDesafio: v.guid, resposta: v.respostaWebAuthn, apelido: z.string().trim().min(1).max(60).optional() }).parse(pedido.body);
    await passkeys.cadastrar(s, c.idDesafio, c.resposta as unknown as RegistrationResponseJSON, c.apelido ?? nomeDoAparelho(pedido.headers['user-agent']));
    return resposta.code(201).send();
  });

  app.delete('/api/passkeys/:id', async (pedido, resposta) => {
    const s = await sessoes.exigir(pedido);
    sessoes.exigirRecente(s);
    const { id } = z.object({ id: v.inteiro }).parse(pedido.params);
    const [linhas] = await banco.executar('acesso.usp_remover_passkey', { id_usuario: s.idUsuario, id_passkey: id });
    if (!linhas![0]!.removidas) throw naoEncontrado();
    return resposta.code(204).send();
  });
}
