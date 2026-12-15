import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import telas from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions, type RouteShorthandOptions } from 'fastify';
import { resolve } from 'node:path';
import { ZodError } from 'zod';
import type { Banco } from './banco.ts';
import type { ConferirCaptcha } from './captcha.ts';
import type { Config } from './config.ts';
import { ErroApp, traduzirErroDoBanco } from './erros.ts';
import { criarPasskeys, type Passkeys } from './passkeys.ts';
import { rotasDeAcesso } from './rotas_acesso.ts';
import { rotasDeBanking } from './rotas_banking.ts';
import { criarConferenciaDeSenha, type ConferirSenha } from './senhas.ts';
import { criarSessoes, type Sessoes } from './sessao.ts';

export type Contexto = {
  config: Config;
  banco: Banco;
  sessoes: Sessoes;
  passkeys: Passkeys;
  conferirSenha: ConferirSenha;
  conferirCaptcha: ConferirCaptcha;
  /** Limite mais apertado, para rotas que conferem segredo ou criam dados */
  limite: RouteShorthandOptions;
};

type Opcoes = { config: Config; banco: Banco; conferirCaptcha: ConferirCaptcha; limitePorMinuto?: number; log?: boolean };

export async function criarApp({ config, banco, conferirCaptcha, limitePorMinuto = 20, log = true }: Opcoes): Promise<FastifyInstance> {
  // O log não leva IP, cookie nem corpo do pedido
  const logger: FastifyServerOptions['logger'] = log
    ? { serializers: { req: (req) => ({ metodo: req.method, rota: req.url.split('?')[0] }) } }
    : false;
  // Na nuvem há um servidor na frente. Só o endereço que ele anota vale; o que o visitante escrever é ignorado.
  const app: FastifyInstance = Fastify({ bodyLimit: 32 * 1024, logger, trustProxy: config.producao ? (_endereco, salto) => salto < 1 : false });

  // O navegador só carrega código daqui e do captcha
  const captcha = 'https://challenges.cloudflare.com';
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", captcha],
        frameSrc: [captcha],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    strictTransportSecurity: config.https,
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: limitePorMinuto * 10,
    timeWindow: '1 minute',
    // O Azure anota o endereço com a porta, que muda a cada conexão
    keyGenerator: (pedido) => pedido.ip.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$|^\[(.+)\]:\d+$/, '$1$2'),
    errorResponseBuilder: () => new ErroApp(429, 'muitos_pedidos', 'Muitos pedidos em pouco tempo. Espere um minuto.'),
  });

  // Outro site não consegue agir em nome de quem está com a sessão aberta.
  // É a segunda barreira: o cookie já é SameSite=Strict.
  app.addHook('onRequest', async (pedido, resposta) => {
    if (pedido.url.startsWith('/api')) resposta.header('cache-control', 'no-store');
    if (!['GET', 'HEAD'].includes(pedido.method) && pedido.headers.origin !== config.origem) {
      throw new ErroApp(403, 'origem_recusada', 'Este pedido veio de outro site.');
    }
  });

  app.setErrorHandler((erro, pedido, resposta) => {
    if (erro instanceof ZodError) {
      const campos = erro.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message }));
      return resposta.code(400).send({ codigo: 'dados_invalidos', mensagem: 'Confira os dados informados.', campos });
    }
    const conhecido = erro instanceof ErroApp ? erro : traduzirErroDoBanco(erro);
    if (conhecido?.status === 503) pedido.log.error(conhecido.cause);
    if (conhecido) return resposta.code(conhecido.status).send({ codigo: conhecido.codigo, mensagem: conhecido.message });

    const status = (erro as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return resposta.code(status).send({ codigo: 'pedido_invalido', mensagem: 'Não entendemos o pedido.' });
    pedido.log.error(erro);
    return resposta.code(500).send({ codigo: 'erro_interno', mensagem: 'Algo deu errado aqui. Tente de novo em instantes.' });
  });
  if (config.telas) {
    await app.register(telas, {
      root: resolve(config.telas),
      cacheControl: false,
      // O nome dos arquivos em assets muda quando o conteúdo muda. A página em si é conferida a cada visita.
      setHeaders: (resposta, arquivo) => {
        resposta.header('cache-control', /[\\/]assets[\\/]/.test(arquivo) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }
  app.setNotFoundHandler((pedido, resposta) => {
    // /extrato e outros endereços são telas, resolvidas no navegador
    if (config.telas && pedido.method === 'GET' && !/^\/(api|assets)\b/.test(pedido.url)) return resposta.sendFile('index.html');
    return resposta.code(404).send({ codigo: 'nao_encontrado', mensagem: 'Não encontramos o que você pediu.' });
  });

  const contexto: Contexto = {
    config,
    banco,
    conferirCaptcha,
    sessoes: criarSessoes(config, banco),
    passkeys: criarPasskeys(config, banco),
    conferirSenha: criarConferenciaDeSenha(config, banco),
    limite: { config: { rateLimit: { max: limitePorMinuto, timeWindow: '1 minute' } } },
  };
  app.get('/api/saude', async () => ({ situacao: 'ok' }));
  // As telas chamam isto quando a pessoa começa a usar a entrada, para o banco já estar pronto no envio
  app.get('/api/acordar', contexto.limite, async () => {
    await banco.acordar();
    return { situacao: 'ok' };
  });
  rotasDeAcesso(app, contexto);
  rotasDeBanking(app, contexto);
  return app;
}
