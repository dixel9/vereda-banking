import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { Botao, Codigos, Erro, PaginaDeAcesso, useTitulo } from '../componentes.tsx';
import { ativarBiometria, temPasskey } from '../passkeys.ts';
import { useSessao } from '../sessao.tsx';

export function AtivarBiometria() {
  useTitulo('Ativar biometria');
  const { sessao, codigos, guardarCodigos } = useSessao();
  const ir = useNavigate();
  const [ativada, setAtivada] = useState(false);
  const [acao, setAcao] = useState<'biometria' | 'codigos'>();
  const [erro, setErro] = useState<{ acao: string; mensagem: string }>();

  if (sessao?.tipo !== 'cliente') return <Navigate to="/" replace />;

  async function executar(qual: 'biometria' | 'codigos', tarefa: () => Promise<void>) {
    setAcao(qual);
    setErro(undefined);
    await tarefa().catch((e: Error) => setErro({ acao: qual, mensagem: e.message }));
    setAcao(undefined);
  }
  const continuar = () => {
    guardarCodigos(null);
    ir('/', { replace: true });
  };

  return (
    <PaginaDeAcesso titulo="Sua biometria fica no seu aparelho" texto="O site recebe só uma confirmação, nunca a digital nem o rosto.">
      <div className="formulario">
        <div>
          <h1>{ativada ? 'Biometria ativada' : 'Ative a biometria'}</h1>
          <p className="passo">Passo 2 de 2</p>
        </div>
        {ativada ? (
          <p role="status">Da próxima vez, entre com a digital, o rosto ou o PIN deste aparelho.</p>
        ) : temPasskey() ? (
          <>
            <p>Ela substitui a senha ao entrar e confirma as suas transferências.</p>
            <Botao className="grande" ocupado={acao === 'biometria'} onClick={() => executar('biometria', async () => { await ativarBiometria(); setAtivada(true); })}>
              Ativar neste aparelho
            </Botao>
            {erro?.acao === 'biometria' && <Erro>{erro.mensagem}</Erro>}
          </>
        ) : (
          <p>Este navegador não tem suporte a biometria. Você pode ativar depois, em Segurança.</p>
        )}
        <Botao estilo={ativada ? 'acao' : 'linha'} onClick={continuar}>{ativada ? 'Ir para a conta' : 'Agora não'}</Botao>
        <section className="recuperacao">
          <h2>Guarde seus códigos de recuperação</h2>
          <p className="dica">Cada um vale uma vez, se você perder o aparelho. Eles não aparecem de novo.</p>
          {codigos ? (
            <Codigos codigos={codigos} />
          ) : (
            <Botao estilo="linha" ocupado={acao === 'codigos'}
              onClick={() => executar('codigos', async () => guardarCodigos((await api<{ codigos: string[] }>('POST', '/codigos')).codigos))}>
              Gerar códigos
            </Botao>
          )}
          {erro?.acao === 'codigos' && <Erro>{erro.mensagem}</Erro>}
        </section>
      </div>
    </PaginaDeAcesso>
  );
}
