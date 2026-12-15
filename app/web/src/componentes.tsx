import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { api } from './api.ts';
import { useSessao } from './sessao.tsx';

export function Folhas({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 42 32" aria-hidden="true">
      <path fill="#eaddb8" d="M0 0A20 20 0 0 1 20 20V32A20 20 0 0 1 0 12Z" />
      <path fill="#e0703f" d="M42 0V12A20 20 0 0 1 22 32V20A20 20 0 0 1 42 0Z" />
    </svg>
  );
}

export const Marca = ({ para = '/' }: { para?: string }) => (
  <Link to={para} className="marca">
    <Folhas />
    Vereda
  </Link>
);

/** Título da aba e foco no começo da página, para quem usa leitor de tela perceber a mudança */
export function useTitulo(titulo: string) {
  useEffect(() => {
    document.title = `${titulo} | Vereda`;
  }, [titulo]);
}

type PropsBotao = ComponentProps<'button'> & { estilo?: 'acao' | 'areia' | 'chip' | 'linha' | 'mata'; ocupado?: boolean };

export function Botao({ estilo = 'acao', ocupado = false, type = 'button', className = '', children, onClick, ...resto }: PropsBotao) {
  // aria-disabled mantém o foco no botão enquanto a ação acontece
  return (
    <button
      {...resto}
      type={type}
      className={`botao ${estilo} ${className}`}
      aria-disabled={ocupado || undefined}
      onClick={(evento) => (ocupado ? evento.preventDefault() : onClick?.(evento))}
    >
      {ocupado ? 'Aguarde…' : children}
    </button>
  );
}

type PropsCampo = ComponentProps<'input'> & { rotulo: string; erro?: string; dica?: ReactNode };

export function Campo({ rotulo, erro, dica, type = 'text', ...resto }: PropsCampo) {
  const id = useId();
  const [visivel, setVisivel] = useState(false);
  const senha = type === 'password';
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <div className="entrada">
        <input
          {...resto}
          id={id}
          type={senha && visivel ? 'text' : type}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro || dica ? `${id}-ajuda` : undefined}
        />
        {senha && (
          <button type="button" className="link" aria-label={visivel ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setVisivel(!visivel)}>
            {visivel ? 'Ocultar' : 'Mostrar'}
          </button>
        )}
      </div>
      {(erro || dica) && (
        <p id={`${id}-ajuda`} className={erro ? 'erro' : 'dica'} role={erro ? 'alert' : undefined}>{erro || dica}</p>
      )}
    </div>
  );
}

export const Erro = ({ children }: { children?: ReactNode }) => (children ? <p className="erro caixa" role="alert">{children}</p> : null);

export function Falha({ mensagem, tentar }: { mensagem: string; tentar: () => void }) {
  return (
    <div className="falha" role="alert">
      <p>{mensagem}</p>
      <Botao estilo="linha" onClick={tentar}>Tentar de novo</Botao>
    </div>
  );
}

/** Janela sobre a página. O elemento dialog cuida do foco e da tecla Esc. */
export function Janela({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const janela = ref.current!;
    if (!janela.open) janela.showModal();
    return () => janela.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); fechar(); }}>
      <h2 id={id}>{titulo}</h2>
      {children}
    </dialog>
  );
}

/** Entrada, cadastro e recuperação: marca de um lado, formulário do outro */
export function PaginaDeAcesso({ titulo, texto, children }: { titulo: string; texto: string; children: ReactNode }) {
  // Acorda o banco no primeiro toque ou tecla. Fazer isso ao abrir a página gastaria a cota com robôs de busca.
  useEffect(() => {
    const parar = new AbortController();
    const acordar = () => {
      parar.abort();
      api('GET', '/acordar').catch(() => {});
    };
    for (const gesto of ['pointerdown', 'keydown']) window.addEventListener(gesto, acordar, { signal: parar.signal });
    return () => parar.abort();
  }, []);
  return (
    <div className="acesso">
      <div className="lado">
        <Marca para="/entrar" />
        <p className="chamada">{titulo}</p>
        <p className="apoio">{texto}</p>
        <Folhas className="folhas" />
      </div>
      <main>{children}</main>
    </div>
  );
}

const MENU = [['/', 'Início'], ['/extrato', 'Extrato'], ['/transferir', 'Transferir'], ['/seguranca', 'Segurança']] as const;

/** Faixa do topo, com o menu. O conteúdo do topo muda em cada página. */
export function Topo({ children }: { children?: ReactNode }) {
  const { sessao, sair } = useSessao();
  const [erro, setErro] = useState('');
  return (
    <header className="topo">
      <div className="conteudo">
        <div className="barra">
          <Marca />
          <nav aria-label="Principal">
            {MENU.map(([para, nome]) => <NavLink key={para} to={para} end>{nome}</NavLink>)}
          </nav>
          <span className="nome">{sessao?.nome}</span>
          <button type="button" className="link" onClick={() => sair().catch((e: Error) => setErro(e.message))}>Sair</button>
        </div>
        {erro && <p role="alert">{erro}</p>}
        {children}
      </div>
    </header>
  );
}

export function Codigos({ codigos }: { codigos: string[] }) {
  const [copiado, setCopiado] = useState<string>();
  const texto = `Códigos de recuperação da Vereda (projeto de estudos)\nCada um vale uma vez.\n\n${codigos.join('\n')}\n`;
  const copiar = () => navigator.clipboard.writeText(texto).then(() => setCopiado('Copiados'), () => setCopiado('Não deu para copiar'));
  return (
    <>
      <ul className="codigos">{codigos.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="dupla">
        <Botao estilo="linha" onClick={copiar}><span aria-live="polite">{copiado ?? 'Copiar códigos'}</span></Botao>
        <Botao estilo="linha" onClick={() => baixar('codigos-vereda.txt', texto)}>Baixar arquivo</Botao>
      </div>
    </>
  );
}

export function baixar(nome: string, texto: string, tipo = 'text/plain') {
  const endereco = URL.createObjectURL(new Blob([texto], { type: `${tipo};charset=utf-8` }));
  const link = Object.assign(document.createElement('a'), { href: endereco, download: nome });
  link.click();
  setTimeout(() => URL.revokeObjectURL(endereco), 1000);
}
