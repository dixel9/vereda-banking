import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, ErroApi } from '../api.ts';
import { Captcha } from '../captcha.tsx';
import { Botao, Campo, Erro, PaginaDeAcesso, useTitulo } from '../componentes.tsx';
import { useSessao } from '../sessao.tsx';

export function Recuperar() {
  useTitulo('Recuperar acesso');
  const { atualizar } = useSessao();
  const ir = useNavigate();
  const [passo, setPasso] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [codigo, setCodigo] = useState('');
  const [senhaNova, setSenhaNova] = useState('');
  const [captcha, setCaptcha] = useState('');
  const [vez, setVez] = useState(0);
  const [erro, setErro] = useState<ErroApi>();
  const [ocupado, setOcupado] = useState(false);

  const enviar = (tarefa: () => Promise<void>) => async (evento: SubmitEvent) => {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(undefined);
    try {
      await tarefa();
    } catch (e) {
      setErro(e as ErroApi);
      if (passo === 1 && (e as ErroApi).codigo !== 'dados_invalidos') {
        setCaptcha('');
        setVez((v) => v + 1);
      }
    } finally {
      setOcupado(false);
    }
  };
  const campos = erro?.campos ?? {};
  const geral = erro && !Object.keys(campos).length ? erro.message : undefined;

  return (
    <PaginaDeAcesso titulo="Volte para a sua conta" texto="Use um dos códigos que você guardou ao criar a conta.">
      {passo === 1 ? (
        <form key="codigo" className="formulario" noValidate onSubmit={enviar(async () => {
          await api('POST', '/recuperacao', { email, codigo, captcha });
          setPasso(2);
        })}>
          <div>
            <h1>Perdi o acesso</h1>
            <p className="passo">Passo 1 de 2</p>
          </div>
          <Campo rotulo="E-mail" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} erro={campos.email} />
          <Campo rotulo="Código de recuperação" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX" maxLength={40}
            value={codigo} onChange={(e) => setCodigo(e.target.value)} erro={campos.codigo} dica="Cada código vale uma vez." />
          <Captcha key={vez} aoMudar={setCaptcha} />
          {campos.captcha && <p className="erro" role="alert">{campos.captcha}</p>}
          <Erro>{geral}</Erro>
          <Botao type="submit" className="grande" ocupado={ocupado}>Continuar</Botao>
          <p className="dica">Não guardou os códigos? Neste projeto não há outro meio de recuperar a conta.</p>
          <p className="meio"><Link to="/entrar">Voltar para a entrada</Link></p>
        </form>
      ) : (
        <form key="senha" className="formulario" noValidate onSubmit={enviar(async () => {
          await api('PUT', '/senha', { senhaNova });
          await atualizar();
          ir('/seguranca', { replace: true });
        })}>
          <div>
            <h1>Crie uma senha nova</h1>
            <p className="passo">Passo 2 de 2</p>
          </div>
          <p role="status">Código aceito. Ao trocar a senha, as outras sessões são encerradas.</p>
          <input type="hidden" autoComplete="username" value={email} readOnly />
          <Campo rotulo="Senha nova" type="password" autoComplete="new-password" maxLength={128} autoFocus value={senhaNova}
            onChange={(e) => setSenhaNova(e.target.value)} erro={campos.senhaNova} dica="Use 12 caracteres ou mais. Uma frase funciona bem." />
          <Erro>{geral}</Erro>
          <Botao type="submit" className="grande" ocupado={ocupado}>Trocar senha</Botao>
        </form>
      )}
    </PaginaDeAcesso>
  );
}
