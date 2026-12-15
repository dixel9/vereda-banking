import type { Config } from './config.ts';

export type ConferirCaptcha = (token: string) => Promise<boolean>;

/** Confere o token com a Cloudflare. Na dúvida (rede fora, resposta estranha), recusa. */
export function criarConferenciaDeCaptcha(config: Config): ConferirCaptcha {
  return async (token) => {
    try {
      const resposta = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        // O IP do visitante não é enviado: ele é opcional
        body: new URLSearchParams({ secret: config.turnstileSegredo, response: token }),
        signal: AbortSignal.timeout(5000),
      });
      const dados = (await resposta.json()) as { success?: boolean; hostname?: string };
      return dados.success === true && (!config.producao || dados.hostname === config.dominio);
    } catch {
      return false;
    }
  };
}
