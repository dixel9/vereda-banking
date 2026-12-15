# Como executar

## Criar o banco

### Requisitos

- Windows
- SQL Server 2025 Developer, com o mecanismo de banco de dados instalado
- PowerShell 7 (`pwsh`)
- `sqlcmd`

Os scripts usam autenticação do Windows e se conectam a `localhost`. Os dois aceitam `-Servidor` para trocar o servidor.

Rode a partir da pasta do projeto, `E:\vereda-banking`. Cria o banco `vereda_app` e roda os scripts 01 a 08 em ordem:

```powershell
pwsh -File app\banco\criar_banco.ps1
```

Pode rodar mais de uma vez. Ele não apaga dados: se as tabelas já existem, o script 02 não altera nada. As procedures e o papel da API são atualizados a cada execução. Mudanças nas tabelas, por isso, não chegam a um banco que já existe.

Rode os testes:

```powershell
pwsh -File app\banco\testes\testar_banco.ps1
```

Os testes usam o banco descartável `vereda_app_teste`. O script o cria no começo, roda a criação duas vezes (para provar que repetir não quebra nada), executa os testes e apaga o banco no fim, mesmo se algum teste falhar. O `vereda_app` não é tocado. O arquivo `testes.sql` se recusa a rodar em um banco cujo nome não termine em `_teste`.

Além dos testes em SQL, o script dispara transferências em paralelo para checar saldo e travas.

## Rodar a API

### Requisitos

- O banco criado, como na seção anterior
- Node.js 26 LTS (ou 24.12 em diante; os testes foram feitos no 26)
- PowerShell 7 (`pwsh`)
- `sqlcmd`
- ODBC Driver 18 for SQL Server (é o driver da conexão em `.env.example`)

Rode a partir da pasta do projeto, `E:\vereda-banking`. O preparo instala as bibliotecas e cria o `.env` com uma chave aleatória (`CHAVE_HMAC`). Se o `.env` já existe, não o altera:

```powershell
pwsh -File app\api\preparar.ps1
```

Suba a API:

```powershell
npm --prefix app\api run dev
```

Rode os testes:

```powershell
npm --prefix app\api run testar
```

A API atende em `http://localhost:3001` e, fora de produção, só no próprio PC. Ela conecta no SQL Server com o login do Windows, por ODBC, sem senha de banco no `.env`.

Os testes usam o banco descartável `vereda_app_teste_api`. O script o cria no começo e o apaga no fim, mesmo se algum teste falhar. O `vereda_app` não é tocado.

As telas rodam em `http://localhost:5173`. É o endereço configurado em `ORIGEM`: só ele pode chamar a API, e as passkeys ficam presas a ele.

## Abrir o app

Precisa do banco criado e da API pronta (`preparar.ps1`), como nas seções anteriores. Rode a partir da pasta do projeto, `E:\vereda-banking`.

Instale as bibliotecas das telas (só na primeira vez):

```powershell
npm --prefix app\web ci
```

Suba a API em um terminal:

```powershell
npm --prefix app\api run dev
```

Suba as telas em outro terminal:

```powershell
npm --prefix app\web run dev
```

Abra `http://localhost:5173`.

O Vite repassa tudo o que começa com `/api` para a porta 3001. Assim as telas e a API ficam no mesmo endereço, e o cookie continua `SameSite=Strict`.

A biometria real usa o Windows Hello do PC. O navegador aceita `localhost` sem https. Para testar em um celular, seria preciso publicar com https.

Para conferir os tipos e gerar a versão final em `app\web\dist`:

```powershell
npm --prefix app\web run build
```

## Scripts e arquivos

