import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// As telas e a API respondem no mesmo endereço, como será na publicação. Assim o cookie continua Strict.
export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'demonstracao' && paginaNaoEncontrada()],
  // A demonstração fica em dixel9.github.io/vereda-banking/
  ...(mode === 'demonstracao' && { base: '/vereda-banking/', build: { outDir: 'dist-demonstracao' } }),
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:3001' } },
}));

/** O GitHub Pages não conhece as rotas do app. O 404.html igual ao index.html abre a rota certa. */
function paginaNaoEncontrada(): Plugin {
  return {
    name: 'pagina-nao-encontrada',
    enforce: 'post',
    generateBundle(_, arquivos) {
      const inicio = arquivos['index.html'];
      if (inicio?.type !== 'asset') throw new Error('O index.html não foi gerado.');
      this.emitFile({ type: 'asset', fileName: '404.html', source: inicio.source });
    },
  };
}
