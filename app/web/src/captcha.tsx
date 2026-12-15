import { useEffect, useRef, useState } from 'react';

type Turnstile = {
  render: (alvo: HTMLElement, opcoes: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

// Sem configuração, usa a chave pública de teste da Cloudflare, que aprova sempre
const CHAVE = import.meta.env.VITE_TURNSTILE_CHAVE || '1x00000000000000000000AA';

let carga: Promise<Turnstile> | undefined;
function carregar(): Promise<Turnstile> {
  carga ??= new Promise<Turnstile>((resolver, recusar) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => (window.turnstile ? resolver(window.turnstile) : recusar());
    script.onerror = () => {
      script.remove();
      carga = undefined;
      recusar();
    };
    document.head.append(script);
  });
  return carga;
}

/** Verificação contra robôs. Cada token vale uma vez: troque a `key` para pedir outro. */
export function Captcha({ aoMudar }: { aoMudar: (token: string) => void }) {
  const alvo = useRef<HTMLDivElement>(null);
  const avisar = useRef(aoMudar);
  avisar.current = aoMudar;
  const [falhou, setFalhou] = useState(false);
  const [vez, setVez] = useState(0);

  useEffect(() => {
    let id: string | undefined;
    let ativo = true;
    setFalhou(false);
    carregar().then(
      (turnstile) => {
        if (!ativo || !alvo.current) return;
        id = turnstile.render(alvo.current, {
          sitekey: CHAVE,
          language: 'pt-br',
          size: 'flexible',
          callback: (token: string) => avisar.current(token),
          'expired-callback': () => avisar.current(''),
          'error-callback': () => {
            avisar.current('');
            setFalhou(true);
            return true;
          },
        });
      },
      () => ativo && setFalhou(true),
    );
    return () => {
      ativo = false;
      if (id) window.turnstile?.remove(id);
    };
  }, [vez]);

  return (
    <div className="captcha">
      <div ref={alvo} />
      {falhou && (
        <p className="erro" role="alert">
          A verificação contra robôs não carregou. Se continuar, desative bloqueadores nesta página.{' '}
          <button type="button" className="link" onClick={() => setVez((v) => v + 1)}>Verificar de novo</button>
        </p>
      )}
    </div>
  );
}
