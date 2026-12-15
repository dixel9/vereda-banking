import { randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, AuthenticatorTransport, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { Banco } from './banco.ts';
import type { Config } from './config.ts';
import { ErroApp } from './erros.ts';
import type { Sessao } from './sessao.ts';

const invalida = () => new ErroApp(400, 'biometria_invalida', 'Não deu para confirmar a biometria. Tente de novo.');
const transportes = (texto: string | null) => (texto ? (texto.split(',') as AuthenticatorTransport[]) : undefined);
const emHexadecimal = (guid: string) => guid.replaceAll('-', '').toLowerCase();
const copiar = (dados: Buffer) => new Uint8Array(dados);

export function criarPasskeys(config: Config, banco: Banco) {
  const esperado = { expectedOrigin: config.origem, expectedRPID: config.dominio, requireUserVerification: true };

  async function criarDesafio(finalidade: 'cadastro' | 'entrada' | 'transferencia', idUsuario: number | null, idTransferencia: string | null = null) {
    const valor = randomBytes(32);
    const [linhas] = await banco.executar('acesso.usp_criar_desafio', {
      valor, finalidade, id_usuario: idUsuario, id_publico_transferencia: idTransferencia,
    });
    return { idDesafio: linhas![0]!.id_desafio as string, valor: copiar(valor) };
  }

  async function consumirDesafio(idDesafio: string, finalidade: 'cadastro' | 'entrada' | 'transferencia', idUsuario: number | null): Promise<string> {
    const [linhas] = await banco.executar('acesso.usp_consumir_desafio', { id_desafio: idDesafio, finalidade, id_usuario: idUsuario });
    const valor = linhas?.[0]?.valor as Buffer | undefined;
    if (!valor) throw invalida();
    return valor.toString('base64url');
  }

  const listar = async (idUsuario: number) => (await banco.executar('acesso.usp_listar_passkeys', { id_usuario: idUsuario }))[0]!;

  /** Confere a assinatura e devolve o dono da passkey. */
  async function conferir(resposta: AuthenticationResponseJSON, desafio: string): Promise<number> {
    const [linhas] = await banco.executar('acesso.usp_obter_passkey', { credencial: Buffer.from(resposta.id, 'base64url') });
    const p = linhas?.[0];
    if (!p) throw invalida();

    const dono = resposta.response.userHandle;
    if (dono && Buffer.from(dono, 'base64url').toString('hex') !== emHexadecimal(p.id_publico)) throw invalida();

    const resultado = await verifyAuthenticationResponse({
      ...esperado,
      response: resposta,
      expectedChallenge: desafio,
      credential: { id: resposta.id, publicKey: copiar(p.chave_publica), counter: Number(p.contador), transports: transportes(p.transportes) },
    }).catch(() => undefined);
    if (!resultado?.verified) throw invalida();

    await banco.executar('acesso.usp_registrar_uso_passkey', { id_passkey: p.id_passkey, contador: resultado.authenticationInfo.newCounter });
    return p.id_usuario;
  }

  return {
    listar,

    async opcoesDeCadastro(sessao: Sessao) {
      const { idDesafio, valor } = await criarDesafio('cadastro', sessao.idUsuario);
      const opcoes = await generateRegistrationOptions({
        rpName: 'Vereda (projeto de estudos)',
        rpID: config.dominio,
        userID: copiar(Buffer.from(emHexadecimal(sessao.idPublico), 'hex')),
        userName: sessao.email,
        userDisplayName: sessao.nome,
        challenge: valor,
        attestationType: 'none',
        excludeCredentials: (await listar(sessao.idUsuario)).map((p) => ({
          id: (p.credencial as Buffer).toString('base64url'), transports: transportes(p.transportes),
        })),
        // residentKey permite entrar sem digitar o e-mail; userVerification exige digital, rosto ou PIN
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      return { idDesafio, opcoes };
    },

    async cadastrar(sessao: Sessao, idDesafio: string, resposta: RegistrationResponseJSON, apelido: string) {
      const desafio = await consumirDesafio(idDesafio, 'cadastro', sessao.idUsuario);
      const resultado = await verifyRegistrationResponse({ ...esperado, response: resposta, expectedChallenge: desafio }).catch(() => undefined);
      if (!resultado?.verified) throw invalida();
      const { credential, credentialBackedUp } = resultado.registrationInfo;
      await banco.executar('acesso.usp_adicionar_passkey', {
        id_usuario: sessao.idUsuario,
        credencial: Buffer.from(credential.id, 'base64url'),
        chave_publica: Buffer.from(credential.publicKey),
        contador: credential.counter,
        transportes: credential.transports?.join(',').slice(0, 100) || null,
        sincronizada: credentialBackedUp,
        apelido,
      });
    },

    async opcoesDeEntrada() {
      const { idDesafio, valor } = await criarDesafio('entrada', null);
      const opcoes = await generateAuthenticationOptions({ rpID: config.dominio, challenge: valor, userVerification: 'required' });
      return { idDesafio, opcoes };
    },

    async entrar(idDesafio: string, resposta: AuthenticationResponseJSON): Promise<number> {
      return conferir(resposta, await consumirDesafio(idDesafio, 'entrada', null));
    },

    async opcoesDeTransferencia(sessao: Sessao, idTransferencia: string) {
      const { idDesafio, valor } = await criarDesafio('transferencia', sessao.idUsuario, idTransferencia);
      const opcoes = await generateAuthenticationOptions({
        rpID: config.dominio,
        challenge: valor,
        userVerification: 'required',
        allowCredentials: (await listar(sessao.idUsuario)).map((p) => ({
          id: (p.credencial as Buffer).toString('base64url'), transports: transportes(p.transportes),
        })),
      });
      return { idDesafio, opcoes };
    },

    async conferirTransferencia(sessao: Sessao, idDesafio: string, resposta: AuthenticationResponseJSON) {
      const idUsuario = await conferir(resposta, await consumirDesafio(idDesafio, 'transferencia', sessao.idUsuario));
      if (idUsuario !== sessao.idUsuario) throw invalida();
    },
  };
}

export type Passkeys = ReturnType<typeof criarPasskeys>;
