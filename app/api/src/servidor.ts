import { criarApp } from './app.ts';
import { conectar } from './banco.ts';
import { criarConferenciaDeCaptcha } from './captcha.ts';
import { lerConfig } from './config.ts';

const config = lerConfig();
const banco = await conectar(config);
// No PC, um erro na conexão aparece logo. Na nuvem, o banco pode estar dormindo e só acorda quando alguém usa o site.
if (!config.producao) await banco.acordar();
const app = await criarApp({ config, banco, conferirCaptcha: criarConferenciaDeCaptcha(config) });

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, async () => {
    await app.close();
    await banco.fechar();
    process.exit(0);
  });
}

// No PC, só o próprio computador acessa a API
await app.listen({ port: config.porta, host: config.producao ? '0.0.0.0' : 'localhost' });
