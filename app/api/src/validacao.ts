import { z } from 'zod';

export const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Informe um e-mail válido.'));
export const captcha = z.string().min(1, 'Confirme que você é uma pessoa.').max(2048);
// O limite de cima evita gastar processamento com uma senha gigante
export const senhaDigitada = z.string().min(1, 'Informe a senha.').max(128);
export const senhaNova = z
  .string()
  .min(12, 'Use 12 caracteres ou mais.')
  .max(128, 'Use no máximo 128 caracteres.')
  .refine((senha) => new Set(senha.toLowerCase()).size >= 5, 'Essa senha repete os mesmos caracteres. Escolha outra.');
export const nome = z.string().trim().min(2, 'Informe seu nome.').max(100);
export const guid = z.guid();
export const inteiro = z.coerce.number().int().positive().max(2147483647);
export const data = z.iso.date();

// A biblioteca de passkeys confere o conteúdo. Aqui só se garante o formato mínimo.
export const respostaWebAuthn = z.looseObject({
  id: z.string().min(1).max(1400).regex(/^[\w-]+$/),
  rawId: z.string(),
  type: z.literal('public-key'),
  response: z.looseObject({ clientDataJSON: z.string() }),
});
