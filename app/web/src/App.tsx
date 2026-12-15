import { useEffect, useState } from 'react';
import { BANCO_ACORDANDO } from './api.ts';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { Botao } from './componentes.tsx';
import { CODIGO_FONTE, DEMONSTRACAO } from './modo.ts';
import { AtivarBiometria } from './paginas/AtivarBiometria.tsx';
import { Cadastro } from './paginas/Cadastro.tsx';
import { Comprovante } from './paginas/Comprovante.tsx';
import { Entrar } from './paginas/Entrar.tsx';
import { Extrato } from './paginas/Extrato.tsx';
import { Inicio } from './paginas/Inicio.tsx';
import { Recuperar } from './paginas/Recuperar.tsx';
import { Seguranca } from './paginas/Seguranca.tsx';
import { Transferir } from './paginas/Transferir.tsx';
import { ProvedorDeSessao, useSessao } from './sessao.tsx';

/** Avisa quando a espera é do banco, e não da internet da pessoa */
function Acordando() {
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const mudar = (evento: Event) => setVisivel((evento as CustomEvent<boolean>).detail);
    window.addEventListener(BANCO_ACORDANDO, mudar);
    return () => window.removeEventListener(BANCO_ACORDANDO, mudar);
  }, []);
  return <div role="status">{visivel && <p className="acordando">O banco gratuito estava dormindo e está acordando. Leva até um minuto.</p>}</div>;
}

function Moldura() {
  const { pathname } = useLocation();
  const { falha, atualizar, sessao } = useSessao();
  useEffect(() => void window.scrollTo(0, 0), [pathname]);
  return (
    <>
      {DEMONSTRACAO ? (
        <p className="aviso">Demonstração<span className="longo"> sem servidor nem banco. Dados fictícios, que somem ao recarregar.</span><span className="curto"> com dados fictícios.</span> <a href={CODIGO_FONTE}>Ver o código</a></p>
      ) : (
      <p className="aviso">Projeto de estudos. <span className="longo">Banco fictício, não use dados reais.</span><span className="curto">Não use dados reais.</span></p>
      )}
      <Acordando />
      {falha && sessao === undefined ? (
        <main className="centro">
          <h1>Não deu para abrir a Vereda</h1>
          <p>{falha}</p>
          <Botao onClick={atualizar}>Tentar de novo</Botao>
        </main>
      ) : (
        <Outlet />
      )}
    </>
  );
}

/** Só mostra a página para quem está com a sessão aberta */
function Protegida() {
  const { sessao, saiu } = useSessao();
  const { pathname, search } = useLocation();
  if (sessao === undefined) return <main className="centro" aria-busy="true"><p>Carregando…</p></main>;
  if (sessao === null) return <Navigate to="/entrar" replace state={saiu ? null : { volta: pathname + search }} />;
  return <Outlet />;
}

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ProvedorDeSessao>
        <Routes>
          <Route element={<Moldura />}>
            <Route path="/entrar" element={<Entrar />} />
            {!DEMONSTRACAO && <Route path="/cadastro" element={<Cadastro />} />}
            {!DEMONSTRACAO && <Route path="/recuperar" element={<Recuperar />} />}
            <Route element={<Protegida />}>
              <Route path="/" element={<Inicio />} />
              {!DEMONSTRACAO && <Route path="/ativar" element={<AtivarBiometria />} />}
              <Route path="/extrato" element={<Extrato />} />
              <Route path="/transferir" element={<Transferir />} />
              <Route path="/comprovante/:id" element={<Comprovante />} />
              <Route path="/seguranca" element={<Seguranca />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </ProvedorDeSessao>
    </BrowserRouter>
  );
}
