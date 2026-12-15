# API e telas

## Rotas

Valores em dinheiro vão e voltam em centavos, sempre inteiros. Erros vêm como `{ codigo, mensagem }`; erros de validação trazem também a lista `campos`.

| Método e caminho | O que faz | Sessão |
|---|---|---|
| `GET /api/saude` | Diz se a API está no ar | Não |
| `POST /api/cadastro` | Cria um cliente e abre a sessão. Exige captcha | Não |
| `POST /api/demonstracao` | Cria uma conta de demonstração e abre a sessão. Exige captcha | Não |
| `POST /api/entrada/senha` | Entra com e-mail e senha | Não |
| `POST /api/entrada/passkey/opcoes` | Cria o desafio da entrada com passkey | Não |
| `POST /api/entrada/passkey` | Entra com a assinatura da passkey | Não |
| `POST /api/recuperacao` | Entra com e-mail e código de recuperação. Exige captcha | Não |
| `GET /api/sessao` | Mostra quem está na sessão | Sim |
| `DELETE /api/sessao` | Encerra a sessão atual | Sim |
| `GET /api/sessoes` | Lista as sessões abertas | Sim |
| `DELETE /api/sessoes/:id` | Encerra uma sessão | Sim |
| `POST /api/sessoes/encerrar-outras` | Encerra todas, menos a atual | Sim |
| `GET /api/seguranca` | Mostra data da senha, códigos restantes, passkeys e atividade recente | Sim |
| `PUT /api/senha` | Troca a senha | Sim |
| `POST /api/codigos` | Gera 8 códigos novos e invalida os antigos | Sim, com entrada de até 15 min |
| `GET /api/passkeys` | Lista as passkeys | Sim |
| `POST /api/passkeys/opcoes` | Cria o desafio de cadastro de passkey | Sim, com entrada de até 15 min |
| `POST /api/passkeys` | Cadastra uma passkey | Sim, com entrada de até 15 min |
| `DELETE /api/passkeys/:id` | Remove uma passkey | Sim, com entrada de até 15 min |
| `GET /api/conta` | Mostra agência, número, saldo e limite por transferência | Sim |
| `GET /api/extrato` | Extrato por período (`inicio`, `fim`, até um ano; `tipo` opcional) | Sim |
| `GET /api/contatos` | Lista os contatos | Sim |
| `POST /api/chaves/buscar` | Busca uma chave Pix (o e-mail) e devolve nome e conta | Sim |
| `POST /api/transferencias` | Inicia uma transferência (etapa 1) | Sim |
| `POST /api/transferencias/:id/passkey/opcoes` | Cria o desafio da transferência | Sim |
| `POST /api/transferencias/:id/confirmar` | Confirma por `passkey`, `senha` ou `sessao` (etapa 2) | Sim |
| `GET /api/transferencias/:id` | Mostra o comprovante | Sim |

`PUT /api/senha` e `POST /api/codigos` valem só para cliente. Quem entrou por código de recuperação troca a senha sem informar a atual, mas precisa de entrada de até 15 minutos.

## Telas

As telas ficam em `app\web`. Qualquer endereço que não existe leva ao início, e as telas que mostram dados da conta mandam para `/entrar` quem está sem sessão.

| Caminho | Tela | O que faz |
|---|---|---|
| `/entrar` | Entrar | Entra com biometria, com e-mail e senha ou na conta de demonstração (com captcha) |
| `/cadastro` | Criar conta | Passo 1 de 2: cria a conta fictícia, com captcha, e gera os códigos de recuperação |
| `/ativar` | Ativar biometria | Passo 2 de 2: cadastra a passkey do aparelho e mostra os códigos de recuperação. Só para cliente |
| `/recuperar` | Perdi o acesso | Entra com e-mail e código de recuperação (com captcha) e pede uma senha nova |
| `/` | Início | Saldo, entradas e saídas do mês, últimos lançamentos, saídas por categoria e botão para ocultar o saldo |
| `/extrato` | Extrato | Extrato dos últimos 12 meses, com filtro por tipo e download em CSV |
| `/transferir` | Transferir | Busca a chave de quem recebe, mostra o nome e confirma com biometria, senha ou, na demonstração, sem nada |
| `/comprovante/:id` | Comprovante | Mostra o comprovante da transferência e copia o texto |
| `/seguranca` | Segurança | Aparelhos com biometria, sessões abertas, códigos de recuperação, troca de senha e atividade recente |

Até 599 px, o menu fica embaixo e o extrato vira uma lista por dia. De 600 a 1023 px, o menu vai para o topo e o extrato vira tabela. Com 1024 px ou mais, as páginas usam duas colunas. O tema claro ou escuro segue o do sistema.
