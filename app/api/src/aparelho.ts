/** Nome legível do aparelho, como "Edge no Windows". Serve só para a pessoa reconhecer a sessão. */
export function nomeDoAparelho(agente = ''): string {
  const navegador =
    [['Edg', 'Edge'], ['OPR/', 'Opera'], ['SamsungBrowser', 'Samsung Internet'], ['Firefox', 'Firefox'], ['FxiOS', 'Firefox'], ['CriOS', 'Chrome'], ['Chrome', 'Chrome'], ['Safari', 'Safari']]
      .find(([sinal]) => agente.includes(sinal!))?.[1] ?? 'Navegador';
  const sistema =
    [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Windows', 'Windows'], ['Mac OS', 'Mac'], ['Linux', 'Linux']]
      .find(([sinal]) => agente.includes(sinal!))?.[1];
  return sistema ? `${navegador} no ${sistema}` : navegador;
}
