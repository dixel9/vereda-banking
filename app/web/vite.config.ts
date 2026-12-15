import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// As telas e a API respondem no mesmo endereço, como será na publicação. Assim o cookie continua Strict.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:3001' } },
});
