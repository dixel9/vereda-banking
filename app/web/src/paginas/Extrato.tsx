import { Link, useSearchParams } from 'react-router';
import type { Extrato as Dados, Lancamento, TipoDeLancamento } from '../api.ts';
import { baixar, Botao, Falha, Topo, useTitulo } from '../componentes.tsx';
import { diaCurto, hoje, nomeDoMes, periodoDoMes, reais, reaisComSinal, somarMeses, TIPOS } from '../formato.ts';
import { useDados } from '../sessao.tsx';

/** O ponto e vírgula e o BOM fazem o Excel em português abrir certo */
function gerarCsv(lancamentos: Lancamento[]): string {
  // Um nome que comece com = ou + viraria fórmula na planilha
  const texto = (t: string) => `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`;
  const numero = (centavos: number) => (centavos / 100).toFixed(2).replace('.', ',');
  const linhas = lancamentos.map((l) => [l.dia, texto(l.descricao), texto(TIPOS[l.tipo]), texto(l.categoria), numero(l.valor), numero(l.saldoDia)].join(';'));
  return `﻿Data;Descrição;Tipo;Categoria;Valor;Saldo do dia\r\n${linhas.join('\r\n')}\r\n`;
}

export function Extrato() {
  const [filtros, setFiltros] = useSearchParams();
  const dia = hoje();
  const atual = dia.slice(0, 7);
  const meses = Array.from({ length: 12 }, (_, i) => somarMeses(atual, -i));
  // Endereço com valor inválido volta para o padrão
  const mes = meses.includes(filtros.get('mes') ?? '') ? filtros.get('mes')! : atual;
  const tipo = (filtros.get('tipo') ?? '') in TIPOS ? (filtros.get('tipo') as TipoDeLancamento) : '';
  useTitulo(`Extrato de ${nomeDoMes(mes)}`);

  const { inicio, fim } = periodoDoMes(mes);
  const { dados, erro, recarregar } = useDados<Dados>(`/extrato?inicio=${inicio}&fim=${fim}${tipo && `&tipo=${tipo}`}`);
  const mudar = (novo: { mes?: string; tipo?: string }) => {
    const f = { mes, tipo, ...novo };
    setFiltros({ ...(f.mes !== atual && { mes: f.mes }), ...(f.tipo && { tipo: f.tipo }) }, { replace: true });
  };

  const r = dados?.resumo;
  const lista = dados?.lancamentos ?? [];
  const dias = Map.groupBy(lista, (l) => l.dia);
  const anterior = meses[meses.indexOf(mes) + 1];

  return (
    <>
      <Topo>
        <h1>Extrato de {nomeDoMes(mes)}</h1>
        <dl className="numeros">
          {([['saldo inicial', r?.saldoInicial], ['entraram', r?.entradas], ['saíram', r?.saidas], [mes === atual ? 'saldo atual' : 'saldo final', r?.saldoFinal]] as const)
            .map(([nome, v]) => <div key={nome}><dd>{v === undefined ? '…' : reais(v)}</dd><dt>{nome}</dt></div>)}
        </dl>
      </Topo>
      <main className="conteudo extrato">
        <div className="filtros">
          <label className="filtro">Período:
            <select value={mes} onChange={(e) => mudar({ mes: e.target.value })}>{meses.map((m) => <option key={m} value={m}>{nomeDoMes(m)}</option>)}</select>
          </label>
          <label className="filtro">Tipo:
            <select value={tipo} onChange={(e) => mudar({ tipo: e.target.value })}>
              <option value="">todos</option>
              {Object.entries(TIPOS).map(([t, nome]) => <option key={t} value={t}>{nome.toLowerCase()}</option>)}
            </select>
          </label>
          <Botao estilo="linha" disabled={!lista.length} onClick={() => baixar(`extrato-vereda-${mes}.csv`, gerarCsv(lista), 'text/csv')}>Baixar CSV</Botao>
        </div>

        {erro && <Falha mensagem={erro} tentar={recarregar} />}
        {dados && !lista.length && (
          <div className="vazio">
            <h2>Nenhum lançamento em {nomeDoMes(mes)}</h2>
            {tipo ? <Botao onClick={() => mudar({ tipo: '' })}>Mostrar todos os tipos</Botao> : <p className="dica">Escolha outro período.</p>}
          </div>
        )}

        {lista.length > 0 && (
          <>
            <table>
              <thead>
                <tr><th scope="col">Data</th><th scope="col">Descrição</th><th scope="col" className="tipo">Tipo</th><th scope="col">Valor</th><th scope="col">Saldo do dia</th></tr>
              </thead>
              <tbody>
                {lista.map((l, i) => {
                  const primeiro = lista[i - 1]?.dia !== l.dia;
                  return (
                    <tr key={l.id}>
                      <td>{primeiro ? diaCurto(l.dia) : <span className="oculto">{diaCurto(l.dia)}</span>}</td>
                      <th scope="row"><Descricao l={l} /><small>{TIPOS[l.tipo]}</small></th>
                      <td className="tipo">{TIPOS[l.tipo]}</td>
                      <td className={l.valor > 0 ? 'entrou' : ''}>{reaisComSinal(l.valor)}</td>
                      <td>{primeiro && reais(l.saldoDia)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="por-dia">
              {[...dias].map(([d, doDia]) => (
                <section key={d}>
                  <h2>{d === dia ? `Hoje, ${diaCurto(d)}` : diaCurto(d)} <span>Saldo {reais(doDia[0]!.saldoDia)}</span></h2>
                  <ul className="lista">
                    {doDia.map((l) => (
                      <li key={l.id}>
                        <div><strong><Descricao l={l} /></strong><span>{TIPOS[l.tipo]}</span></div>
                        <b className={l.valor > 0 ? 'entrou' : ''}>{reaisComSinal(l.valor)}</b>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}
        <div className="pe">
          <p className="dica">{dados && lista.length > 0 && (lista.length === 1 ? '1 lançamento' : `${lista.length} lançamentos`)}</p>
          {anterior && <Botao estilo="linha" onClick={() => { mudar({ mes: anterior }); window.scrollTo(0, 0); }}>Ver {nomeDoMes(anterior)}</Botao>}
        </div>
      </main>
    </>
  );
}

const Descricao = ({ l }: { l: Lancamento }) => (l.idTransferencia ? <Link to={`/comprovante/${l.idTransferencia}`}>{l.descricao}</Link> : <>{l.descricao}</>);
