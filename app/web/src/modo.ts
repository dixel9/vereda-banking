/** Verdadeiro só no build de demonstração (`npm run build:demonstracao`), que roda sem servidor nem banco */
export const DEMONSTRACAO = import.meta.env.MODE === 'demonstracao';
export const CODIGO_FONTE = 'https://github.com/dixel9/vereda-banking';
