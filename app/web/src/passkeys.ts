import { browserSupportsWebAuthn, startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser';
import { api, ErroApi, type Comprovante } from './api.ts';

type Opcoes<T> = { idDesafio: string; opcoes: T };
type Cadastro = Parameters<typeof startRegistration>[0]['optionsJSON'];
type Entrada = Parameters<typeof startAuthentication>[0]['optionsJSON'];

export const temPasskey = browserSupportsWebAuthn;

/** Troca os erros do navegador por textos que a pessoa entende */
async function comAparelho<T>(acao: () => Promise<T>): Promise<T> {
  try {
    return await acao();
  } catch (erro) {
    if (erro instanceof ErroApi) throw erro;
    const nome = erro instanceof Error ? erro.name : '';
    if (nome === 'InvalidStateError' || (erro instanceof WebAuthnError && erro.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')) {
      throw new ErroApi('ja_ativada', 'A biometria já está ativa neste aparelho.');
    }
    if (nome === 'NotAllowedError' || nome === 'AbortError') throw new ErroApi('biometria_cancelada', 'A biometria foi cancelada.');
    throw new ErroApi('biometria_falhou', 'Este navegador não conseguiu usar a biometria.');
  }
}

export async function ativarBiometria() {
  const { idDesafio, opcoes } = await api<Opcoes<Cadastro>>('POST', '/passkeys/opcoes');
  const resposta = await comAparelho(() => startRegistration({ optionsJSON: opcoes }));
  await api('POST', '/passkeys', { idDesafio, resposta });
}

export async function entrarComBiometria() {
  const { idDesafio, opcoes } = await api<Opcoes<Entrada>>('POST', '/entrada/passkey/opcoes');
  const resposta = await comAparelho(() => startAuthentication({ optionsJSON: opcoes }));
  await api('POST', '/entrada/passkey', { idDesafio, resposta });
}

export async function confirmarComBiometria(idTransferencia: string) {
  const { idDesafio, opcoes } = await api<Opcoes<Entrada>>('POST', `/transferencias/${idTransferencia}/passkey/opcoes`);
  const resposta = await comAparelho(() => startAuthentication({ optionsJSON: opcoes }));
  return api<Comprovante>('POST', `/transferencias/${idTransferencia}/confirmar`, { metodo: 'passkey', idDesafio, resposta });
}
