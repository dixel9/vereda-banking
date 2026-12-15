import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Comprovante as Dados, Conta } from '../api.ts';
import { Botao, Falha, Folhas, useTitulo } from '../componentes.tsx';
import { dataCompleta, reais } from '../formato.ts';
import { useDados } from '../sessao.tsx';

const CONFIRMACAO = { passkey: 'Biometria', senha: 'Senha', sessao: 'Conta de demonstração' };

export function Comprovante() {
  useTitulo('Comprovante');
  const { id } = useParams();
  const { dados: t, erro, recarregar } = useDados<Dados>(`/transferencias/${encodeURIComponent(id!)}`);
  const conta = useDados<Conta>('/conta').dados;
  const [copiado, setCopiado] = useState<string>();

  if (erro) return <main className="comprovante"><div><Folhas /><h1>Comprovante não encontrado</h1><Falha mensagem={erro} tentar={recarregar} /><Link to="/" className="botao chip">Voltar ao início</Link></div></main>;
  if (!t || !conta) return <main className="comprovante" aria-busy="true"><p>Carregando…</p></main>;

  const enviei = t.origem.conta === conta.numero;
  const linhas: [string, string][] = [
    ['Data', dataCompleta(t.concluidaEm)],
    ['De', `${t.origem.nome}, conta ${t.origem.conta}`],
    ['Para', `${t.destino.nome}, conta ${t.destino.conta}`],
    ...(t.mensagem ? [['Mensagem', t.mensagem] as [string, string]] : []),
    ...(enviei ? [['Confirmação', CONFIRMACAO[t.confirmacao]] as [string, string]] : []),
    ['Código', t.codigo],
  ];
  const copiar = () => {
    const texto = ['Comprovante Vereda (transferência simulada)', `Valor: ${reais(t.valor)}`, ...linhas.map(([a, b]) => `${a}: ${b}`)].join('\n');
    navigator.clipboard.writeText(texto).then(() => setCopiado('Copiado'), () => setCopiado('Não deu para copiar'));
  };

  return (
    <main className="comprovante">
      <div>
        <Folhas />
        <h1>{enviei ? `${reais(t.valor)} enviados para ${t.destino.nome}` : `${reais(t.valor)} recebidos de ${t.origem.nome}`}</h1>
        <p>Transferência simulada</p>
        <dl>{linhas.map(([nome, v]) => <div key={nome}><dt>{nome}</dt><dd>{v}</dd></div>)}</dl>
        <Botao estilo="areia" className="grande" onClick={copiar}><span aria-live="polite">{copiado ?? 'Copiar comprovante'}</span></Botao>
        <Link to="/" className="botao chip">Voltar ao início</Link>
      </div>
    </main>
  );
}
