import { useState } from 'react';
import { Link } from 'react-router';
import type { Conta, Extrato, Lancamento, Seguranca } from '../api.ts';
import { Botao, Falha, Topo, useTitulo } from '../componentes.tsx';
import { diaCurto, hoje, nomeDoMes, periodoDoMes, reais, reaisComSinal, somarDias, TIPOS } from '../formato.ts';
import { CODIGO_FONTE, DEMONSTRACAO } from '../modo.ts';
import { useDados, useSessao } from '../sessao.tsx';

const CHAVE = 'vereda:ocultar-saldo';

export function Inicio() {
  useTitulo('Início');
  const { sessao } = useSessao();
  const [oculto, setOculto] = useState(() => localStorage.getItem(CHAVE) === 'sim');
  const dia = hoje();
  const mes = dia.slice(0, 7);
  const { inicio, fim } = periodoDoMes(mes);
  const conta = useDados<Conta>('/conta');
  const doMes = useDados<Extrato>(`/extrato?inicio=${inicio}&fim=${fim}`);
  const recentes = useDados<Extrato>(`/extrato?inicio=${somarDias(dia, -60)}&fim=${dia}`);
  const seguranca = useDados<Seguranca>(sessao?.tipo === 'cliente' ? '/seguranca' : null);

  const alternar = () => {
    localStorage.setItem(CHAVE, oculto ? 'nao' : 'sim');
    setOculto(!oculto);
  };
  const valor = (centavos?: number) => (centavos === undefined ? '…' : oculto ? 'R$ ••••' : reais(centavos));
  const resumo = doMes.dados?.resumo;

  return (
    <>
      <Topo>
        <div className="saldo">
          <div>
            <h1>Saldo em conta corrente</h1>
            <p className="valor">{valor(conta.dados?.saldo)}</p>
            <p>{conta.dados && `Agência ${conta.dados.agencia}, conta ${conta.dados.numero}`}</p>
          </div>
          <dl>
            <div><dd>{valor(resumo?.entradas)}</dd><dt>entraram em {nomeDoMes(mes)}</dt></div>
            <div><dd>{valor(resumo?.saidas)}</dd><dt>saíram em {nomeDoMes(mes)}</dt></div>
          </dl>
        </div>
        {(conta.erro || doMes.erro) && <Falha mensagem={conta.erro ?? doMes.erro!} tentar={() => { conta.recarregar(); doMes.recarregar(); }} />}
        <div className="acoes">
          <Link to="/transferir" className="botao areia">Transferir</Link>
          <Link to="/extrato" className="botao chip">Ver extrato</Link>
          <Botao estilo="chip" onClick={alternar}>{oculto ? 'Mostrar saldo' : 'Ocultar saldo'}</Botao>
        </div>
      </Topo>
      <main>
        <div className="conteudo colunas inicio">
          <section>
            <h2>Últimos lançamentos</h2>
            {recentes.erro && <Falha mensagem={recentes.erro} tentar={recentes.recarregar} />}
            <ul className="lista">{recentes.dados?.lancamentos.slice(0, 5).map((l) => <Item key={l.id} l={l} oculto={oculto} hoje={dia} />)}</ul>
          </section>
          <section className="categorias">
            <Categorias dados={doMes.dados} mes={nomeDoMes(mes)} oculto={oculto} />
          </section>
        </div>
        <Faixa demonstracao={sessao?.tipo === 'demonstracao'} codigos={seguranca.dados?.codigosRestantes} />
      </main>
    </>
  );
}

function Item({ l, oculto, hoje: dia }: { l: Lancamento; oculto: boolean; hoje: string }) {
  return (
    <li>
      <div>
        <strong>{l.idTransferencia ? <Link to={`/comprovante/${l.idTransferencia}`}>{l.descricao}</Link> : l.descricao}</strong>
        <span>{TIPOS[l.tipo]}, {l.dia === dia ? 'hoje' : diaCurto(l.dia)}</span>
      </div>
      <b className={l.valor > 0 ? 'entrou' : ''}>{oculto ? '••••' : reaisComSinal(l.valor)}</b>
    </li>
  );
}

function Categorias({ dados, mes, oculto }: { dados?: Extrato; mes: string; oculto: boolean }) {
  if (!dados) return <h2>Saídas de {mes}</h2>;
  const [maior] = dados.categorias;
  if (!maior) return <><h2>Nada saiu em {mes}</h2><p className="dica">As saídas aparecem aqui por categoria.</p></>;
  return (
    <>
      <h2>{maior.categoria} leva {Math.round((maior.total / dados.resumo.saidas) * 100)}% do que saiu</h2>
      <p className="dica">Saídas de {mes} por categoria</p>
      <ul className="barras">
        {dados.categorias.map((c) => (
          <li key={c.categoria}>
            <span>{c.categoria}</span>
            <i style={{ inlineSize: `${(c.total / maior.total) * 100}%` }} />
            <b>{oculto ? '••••' : reais(c.total)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

function Faixa({ demonstracao, codigos }: { demonstracao: boolean; codigos?: number }) {
  if (DEMONSTRACAO) {
    return (
      <section className="faixa">
        <div className="conteudo">
          <div><h2>Você está na demonstração</h2><p>O app completo tem cadastro, biometria, API e SQL Server.</p></div>
          <a href={CODIGO_FONTE} className="botao mata">Ver o código</a>
        </div>
      </section>
    );
  }
  if (!demonstracao && codigos === undefined) return null;
  const [titulo, texto, para, botao] = demonstracao
    ? ['Você está na conta de demonstração', 'Crie uma conta fictícia para testar a biometria.', '/cadastro', 'Criar conta']
    : codigos === 0
      ? ['Você está sem códigos de recuperação', 'Sem eles, perder o aparelho e a senha é perder a conta.', '/seguranca', 'Gerar códigos']
      : [codigos === 1 ? 'Resta 1 código de recuperação' : `Restam ${codigos} códigos de recuperação`, 'Eles devolvem seu acesso se você perder o aparelho com a biometria.', '/seguranca', 'Ver segurança'];
  return (
    <section className="faixa">
      <div className="conteudo">
        <div><h2>{titulo}</h2><p>{texto}</p></div>
        <Link to={para!} className="botao mata">{botao}</Link>
      </div>
    </section>
  );
}
