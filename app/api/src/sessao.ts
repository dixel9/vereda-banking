import type { FastifyReply, FastifyRequest } from 'fastify';
import { nomeDoAparelho } from './aparelho.ts';
import type { Banco } from './banco.ts';
import type { Config } from './config.ts';
import { ErroApp, naoAutenticado } from './erros.ts';
import { criarToken, hashDoToken } from './segredos.ts';

export type Metodo = 'passkey' | 'senha' | 'codigo' | 'cadastro' | 'demonstracao';
export type Sessao = {
  idSessao: number;
  idUsuario: number;
  metodo: Metodo;
  idPublico: string;
  nome: string;
  email: string;
  tipo: 'cliente' | 'demonstracao';
  criadaEm: Date;
};

const QUINZE_MINUTOS = 15 * 60 * 1000;

export function criarSessoes(config: Config, banco: Banco) {
  // O prefixo __Host- faz o navegador exigir HTTPS e impede que um subdomínio troque o cookie
  const cookie = config.https ? '__Host-sessao' : 'sessao';
  const opcoes = { httpOnly: true, secure: config.https, sameSite: 'strict', path: '/' } as const;

  return {
    async abrir(pedido: FastifyRequest, resposta: FastifyReply, idUsuario: number, metodo: Metodo) {
      const token = criarToken();
      await banco.executar('acesso.usp_criar_sessao', {
        id_usuario: idUsuario,
        token_hash: hashDoToken(token),
        metodo,
        aparelho: nomeDoAparelho(pedido.headers['user-agent']),
      });
      resposta.setCookie(cookie, token, opcoes);
    },

    async exigir(pedido: FastifyRequest): Promise<Sessao> {
      const token = pedido.cookies[cookie];
      if (!token) throw naoAutenticado();
      const [linhas] = await banco.executar('acesso.usp_validar_sessao', { token_hash: hashDoToken(token) });
      const s = linhas?.[0];
      if (!s) throw naoAutenticado();
      return {
        idSessao: s.id_sessao, idUsuario: s.id_usuario, metodo: s.metodo, idPublico: s.id_publico,
        nome: s.nome, email: s.email, tipo: s.tipo, criadaEm: s.criada_em,
      };
    },

    /** Mudanças de segurança pedem entrada recente: um cookie roubado não basta para tomar a conta. */
    exigirRecente(sessao: Sessao) {
      if (Date.now() - sessao.criadaEm.getTime() > QUINZE_MINUTOS) {
        throw new ErroApp(403, 'entrada_antiga', 'Por segurança, entre de novo para fazer esta mudança.');
      }
    },

    async encerrar(resposta: FastifyReply, sessao: Sessao) {
      await banco.executar('acesso.usp_encerrar_sessao', { id_usuario: sessao.idUsuario, id_sessao: sessao.idSessao });
      resposta.clearCookie(cookie, opcoes);
    },
  };
}

export type Sessoes = ReturnType<typeof criarSessoes>;
