import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

// Aparelho simulado: gera uma chave ES256 e assina como o Windows Hello ou o celular fariam

const sha256 = (dados: Buffer | string) => createHash('sha256').update(dados).digest();

/** CBOR mínimo: só os tipos usados no cadastro de uma passkey */
function cbor(valor: number | string | Buffer | Map<number | string, any>): Buffer {
  const cabeca = (tipo: number, n: number) =>
    n < 24 ? Buffer.from([(tipo << 5) | n]) : n < 256 ? Buffer.from([(tipo << 5) | 24, n]) : Buffer.from([(tipo << 5) | 25, n >> 8, n & 255]);
  if (typeof valor === 'number') return valor >= 0 ? cabeca(0, valor) : cabeca(1, -1 - valor);
  if (typeof valor === 'string') return Buffer.concat([cabeca(3, Buffer.byteLength(valor)), Buffer.from(valor)]);
  if (Buffer.isBuffer(valor)) return Buffer.concat([cabeca(2, valor.length), valor]);
  return Buffer.concat([cabeca(5, valor.size), ...[...valor].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

export class Autenticador {
  private chaves = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  readonly id = randomBytes(32);
  private contador = 0;
  private dono = '';
  origem: string;
  dominio: string;
  constructor(origem = 'http://localhost:5173', dominio = 'localhost') {
    this.origem = origem;
    this.dominio = dominio;
  }

  private cliente(tipo: string, challenge: string) {
    return Buffer.from(JSON.stringify({ type: tipo, challenge, origin: this.origem, crossOrigin: false }));
  }

  /** flags: 0x01 presença, 0x04 biometria ou PIN conferidos, 0x40 inclui a chave */
  private dados(flags: number, extra = Buffer.alloc(0)) {
    const contador = Buffer.alloc(4);
    contador.writeUInt32BE(++this.contador);
    return Buffer.concat([sha256(this.dominio), Buffer.from([flags]), contador, extra]);
  }

  private montar(response: Record<string, unknown>) {
    const id = this.id.toString('base64url');
    return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response };
  }

  criar(opcoes: { challenge: string; user: { id: string } }) {
    this.dono = opcoes.user.id;
    const jwk = this.chaves.publicKey.export({ format: 'jwk' });
    const chave = cbor(new Map<number, any>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
    const tamanho = Buffer.from([0, this.id.length]);
    const authData = this.dados(0x45, Buffer.concat([Buffer.alloc(16), tamanho, this.id, chave]));
    const atestado = cbor(new Map<string, any>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
    return this.montar({
      clientDataJSON: this.cliente('webauthn.create', opcoes.challenge).toString('base64url'),
      attestationObject: atestado.toString('base64url'),
      transports: ['internal'],
    });
  }

  assinar(opcoes: { challenge: string }, { comBiometria = true } = {}) {
    const cliente = this.cliente('webauthn.get', opcoes.challenge);
    const authData = this.dados(comBiometria ? 0x05 : 0x01);
    return this.montar({
      clientDataJSON: cliente.toString('base64url'),
      authenticatorData: authData.toString('base64url'),
      signature: sign('sha256', Buffer.concat([authData, sha256(cliente)]), this.chaves.privateKey).toString('base64url'),
      userHandle: this.dono,
    });
  }
}
