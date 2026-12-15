import { useRef, useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ErroApi, type Comprovante, type Conta, type Contato, type Seguranca, type Transferencia } from '../api.ts';
import { Botao, Campo, Erro, Falha, Topo, useTitulo } from '../componentes.tsx';
import { lerCentavos, reais } from '../formato.ts';
import { confirmarComBiometria, temPasskey } from '../passkeys.ts';
import { useDados, useSessao } from '../sessao.tsx';

type Recebedor = { chave: string; nome: string; conta: string };
const NO_VALOR = ['acima_do_limite', 'saldo_insuficiente', 'valor_invalido'];
const NA_CHAVE = ['chave_nao_encontrada', 'propria_conta'];

export function Transferir() {
  useTitulo('Transferir');
  const { sessao } = useSessao();
  const ir = useNavigate();
  const conta = useDados<Conta>('/conta');
  const contatos = useDados<Contato[]>('/contatos');
  const seguranca = useDados<Seguranca>(sessao?.tipo === 'cliente' ? '/seguranca' : null);

  const [chave, setChave] = useState('');
  const [recebedor, setRecebedor] = useState<Recebedor>();
  const [valor, setValor] = useState(0);
  const [mensagem, setMensagem] = useState('');
  const [usarSenha, setUsarSenha] = useState(false);
  const [senha, setSenha] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<ErroApi>();
  // A mesma chave acompanha as novas tentativas do mesmo pedido. Assim um clique repetido não cobra duas vezes.
  const pedido = useRef<string>(undefined);
  const busca = useRef('');
  // O estado só muda na próxima renderização; a referência trava cliques no mesmo instante
  const enviando = useRef(false);

  const demonstracao = sessao?.tipo === 'demonstracao';
  const biometria = !demonstracao && temPasskey() && (seguranca.dados?.passkeys ?? 0) > 0;
  const metodo = demonstracao ? 'sessao' : biometria && !usarSenha ? 'passkey' : 'senha';

  const mudou = () => {
    pedido.current = undefined;
    setErro(undefined);
  };

  async function buscar(texto: string): Promise<Recebedor | undefined> {
    const limpa = texto.trim().toLowerCase();
    if (!limpa) return undefined;
    if (recebedor?.chave === limpa) return recebedor;
    busca.current = limpa;
    try {
      const achado = { chave: limpa, ...(await api<{ nome: string; conta: string }>('POST', '/chaves/buscar', { chave: limpa })) };
      // Ignora a resposta se a pessoa já mudou a chave
      if (busca.current === limpa) setRecebedor(achado);
      return achado;
    } catch (e) {
      if (busca.current === limpa) setErro(e as ErroApi);
      return undefined;
    }
  }

  const escolher = (c: Contato) => {
    mudou();
    busca.current = c.chave;
    setChave(c.chave);
    setRecebedor({ chave: c.chave, nome: c.nome, conta: c.conta });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    if (enviando.current) return;
    setErro(undefined);
    if (!chave.trim()) return setErro(new ErroApi('falta', '', { chave: 'Informe o e-mail de quem recebe.' }));
    if (!valor) return setErro(new ErroApi('falta', '', { valor: 'Informe o valor.' }));
    enviando.current = true;
    setOcupado(true);
    try {
      // Nunca envia sem mostrar antes o nome de quem recebe
      if (recebedor?.chave !== chave.trim().toLowerCase()) {
        await buscar(chave);
        return;
      }
      pedido.current ??= crypto.randomUUID();
      const t = await api<Transferencia>('POST', '/transferencias', { chave: recebedor.chave, valor, mensagem, chaveIdempotencia: pedido.current });
      if (t.situacao !== 'concluida') {
        if (metodo === 'passkey') await confirmarComBiometria(t.id);
        else await api<Comprovante>('POST', `/transferencias/${t.id}/confirmar`, metodo === 'senha' ? { metodo, senha } : { metodo });
      }
      ir(`/comprovante/${t.id}`, { replace: true });
    } catch (e) {
      const falha = e as ErroApi;
      if (falha.codigo === 'transferencia_vencida') pedido.current = undefined;
      setErro(falha);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  const campos = erro?.campos ?? {};
  const erroChave = campos.chave ?? (erro && NA_CHAVE.includes(erro.codigo) ? erro.message : undefined);
  const erroValor = campos.valor ?? (erro && NO_VALOR.includes(erro.codigo) ? erro.message : undefined);
  const erroSenha = campos.senha ?? (erro?.codigo === 'senha_incorreta' ? 'Senha incorreta.' : undefined);
  const limite = conta.dados?.limiteTransferencia;

  return (
    <>
      <Topo />
      <main>
        <form className="conteudo transferir" onSubmit={enviar} noValidate>
          <div className="dados">
            <div>
              <h1>Transferir por Pix</h1>
              <p className="dica">Simulado, só entre contas da Vereda</p>
            </div>
            {conta.erro && <Falha mensagem={conta.erro} tentar={conta.recarregar} />}
            <div>
              <Campo rotulo="Chave de quem recebe" type="email" autoComplete="off" placeholder="E-mail" value={chave} erro={erroChave}
                onChange={(e) => { mudou(); setChave(e.target.value); setRecebedor(undefined); busca.current = ''; }}
                onBlur={() => void buscar(chave)} />
              <div aria-live="polite">
                {recebedor && <div className="recebedor"><div><strong>{recebedor.nome}</strong><span>Conta {recebedor.conta}</span></div><b>Conta encontrada</b></div>}
              </div>
            </div>
            <div className="par">
              <div>
                <Campo rotulo="Valor" inputMode="numeric" autoComplete="off" value={reais(valor)} erro={erroValor}
                  onChange={(e) => { mudou(); setValor(lerCentavos(e.target.value)); }}
                  dica={conta.dados && `Disponível: ${reais(conta.dados.saldo)}. Limite por transferência: ${reais(conta.dados.limiteTransferencia)}.`} />
                {erro?.codigo === 'acima_do_limite' && limite && (
                  <Botao estilo="linha" onClick={() => { mudou(); setValor(limite); }}>Usar {reais(limite)}</Botao>
                )}
              </div>
              <Campo rotulo="Mensagem (opcional)" autoComplete="off" maxLength={140} value={mensagem} erro={campos.mensagem}
                onChange={(e) => { mudou(); setMensagem(e.target.value); }} />
            </div>
          </div>

          <section className="resumo" aria-label="Resumo da transferência">
            <div>
              <h2>Confira antes de enviar</h2>
              <p className="valor">{reais(valor)}</p>
              <dl>
                <div><dt>Para</dt><dd>{recebedor?.nome ?? '–'}</dd></div>
                <div><dt>Conta</dt><dd>{recebedor?.conta ?? '–'}</dd></div>
                <div><dt>Quando</dt><dd>Agora</dd></div>
                <div><dt>Saldo depois</dt><dd>{conta.dados && conta.dados.saldo >= valor ? reais(conta.dados.saldo - valor) : '–'}</dd></div>
              </dl>
              {metodo === 'senha' && (
                <Campo rotulo="Sua senha" type="password" autoComplete="current-password" value={senha} erro={erroSenha}
                  onChange={(e) => { setErro(undefined); setSenha(e.target.value); }} />
              )}
              {erro && !erroChave && !erroValor && !erroSenha && !campos.mensagem && (
                <Erro>{erro.codigo === 'biometria_cancelada' ? 'A biometria foi cancelada. O dinheiro não saiu da sua conta.' : erro.message}</Erro>
              )}
              <Botao type="submit" estilo="areia" className="grande" ocupado={ocupado}>
                {{ passkey: 'Confirmar com biometria', senha: 'Confirmar com senha', sessao: 'Confirmar transferência' }[metodo]}
              </Botao>
              {biometria && (
                <button type="button" className="link" onClick={() => { setErro(undefined); setUsarSenha(!usarSenha); }}>
                  {usarSenha ? 'Usar a biometria' : 'Usar a senha'}
                </button>
              )}
              {demonstracao && <p className="dica">Na conta de demonstração, a confirmação não pede senha nem biometria.</p>}
            </div>
          </section>
        </form>

        {contatos.dados && contatos.dados.length > 0 && (
          <section className="contatos">
            <div className="conteudo">
              <h2>{contatos.dados.some((c) => c.jaEnviou) ? 'Para quem você já enviou' : 'Contas fictícias para testar'}</h2>
              <ul>
                {contatos.dados.map((c) => (
                  <li key={c.chave}><button type="button" onClick={() => escolher(c)}><strong>{c.nome}</strong><span>Conta {c.conta}</span></button></li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </main>
    </>
  );
}