| Nº | Arquivo | Função |
|---|---|---|
| 01 | `app\banco\sql\01_criar_banco.sql` | Cria o banco no SQL Server do PC. Não roda no Azure |
| 02 | `app\banco\sql\02_tabelas.sql` | Cria as tabelas, as categorias e a sequência dos números de conta. Se as tabelas já existem, não faz nada |
| 03 | `app\banco\sql\03_procedures_internas.sql` | Rotinas internas: CPF fictício, auditoria, lançamento e abertura de conta com histórico |
| 04 | `app\banco\sql\04_procedures_acesso.sql` | Cadastro, entrada, bloqueio de senha, sessões, desafios, passkeys e códigos de recuperação |
| 05 | `app\banco\sql\05_procedures_banking.sql` | Conta, extrato, contatos e as duas etapas da transferência |
| 06 | `app\banco\sql\06_permissoes.sql` | Cria o papel `papel_api` e dá a ele só `EXECUTE` em `acesso` e `banco` |
| 07 | `app\banco\sql\07_dados_ficticios.sql` | Cria os três contatos fictícios. Pode rodar mais de uma vez |
| 08 | `app\banco\sql\08_validar_banco.sql` | Confere saldos, lançamentos, transferências e CPFs (somente leitura). O esperado é 0 em todas as linhas |
| - | `app\banco\criar_banco.ps1` | Roda os scripts SQL em ordem |
| - | `app\banco\testes\testar_banco.ps1` | Cria o banco `vereda_app_teste`, roda os testes e o apaga |
| - | `app\banco\testes\testes.sql` | Os testes das regras. Roda só em banco com nome terminado em `_teste` |

Na API, em `app\api`:

| Arquivo | Função |
|---|---|
| `preparar.ps1` | Instala as bibliotecas e cria o `.env` com a chave aleatória |
| `.env.example` | Modelo do `.env`: porta, `ORIGEM`, conexão com o banco, `CHAVE_HMAC` e chave do captcha |
| `package.json` | Bibliotecas e os comandos `dev`, `start`, `tipos` e `testar` |
| `src\servidor.ts` | Lê a configuração, conecta no banco e sobe a API |
| `src\app.ts` | Monta o Fastify: cabeçalhos, limite de pedidos, conferência do `Origin` e tratamento de erros |
| `src\config.ts` | Lê e confere o `.env`, inclusive as regras de produção |
| `src\banco.ts` | Chama as procedures como `usuario_api` |
| `src\rotas_acesso.ts` | Rotas de entrada, sessão e segurança da conta |
| `src\rotas_banking.ts` | Rotas de conta, extrato, contatos e transferência |
| `src\sessao.ts` | Cookie e sessão |
| `src\senhas.ts` | Conferência da senha com bloqueio |
| `src\segredos.ts` | Hash Argon2id, token, HMAC e códigos de recuperação |
| `src\passkeys.ts` | Desafios e conferência das passkeys |
| `src\captcha.ts` | Conferência do Turnstile |
| `src\erros.ts` | Erros da API e tradução dos erros do banco |
| `src\validacao.ts` | Formato dos dados de entrada |
| `src\aparelho.ts` | Nome do aparelho exibido na lista de sessões |
| `testes\testar_api.ps1` | Cria o banco `vereda_app_teste_api`, roda os testes e o apaga |
| `testes\api.test.ts` | Os testes da API |
| `testes\autenticador.ts` | Simula uma passkey nos testes |

Nas telas, em `app\web`:

| Arquivo | Função |
|---|---|
| `package.json` | Bibliotecas e os comandos `dev`, `build` e `tipos` |
| `vite.config.ts` | Porta 5173 e repasse de `/api` para a porta 3001 |
| `index.html` | Página que carrega o app |
| `src\main.tsx` | Ponto de entrada do React |
| `src\App.tsx` | Rotas e proteção das páginas que exigem sessão |
| `src\api.ts` | Chamada à API, erros e tipos das respostas |
| `src\sessao.tsx` | Sessão, códigos na memória, queda por 10 minutos sem uso e busca de dados |
| `src\passkeys.ts` | Ativar, entrar e confirmar transferência com biometria |
| `src\captcha.tsx` | Turnstile da Cloudflare |
| `src\componentes.tsx` | Botão, campo, janela, menu do topo e códigos de recuperação |
| `src\formato.ts` | Dinheiro e datas em pt-BR, no horário de Brasília |
| `src\estilo.css` | Identidade visual, tema claro e escuro e as três faixas de largura |
| `src\paginas\*.tsx` | Uma tela por arquivo, como na tabela de telas |
