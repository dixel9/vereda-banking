import type { TipoDeLancamento } from './api.ts';

const FUSO = 'America/Sao_Paulo';
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Centavos para "R$ 4.286,40" */
export const reais = (centavos: number) => moeda.format(centavos / 100);
/** Com sinal: "+ R$ 350,00" ou "− R$ 120,00" */
export const reaisComSinal = (centavos: number) => `${centavos < 0 ? '−' : '+'} ${reais(Math.abs(centavos))}`;
/** Lê só os números do que foi digitado: "R$ 2,50" vira 250 */
export const lerCentavos = (texto: string) => Number(texto.replace(/\D/g, '').slice(0, 9));

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Hoje no horário de Brasília, como "2026-12-15" */
export const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());

export function somarDias(dia: string, dias: number): string {
  const data = new Date(`${dia}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

/** "2026-12" somado de -1 vira "2026-11" */
export function somarMeses(mes: string, meses: number): string {
  const [ano, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(ano!, m! - 1 + meses, 1)).toISOString().slice(0, 7);
}

export const periodoDoMes = (mes: string) => ({ inicio: `${mes}-01`, fim: somarDias(`${somarMeses(mes, 1)}-01`, -1) });

/** "dezembro", ou "dezembro de 2025" quando não é o ano atual */
export function nomeDoMes(mes: string): string {
  const [ano, m] = mes.split('-');
  return `${MESES[Number(m) - 1]}${ano === hoje().slice(0, 4) ? '' : ` de ${ano}`}`;
}

/** "15 dez" */
export function diaCurto(dia: string): string {
  const [, m, d] = dia.split('-');
  return `${Number(d)} ${MESES[Number(m) - 1]!.slice(0, 3)}`;
}

export const diaDoInstante = (instante: string) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date(instante));

/** "hoje" ou "em 12 dez" */
export function quando(instante: string): string {
  const dia = diaDoInstante(instante);
  return dia === hoje() ? 'hoje' : `em ${diaCurto(dia)}`;
}

export const hora = (instante: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: 'numeric', minute: '2-digit' }).format(new Date(instante)).replace(':', 'h');

/** "Hoje, 9h14" ou "12 dez, 20h41" */
export function diaEHora(instante: string): string {
  const dia = diaDoInstante(instante);
  return `${dia === hoje() ? 'Hoje' : diaCurto(dia)}, ${hora(instante)}`;
}

/** "15 dez 2026, 9h31" */
export function dataCompleta(instante: string): string {
  const dia = diaDoInstante(instante);
  return `${diaCurto(dia)} ${dia.slice(0, 4)}, ${hora(instante)}`;
}

export const TIPOS: Record<TipoDeLancamento, string> = {
  saldo_inicial: 'Saldo inicial',
  salario: 'Salário',
  compra: 'Compra',
  pagamento: 'Pagamento',
  pix_enviado: 'Pix enviado',
  pix_recebido: 'Pix recebido',
};
