import { z } from 'zod';

const SEGREDO_DE_TESTE = /^[123]x0+AA$/;

const esquema = z
  .object({
    NODE_ENV: z.string().default('development'),
    PORTA: z.coerce.number().int().default(3001),
    // Pasta com as telas prontas. No PC, quem entrega as telas é o Vite.
    TELAS: z.string().min(1).optional(),
    ORIGEM: z.url().transform((valor) => new URL(valor)),
    // No PC: ODBC com o login do Windows
    BANCO_CONEXAO: z.string().min(1).optional(),
    // Na nuvem: Azure SQL com a identidade do próprio site, sem senha para guardar
    BANCO_SERVIDOR: z.string().min(1).optional(),
    BANCO_NOME: z.string().min(1).optional(),
    BANCO_ENTRADA: z.enum(['azure-active-directory-msi-app-service', 'azure-active-directory-default']).default('azure-active-directory-msi-app-service'),
    BANCO_USUARIO: z.string().regex(/^\w+$/).optional(),
    CHAVE_HMAC: z.string().regex(/^[0-9a-f]{64}$/i, 'CHAVE_HMAC precisa ter 32 bytes em hexadecimal. Rode preparar.ps1.'),
    TURNSTILE_SEGREDO: z.string().min(1),
  })
  .superRefine((valor, contexto) => {
    if (!valor.BANCO_CONEXAO && !(valor.BANCO_SERVIDOR && valor.BANCO_NOME)) {
      contexto.addIssue({ code: 'custom', message: 'Informe BANCO_CONEXAO, ou BANCO_SERVIDOR e BANCO_NOME.' });
    }
    if (valor.NODE_ENV !== 'production') return;
    if (valor.ORIGEM.protocol !== 'https:') contexto.addIssue({ code: 'custom', message: 'Em produção, ORIGEM precisa usar https.' });
    if (SEGREDO_DE_TESTE.test(valor.TURNSTILE_SEGREDO)) {
      contexto.addIssue({ code: 'custom', message: 'A chave de teste do Turnstile aprova qualquer robô. Use uma chave real em produção.' });
    }
  });

export type Config = {
  porta: number;
  origem: string;
  dominio: string;
  https: boolean;
  producao: boolean;
  telas: string | undefined;
  banco: { odbc: string } | { servidor: string; nome: string; entrada: string };
  bancoUsuario: string | undefined;
  chaveHmac: Buffer;
  turnstileSegredo: string;
};

export function lerConfig(ambiente: NodeJS.ProcessEnv = process.env): Config {
  // O App Service informa a porta em PORT
  const resultado = esquema.safeParse({ ...ambiente, PORTA: ambiente.PORTA ?? ambiente.PORT });
  if (!resultado.success) throw new Error(`Configuração inválida:\n${z.prettifyError(resultado.error)}`);
  const v = resultado.data;
  return {
    porta: v.PORTA,
    origem: v.ORIGEM.origin,
    dominio: v.ORIGEM.hostname,
    https: v.ORIGEM.protocol === 'https:',
    producao: v.NODE_ENV === 'production',
    telas: v.TELAS,
    banco: v.BANCO_CONEXAO ? { odbc: v.BANCO_CONEXAO } : { servidor: v.BANCO_SERVIDOR!, nome: v.BANCO_NOME!, entrada: v.BANCO_ENTRADA },
    bancoUsuario: v.BANCO_USUARIO,
    chaveHmac: Buffer.from(v.CHAVE_HMAC, 'hex'),
    turnstileSegredo: v.TURNSTILE_SEGREDO,
  };
}
