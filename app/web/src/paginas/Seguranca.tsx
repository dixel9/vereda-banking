import { useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { api, ErroApi, type Aparelho, type Seguranca as Dados, type SessaoAberta } from '../api.ts';
import { Botao, Campo, Codigos, Erro, Falha, Janela, Topo, useTitulo } from '../componentes.tsx';
import { diaEHora, hora, quando } from '../formato.ts';
import { CODIGO_FONTE, DEMONSTRACAO } from '../modo.ts';
import { ativarBiometria, temPasskey } from '../passkeys.ts';
import { useDados, useSessao } from '../sessao.tsx';

const EVENTOS: Record<string, string> = {
  conta_criada: 'Conta criada',
  demonstracao_criada: 'Conta de demonstração criada',
  entrada: 'Entrada na conta',
  senha_incorreta: 'Senha incorreta',
  senha_bloqueada: 'Senha bloqueada por 15 minutos',
  senha_trocada: 'Senha trocada',
  passkey_criada: 'Biometria ativada',
  passkey_removida: 'Biometria removida',
  codigos_gerados: 'Códigos de recuperação gerados',
  codigo_usado: 'Código de recuperação usado',
  sessao_encerrada: 'Sessão encerrada',
  outras_sessoes_encerradas: 'Outras sessões encerradas',
  transferencia_confirmada: 'Transferência confirmada',
};
const METODOS: Record<string, string> = { passkey: 'biometria', senha: 'senha', codigo: 'código de recuperação', cadastro: 'cadastro', demonstracao: 'demonstração', sessao: 'demonstração' };
const ALERTAS = ['senha_incorreta', 'senha_bloqueada'];

/** "senha, Edge no Windows" vira "senha, Edge no Windows" com o método por extenso */
const detalhar = (texto: string | null) => texto?.split(', ').map((parte) => METODOS[parte] ?? parte).join(', ') ?? '';

type JanelaAberta = { tipo: 'senha' } | { tipo: 'gerar' } | { tipo: 'codigos'; codigos: string[] } | { tipo: 'remover'; aparelho: Aparelho };

export function Seguranca() {
  useTitulo('Segurança');
  const { sessao, sair } = useSessao();
  const cliente = sessao?.tipo === 'cliente';
  const geral = useDados<Dados>('/seguranca');
  const aparelhos = useDados<Aparelho[]>('/passkeys');
  const sessoes = useDados<SessaoAberta[]>('/sessoes');
  const [janela, setJanela] = useState<JanelaAberta>();
  const [ocupado, setOcupado] = useState<string>();
  const [erro, setErro] = useState<{ onde: string; codigo: string; mensagem: string }>();
  const [aviso, setAviso] = useState('');

  async function executar(onde: string, tarefa: () => Promise<string | void>) {
    if (ocupado) return;
    setOcupado(onde);
    setErro(undefined);
    setAviso('');
    try {
      setAviso((await tarefa()) ?? '');
    } catch (e) {
      const { codigo, message } = e as ErroApi;
      setErro({ onde, codigo, mensagem: message });
    } finally {
      setOcupado(undefined);
      geral.recarregar();
      aparelhos.recarregar();
      sessoes.recarregar();
    }
  }
  const erroEm = (onde: string) => erro?.onde === onde && (
    <div className="falha">
      <Erro>{erro.mensagem}</Erro>
      {erro.codigo === 'entrada_antiga' && <Botao estilo="linha" onClick={() => sair()}>Entrar de novo</Botao>}
    </div>
  );
  const fechar = () => {
    setJanela(undefined);
    setErro(undefined);
  };

  const n = aparelhos.dados?.length;
  const restantes = geral.dados?.codigosRestantes;
  const atual = sessoes.dados?.find((s) => s.atual);
  const falha = geral.erro ?? aparelhos.erro ?? sessoes.erro;

  return (
    <>
      <Topo>
        <h1>{n === undefined || !cliente ? 'Segurança' : n === 0 ? 'A biometria está desativada' : `Você entra com biometria em ${n === 1 ? '1 aparelho' : `${n} aparelhos`}`}</h1>
        <p>{atual && `Esta sessão começou ${quando(atual.criadaEm)}, às ${hora(atual.criadaEm)}`}</p>
      </Topo>
      <main className="seguranca">
        <p className="oculto" role="status">{aviso}</p>
        {falha && <div className="conteudo"><Falha mensagem={falha} tentar={() => { geral.recarregar(); aparelhos.recarregar(); sessoes.recarregar(); }} /></div>}
        <div className="conteudo colunas">
          <section>
            <h2>Aparelhos com biometria</h2>
            {cliente ? (
              <>
                {n === 0 && <p className="dica">Ative para entrar e transferir sem digitar a senha.</p>}
                <ul className="lista">
                  {aparelhos.dados?.map((a) => (
                    <li key={a.id}>
                      <div><strong>{a.apelido}</strong><span>Criado {quando(a.criadaEm)}{a.ultimoUsoEm && `, usado ${quando(a.ultimoUsoEm)}`}</span></div>
                      <button type="button" className="link perigo" aria-label={`Remover ${a.apelido}`} onClick={() => setJanela({ tipo: 'remover', aparelho: a })}>Remover</button>
                    </li>
                  ))}
                </ul>
                {temPasskey()
                  ? <Botao ocupado={ocupado === 'ativar'} onClick={() => executar('ativar', async () => { await ativarBiometria(); return 'Biometria ativada.'; })}>Adicionar aparelho</Botao>
                  : <p className="dica">Este navegador não tem suporte a biometria.</p>}
                {erroEm('ativar')}
              </>
            ) : DEMONSTRACAO ? (
              <><p className="dica">No app completo, a pessoa ativa a biometria aqui, com a digital, o rosto ou o PIN do aparelho.</p><a href={CODIGO_FONTE} className="botao acao">Ver o código</a></>
            ) : (
              <><p className="dica">A conta de demonstração não tem biometria. Crie uma conta fictícia para testar.</p><Link to="/cadastro" className="botao acao">Criar conta</Link></>
            )}
          </section>
          <section>
            <h2>Sessões abertas</h2>
            <ul className="lista">
              {sessoes.dados?.map((s) => (
                <li key={s.id}>
                  <div><strong>{s.aparelho}</strong><span>{s.atual ? `Esta sessão, desde ${hora(s.criadaEm)}` : `Último uso às ${hora(s.ultimoUsoEm)}`}</span></div>
                  {!s.atual && (
                    <button type="button" className="link perigo" aria-label={`Encerrar ${s.aparelho}`}
                      onClick={() => executar('sessoes', async () => { await api('DELETE', `/sessoes/${s.id}`); return 'Sessão encerrada.'; })}>Encerrar</button>
                  )}
                </li>
              ))}
            </ul>
            {(sessoes.dados?.length ?? 0) > 1 && (
              <Botao estilo="linha" ocupado={ocupado === 'sessoes'} onClick={() => executar('sessoes', async () => { await api('POST', '/sessoes/encerrar-outras'); return 'Outras sessões encerradas.'; })}>Encerrar todas as outras</Botao>
            )}
            {erroEm('sessoes')}
          </section>
        </div>

        {cliente && geral.dados && (
          <div className="fundo-b">
            <div className="conteudo colunas">
              <section>
                <h2>{restantes === 0 ? 'Você está sem códigos' : restantes === 1 ? 'Resta 1 de 8 códigos' : `Restam ${restantes} de 8 códigos`}</h2>
                <p className="dica">Gerar novos invalida os antigos.</p>
                <Botao estilo="linha" onClick={() => setJanela({ tipo: 'gerar' })}>Gerar novos códigos</Botao>
              </section>
              <section>
                <h2>Senha</h2>
                <p className="dica">{geral.dados.senhaAlteradaEm && `Alterada ${quando(geral.dados.senhaAlteradaEm)}. `}Trocar encerra as outras sessões.</p>
                <Botao estilo="linha" onClick={() => setJanela({ tipo: 'senha' })}>Trocar senha</Botao>
              </section>
            </div>
          </div>
        )}

        <section className="conteudo">
          <h2>Atividade recente</h2>
          <ul className="atividade">
            {geral.dados?.atividade.map((a, i) => (
              <li key={`${a.ocorridoEm}-${i}`} className={ALERTAS.includes(a.evento) ? 'perigo' : ''}>
                <time dateTime={a.ocorridoEm}>{diaEHora(a.ocorridoEm)}</time>
                <strong>{EVENTOS[a.evento] ?? a.evento}</strong>
                <span>{detalhar(a.detalhe)}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>

      {janela?.tipo === 'senha' && <TrocarSenha email={sessao?.email ?? ''} fechar={fechar} pronto={() => { fechar(); setAviso('Senha trocada.'); geral.recarregar(); sessoes.recarregar(); }} />}
      {janela?.tipo === 'gerar' && (
        <Janela titulo="Gerar novos códigos?" fechar={fechar}>
          <p>Os códigos que você guardou antes deixam de funcionar.</p>
          {erroEm('codigos')}
          <div className="dupla">
            <Botao estilo="linha" onClick={fechar}>Cancelar</Botao>
            <Botao ocupado={ocupado === 'codigos'} onClick={() => executar('codigos', async () => {
              const { codigos } = await api<{ codigos: string[] }>('POST', '/codigos');
              setJanela({ tipo: 'codigos', codigos });
            })}>Gerar códigos</Botao>
          </div>
        </Janela>
      )}
      {janela?.tipo === 'codigos' && (
        <Janela titulo="Guarde seus novos códigos" fechar={fechar}>
          <p>Cada um vale uma vez. Eles não aparecem de novo.</p>
          <Codigos codigos={janela.codigos} />
          <Botao onClick={fechar}>Já guardei</Botao>
        </Janela>
      )}
      {janela?.tipo === 'remover' && (
        <Janela titulo={`Remover ${janela.aparelho.apelido}?`} fechar={fechar}>
          <p>Esse aparelho não entra mais com a biometria. A chave continua salva nele até você apagar por lá.</p>
          {erroEm('remover')}
          <div className="dupla">
            <Botao estilo="linha" onClick={fechar}>Cancelar</Botao>
            <Botao ocupado={ocupado === 'remover'} onClick={() => executar('remover', async () => {
              await api('DELETE', `/passkeys/${janela.aparelho.id}`);
              setJanela(undefined);
              return 'Aparelho removido.';
            })}>Remover</Botao>
          </div>
        </Janela>
      )}
    </>
  );
}

function TrocarSenha({ email, fechar, pronto }: { email: string; fechar: () => void; pronto: () => void }) {
  const [senhaAtual, setSenhaAtual] = useState('');
  const [senhaNova, setSenhaNova] = useState('');
  const [erro, setErro] = useState<ErroApi>();
  const [ocupado, setOcupado] = useState(false);

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setErro(undefined);
    try {
      await api('PUT', '/senha', { senhaAtual, senhaNova });
      pronto();
    } catch (e) {
      setErro(e as ErroApi);
      setOcupado(false);
    }
  }
  const naAtual = erro?.campos.senhaAtual ?? (erro?.codigo === 'senha_incorreta' ? 'Senha incorreta.' : undefined);
  return (
    <Janela titulo="Trocar senha" fechar={fechar}>
      <form onSubmit={enviar} noValidate>
        <input type="hidden" autoComplete="username" value={email} readOnly />
        <Campo rotulo="Senha atual" type="password" autoComplete="current-password" value={senhaAtual} onChange={(e) => setSenhaAtual(e.target.value)} erro={naAtual} />
        <Campo rotulo="Senha nova" type="password" autoComplete="new-password" maxLength={128} value={senhaNova} onChange={(e) => setSenhaNova(e.target.value)}
          erro={erro?.campos.senhaNova} dica="Use 12 caracteres ou mais. Uma frase funciona bem." />
        {erro && !naAtual && !erro.campos.senhaNova && <Erro>{erro.message}</Erro>}
        <div className="dupla">
          <Botao estilo="linha" onClick={fechar}>Cancelar</Botao>
          <Botao type="submit" ocupado={ocupado}>Trocar senha</Botao>
        </div>
      </form>
    </Janela>
  );
}
