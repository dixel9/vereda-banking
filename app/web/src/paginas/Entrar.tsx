import { useRef, useState, type SubmitEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { api, ErroApi } from '../api.ts';
import { Captcha } from '../captcha.tsx';
import { Botao, Campo, Erro, PaginaDeAcesso, useTitulo } from '../componentes.tsx';
import { CODIGO_FONTE, DEMONSTRACAO } from '../modo.ts';
import { entrarComBiometria, temPasskey } from '../passkeys.ts';
import { useSessao } from '../sessao.tsx';

type Acao = 'biometria' | 'senha' | 'demonstracao';

export function Entrar() {
  useTitulo('Entrar');
  const { sessao, terminou, atualizar } = useSessao();
  const volta = (useLocation().state as { volta?: string } | null)?.volta ?? '/';
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [acao, setAcao] = useState<Acao>();
  const [erro, setErro] = useState<{ acao: Acao; codigo: string; mensagem: string; campos: Record<string, string> }>();
  const [demonstracao, setDemonstracao] = useState(false);
  const [vezDoCaptcha, setVezDoCaptcha] = useState(0);
  const ocupada = useRef(false);

  if (sessao) return <Navigate to={volta} replace />;

  async function executar(qual: Acao, tarefa: () => Promise<unknown>) {
    if (ocupada.current) return;
    ocupada.current = true;
    setAcao(qual);
    setErro(undefined);
    try {
      await tarefa();
      await atualizar();
    } catch (e) {
      const { codigo, message, campos } = e as ErroApi;
      setErro({ acao: qual, codigo, mensagem: message, campos: campos ?? {} });
    } finally {
      ocupada.current = false;
      setAcao(undefined);
    }
  }

  const enviarSenha = (evento: SubmitEvent) => {
    evento.preventDefault();
    void executar('senha', () => api('POST', '/entrada/senha', { email, senha }));
  };
  const entrarNaDemonstracao = (captcha: string) => {
    if (!captcha) return;
    void executar('demonstracao', () => api('POST', '/demonstracao', { captcha }).catch((e) => {
      setVezDoCaptcha((v) => v + 1);
      setDemonstracao(false);
      throw e;
    }));
  };

  const doFormulario = erro?.acao === 'senha' ? erro : undefined;
  const noCampoSenha = doFormulario?.campos.senha ?? (doFormulario?.codigo === 'senha_incorreta' ? doFormulario.mensagem : undefined);

  if (DEMONSTRACAO) {
    return (
      <PaginaDeAcesso titulo="Conheça a Vereda" texto="Um banco fictício, feito para estudo.">
        <div className="formulario">
          <h1>Demonstração</h1>
          <p>Veja o extrato, faça uma transferência e abra o comprovante. Tudo é simulado no seu navegador.</p>
          <Botao className="grande" ocupado={acao === 'demonstracao'} onClick={() => entrarNaDemonstracao('demonstracao')}>Entrar na demonstração</Botao>
          {erro && <Erro>{erro.mensagem}</Erro>}
          <p className="dica">O app completo entra com biometria ou senha e guarda os dados no SQL Server. <a href={CODIGO_FONTE}>Ver o código</a></p>
        </div>
      </PaginaDeAcesso>
    );
  }

  return (
    <PaginaDeAcesso titulo="Entre sem digitar senha" texto="Use a digital, o rosto ou o PIN do seu aparelho.">
      <div className="formulario">
        <h1>Entrar</h1>
        {terminou && !erro && <p className="caixa" role="status">Sua sessão terminou. Por segurança, ela fecha após 10 minutos sem uso.</p>}
        {temPasskey() && (
          <>
            <Botao className="grande" ocupado={acao === 'biometria'} onClick={() => executar('biometria', entrarComBiometria)}>Entrar com biometria</Botao>
            {erro?.acao === 'biometria' && (
              <Erro>
                {erro.codigo === 'biometria_cancelada'
                  ? 'A entrada com biometria não foi concluída. Se você ainda não tem uma chave de acesso, crie uma conta ou entre com a senha e ative em Segurança.'
                  : erro.mensagem}
              </Erro>
            )}
            <p className="ou">ou use a senha</p>
          </>
        )}
        <form onSubmit={enviarSenha} noValidate>
          <Campo rotulo="E-mail" type="email" autoComplete="username" value={email} erro={doFormulario?.campos.email} onChange={(e) => setEmail(e.target.value)} />
          <Campo rotulo="Senha" type="password" autoComplete="current-password" value={senha} erro={noCampoSenha} onChange={(e) => setSenha(e.target.value)} />
          {doFormulario && !noCampoSenha && !doFormulario.campos.email && <Erro>{doFormulario.mensagem}</Erro>}
          <Botao type="submit" estilo="linha" ocupado={acao === 'senha'}>Entrar com senha</Botao>
        </form>
        <p className="pontas">
          <Link to="/recuperar">Perdi o acesso</Link>
          <Link to="/cadastro">Criar conta</Link>
        </p>
      </div>
      <section className="demonstracao">
        <div>
          <h2>Só quer conhecer o projeto?</h2>
          {demonstracao ? (
            <Captcha key={vezDoCaptcha} aoMudar={entrarNaDemonstracao} />
          ) : (
            <Botao estilo="mata" ocupado={acao === 'demonstracao'} onClick={() => setDemonstracao(true)}>Entrar com a conta de demonstração</Botao>
          )}
          {erro?.acao === 'demonstracao' && <Erro>{erro.mensagem}</Erro>}
        </div>
      </section>
    </PaginaDeAcesso>
  );
}
