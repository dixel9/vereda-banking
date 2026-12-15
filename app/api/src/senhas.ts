import type { Banco } from './banco.ts';
import type { Config } from './config.ts';
import { ErroApp } from './erros.ts';
import { conferirSenha, hmac, normalizarEmail } from './segredos.ts';

/** Confere a senha respeitando o bloqueio. Vale para entrar, trocar a senha e confirmar transferência. */
export function criarConferenciaDeSenha(config: Config, banco: Banco) {
  return async (email: string, senha: string): Promise<number> => {
    const emailHash = hmac(config.chaveHmac, 'falha-senha', normalizarEmail(email));
    const [linhas] = await banco.executar('acesso.usp_obter_para_entrada', { email, email_hash: emailHash });
    const u = linhas![0]!;
    const bloqueada = () => new ErroApp(429, 'senha_bloqueada', 'Entrada por senha bloqueada por 15 minutos. A biometria continua funcionando.');
    if (u.bloqueado_ate) throw bloqueada();

    if (await conferirSenha(senha, u.senha_hash)) {
      await banco.executar('acesso.usp_limpar_falhas', { email_hash: emailHash });
      return u.id_usuario;
    }
    const [falha] = await banco.executar('acesso.usp_registrar_falha', { email_hash: emailHash, id_usuario: u.id_usuario });
    if (falha?.[0]?.bloqueado_ate) throw bloqueada();
    // A mesma resposta para senha errada e e-mail que não existe
    throw new ErroApp(400, 'senha_incorreta', 'E-mail ou senha incorretos.');
  };
}

export type ConferirSenha = ReturnType<typeof criarConferenciaDeSenha>;
