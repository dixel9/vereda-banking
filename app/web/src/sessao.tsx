import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ErroApi, SESSAO_TERMINOU, SESSAO_USADA, type Sessao } from './api.ts';

type Valor = {
  /** undefined enquanto a primeira consulta não termina; null sem sessão */
  sessao: Sessao | null | undefined;
  /** A sessão caiu por tempo, e não porque a pessoa saiu */
  terminou: boolean;
  /** A pessoa clicou em Sair: a próxima entrada começa pelo início */
  saiu: boolean;
  /** Motivo de não dar para saber se há sessão */
  falha: string;
  atualizar: () => Promise<void>;
  sair: () => Promise<void>;
  /** Códigos recém-gerados. Ficam só na memória: não vão para o armazenamento do navegador. */
  codigos: string[] | null;
  guardarCodigos: (codigos: string[] | null) => void;
};

const Contexto = createContext<Valor>(null!);
export const useSessao = () => useContext(Contexto);

const DEZ_MINUTOS = 10 * 60 * 1000;

export function ProvedorDeSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>();
  const [terminou, setTerminou] = useState(false);
  const [saiu, setSaiu] = useState(false);
  const [falha, setFalha] = useState('');
  const [codigos, guardarCodigos] = useState<string[] | null>(null);

  const atualizar = useCallback(async () => {
    setFalha('');
    try {
      setSessao(await api<Sessao>('GET', '/sessao'));
      setTerminou(false);
      setSaiu(false);
    } catch (erro) {
      if (erro instanceof ErroApi && erro.codigo === 'sem_sessao') setSessao(null);
      else setFalha((erro as Error).message);
    }
  }, []);

  const sair = useCallback(async () => {
    // Se a sessão já caiu no servidor, sair daqui tem o mesmo efeito
    await api('DELETE', '/sessao').catch((erro) => {
      if (erro.codigo !== 'sem_sessao') throw erro;
    });
    guardarCodigos(null);
    setTerminou(false);
    setSaiu(true);
    setSessao(null);
  }, []);

  useEffect(() => void atualizar(), [atualizar]);

  // Esconde os dados quando o servidor encerra a sessão, ou após 10 minutos sem uso
  const ativa = Boolean(sessao);
  useEffect(() => {
    if (!ativa) return;
    const encerrar = () => {
      guardarCodigos(null);
      setTerminou(true);
      setSessao(null);
    };
    let usadaEm = Date.now();
    const usar = () => (usadaEm = Date.now());
    // Compara horários em vez de contar o tempo: o relógio da página para quando o aparelho dorme
    const conferir = () => Date.now() - usadaEm >= DEZ_MINUTOS && encerrar();
    const relogio = setInterval(conferir, 5000);
    window.addEventListener(SESSAO_TERMINOU, encerrar);
    window.addEventListener(SESSAO_USADA, usar);
    document.addEventListener('visibilitychange', conferir);
    return () => {
      clearInterval(relogio);
      window.removeEventListener(SESSAO_TERMINOU, encerrar);
      window.removeEventListener(SESSAO_USADA, usar);
      document.removeEventListener('visibilitychange', conferir);
    };
  }, [ativa]);

  return <Contexto value={{ sessao, terminou, saiu, falha, atualizar, sair, codigos, guardarCodigos }}>{children}</Contexto>;
}

/** Busca dados da API e guarda a situação da busca */
export function useDados<T>(caminho: string | null) {
  const [estado, setEstado] = useState<{ caminho: string | null; dados?: T; erro?: string }>({ caminho: null });
  const [vez, setVez] = useState(0);

  useEffect(() => {
    if (!caminho) return;
    let valida = true;
    api<T>('GET', caminho).then(
      (dados) => valida && setEstado({ caminho, dados }),
      (erro: Error) => valida && setEstado({ caminho, erro: erro.message }),
    );
    return () => {
      valida = false;
    };
  }, [caminho, vez]);

  const atual = estado.caminho === caminho;
  return { dados: atual ? estado.dados : undefined, erro: atual ? estado.erro : undefined, recarregar: () => setVez((v) => v + 1) };
}
