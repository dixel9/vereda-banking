import { useRef, useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, ErroApi } from '../api.ts';
import { Captcha } from '../captcha.tsx';
import { Botao, Campo, Erro, PaginaDeAcesso, useTitulo } from '../componentes.tsx';
import { useSessao } from '../sessao.tsx';

export function Cadastro() {
  useTitulo('Criar conta');
  const { atualizar, guardarCodigos } = useSessao();
  const ir = useNavigate();
  const [dados, setDados] = useState({ nome: '', email: '', senha: '' });
  const [aceite, setAceite] = useState(false);
  const [captcha, setCaptcha] = useState('');
  const [vez, setVez] = useState(0);
  const [erro, setErro] = useState<ErroApi>();
  const [ocupado, setOcupado] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);

  const mudar = (campo: keyof typeof dados) => (e: { target: { value: string } }) => setDados({ ...dados, [campo]: e.target.value });

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(undefined);
    try {
      await api('POST', '/cadastro', { ...dados, aceite, captcha });
      // A conta já existe. Se os códigos falharem, a próxima tela deixa gerar de novo.
      guardarCodigos(await api<{ codigos: string[] }>('POST', '/codigos').then((r) => r.codigos, () => null));
      await atualizar();
      ir('/ativar', { replace: true });
    } catch (e) {
      setErro(e as ErroApi);
      setOcupado(false);
      // O token do captcha vale uma vez só. Os dados digitados continuam.
      if ((e as ErroApi).codigo !== 'dados_invalidos') {
        setCaptcha('');
        setVez((v) => v + 1);
      }
      requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus());
    }
  }

  const campos = erro?.campos ?? {};
  const emUso = erro?.codigo === 'email_em_uso';
  return (
    <PaginaDeAcesso titulo="Crie uma conta fictícia" texto="O sistema gera o CPF, a conta e o saldo inicial.">
      <form ref={formulario} className="formulario" onSubmit={enviar} noValidate>
        <div>
          <h1>Criar conta</h1>
          <p className="passo">Passo 1 de 2</p>
        </div>
        <Campo rotulo="Nome" autoComplete="off" maxLength={100} value={dados.nome} onChange={mudar('nome')} erro={campos.nome} />
        <Campo rotulo="E-mail" type="email" autoComplete="username" maxLength={254} value={dados.email} onChange={mudar('email')}
          erro={campos.email ?? (emUso ? erro.message : undefined)} dica="Pode ser inventado. Não enviamos mensagens." />
        <Campo rotulo="Senha" type="password" autoComplete="new-password" maxLength={128} value={dados.senha} onChange={mudar('senha')}
          erro={campos.senha} dica="Use 12 caracteres ou mais. Uma frase funciona bem." />
        <Captcha key={vez} aoMudar={setCaptcha} />
        {campos.captcha && <p className="erro" role="alert">{campos.captcha}</p>}
        <div>
          <label className="aceite">
            <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} aria-invalid={campos.aceite ? true : undefined} />
            Entendi que este é um projeto de estudos e não vou usar dados reais.
          </label>
          {campos.aceite && <p className="erro" role="alert">{campos.aceite}</p>}
        </div>
        {erro && !emUso && !Object.keys(campos).length && <Erro>{erro.message}</Erro>}
        <Botao type="submit" className="grande" ocupado={ocupado}>Continuar</Botao>
        <p className="meio"><Link to="/entrar">Já tenho conta</Link></p>
      </form>
    </PaginaDeAcesso>
  );
}
