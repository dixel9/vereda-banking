import { argon2, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);

// Parâmetros mínimos recomendados pela OWASP para o Argon2id: 19 MiB, 2 passagens, 1 via
const PADRAO = { memory: 19456, passes: 2, parallelism: 1 };
const TAMANHO = 32;

const base64 = (dados: Buffer) => dados.toString('base64').replace(/=+$/, '');

async function derivar(senha: string, sal: Buffer, p: typeof PADRAO, tamanho: number): Promise<Buffer> {
  // NFKC: o mesmo acento digitado em aparelhos diferentes gera a mesma senha
  return argon2Async('argon2id', { message: senha.normalize('NFKC'), nonce: sal, ...p, tagLength: tamanho });
}

export async function criarHashDeSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await derivar(senha, sal, PADRAO, TAMANHO);
  return `$argon2id$v=19$m=${PADRAO.memory},t=${PADRAO.passes},p=${PADRAO.parallelism}$${base64(sal)}$${base64(hash)}`;
}

// Usado quando o e-mail não existe, para a resposta levar o mesmo tempo
const hashFalso = criarHashDeSenha(randomBytes(32).toString('hex'));

export async function conferirSenha(senha: string, guardado: string | null): Promise<boolean> {
  const partes = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(guardado ?? (await hashFalso));
  if (!partes) return false;
  const [, m, t, p, sal, hash] = partes;
  const esperado = Buffer.from(hash!, 'base64');
  const obtido = await derivar(senha, Buffer.from(sal!, 'base64'), { memory: Number(m), passes: Number(t), parallelism: Number(p) }, esperado.length);
  return timingSafeEqual(esperado, obtido) && guardado !== null;
}

export const criarToken = () => randomBytes(32).toString('base64url');
export const hashDoToken = (token: string) => createHash('sha256').update(token).digest();

/** O uso separa os domínios: o mesmo texto gera hashes diferentes para senha, código etc. */
export const hmac = (chave: Buffer, uso: 'falha-senha' | 'falha-codigo' | 'codigo', texto: string) =>
  createHmac('sha256', chave).update(`${uso}:${texto}`).digest();

// Sem 0, 1, I e O, que se confundem. São 32 símbolos: cada código tem 40 bits.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function criarCodigos(quantidade = 8): string[] {
  const codigos = new Set<string>();
  while (codigos.size < quantidade) {
    const letras = Array.from({ length: 8 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
    codigos.add(`${letras.slice(0, 4)}-${letras.slice(4)}`);
  }
  return [...codigos];
}

export const normalizarCodigo = (codigo: string) => codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const normalizarEmail = (email: string) => email.trim().toLowerCase();
