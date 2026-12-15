# Internet banking Vereda

**[Abrir a demonstração](https://dixel9.github.io/vereda-banking/)**

Internet banking de um banco **fictício**, a Vereda. A ideia é um único app web responsivo, feito em React e TypeScript, com uma API em Node e TypeScript e dados no SQL Server. O foco é a segurança de acesso (senha, passkey, sessão, recuperação) e a transferência entre contas.

**Projeto de estudos. O banco não existe e não há dados reais.** Os e-mails usam o domínio reservado `example.com`, os CPFs são gerados com dígito errado de propósito e o dinheiro é inventado.

## Situação

| Parte | Situação |
|---|---|
| Banco (SQL Server) | Pronto |
| API (Node + TypeScript) | Pronta |
| Telas em React | Prontas |
| Demonstração na internet | Só as telas, com uma API simulada no navegador |

Banco, API e telas existem. O app completo roda no próprio PC, com o SQL Server local. Na internet fica só a [demonstração](docs/publicacao.md): as mesmas telas, sem servidor, sem banco e sem cadastro. Os dados somem ao recarregar a página.

## Visão geral

```mermaid
flowchart TB
    aparelho["Windows Hello<br/>digital, rosto ou PIN"]
    turnstile["Cloudflare Turnstile<br/>captcha"]

    subgraph pc["Computador"]
        telas["Telas<br/>React e TypeScript<br/>localhost:5173"]
        api["API<br/>Node, Fastify e TypeScript<br/>localhost:3001"]
        subgraph sql["SQL Server: banco vereda_app"]
            proc["Procedures<br/>acesso e banco"]
            tab[("Tabelas")]
        end
    end

    aparelho <-->|WebAuthn| telas
    telas -->|"/api, com cookie de sessão"| api
    telas -->|mostra o captcha| turnstile
    api -->|confere a resposta| turnstile
    api -->|só EXECUTE| proc
    proc --> tab
```

## Documentação

| Página | O que tem |
|---|---|
| [Arquitetura](docs/arquitetura.md) | Diagramas das peças, das tabelas, das permissões, da entrada com biometria e da transferência |
| [Dicionário de dados](docs/dicionario_de_dados.md) | Tabelas, colunas, procedures e erros do banco |
| [Como executar](docs/como_executar.md) | Criar o banco, subir a API, abrir o app, testes e lista dos arquivos |
| [API e telas](docs/api_e_telas.md) | Todas as rotas e telas |
| [Decisões e limites](docs/decisoes.md) | Regras de segurança e o que fica de fora |
| [Publicação](docs/publicacao.md) | A demonstração no GitHub Pages e a referência da tentativa no Azure |

## Como começar

Precisa de Windows, SQL Server 2025 Developer, PowerShell 7, `sqlcmd`, ODBC Driver 18 e Node.js 26. Na pasta do projeto:

```powershell
pwsh -File app\banco\criar_banco.ps1
pwsh -File app\api\preparar.ps1
npm --prefix app\web ci
```

Suba a API em um terminal:

```powershell
npm --prefix app\api run dev
```

Suba as telas em outro e abra `http://localhost:5173`:

```powershell
npm --prefix app\web run dev
```

## Modelo

Quatro schemas: `acesso`, `banco`, `auditoria` e `interno`. Todas as datas são gravadas em UTC.

| Tabela | Uma linha é |
|---|---|
| `acesso.usuario` | Uma pessoa: cliente, conta de demonstração ou contato fictício. Guarda o CPF fictício e, só para o cliente, o hash da senha |
| `acesso.passkey` | Um aparelho cadastrado de um usuário, com a chave pública e o contador |
| `acesso.sessao` | Uma sessão aberta, identificada pelo hash do token |
| `acesso.falha_entrada` | A contagem de senhas erradas de um e-mail (pelo hash dele), exista conta ou não |
| `acesso.codigo_recuperacao` | Um código de recuperação, guardado só como hash. Cada usuário tem 8 |
| `acesso.desafio` | Um número aleatório que o aparelho assina com a passkey. Vale uma vez |
| `banco.conta` | A conta de um usuário (uma por usuário), com saldo e limite por transferência |
| `banco.categoria` | Uma categoria de lançamento: Entradas, Moradia, Mercado, Saúde, Assinaturas, Lazer e Pix enviado |
| `banco.transferencia` | Um pedido de transferência entre duas contas, pendente, concluída ou expirada |
| `banco.lancamento` | Uma mudança de saldo em uma conta, com o saldo que ficou depois. Entrada é positiva e saída é negativa |
| `auditoria.evento` | Algo que aconteceu com um usuário, como entrada, troca de senha ou transferência confirmada |

O schema `interno` não tem tabelas de dados: guarda as rotinas que só outras procedures chamam (como `interno.usp_lancar`, o único lugar que muda saldo) e a sequência dos números de conta.

Cada conta nova nasce com um histórico de 45 dias (16 lançamentos) e saldo de R$ 4.286,40, para as telas não nascerem vazias. Cada visitante da demonstração recebe uma conta própria, para um não mexer no saldo do outro. O script 07 cria três contatos fictícios (Lívia Prado, Rafael Nunes e Téo Martins) que recebem transferências e não entram no site.
