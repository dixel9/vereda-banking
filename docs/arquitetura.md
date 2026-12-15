# Arquitetura

Como o internet banking é montado e o que acontece em cada operação. Os diagramas são escritos em Mermaid, e o GitHub os desenha na própria página.

1. [Visão geral](#visão-geral)
2. [Modelo de dados](#modelo-de-dados)
3. [Quem pode o quê no banco](#quem-pode-o-quê-no-banco)
4. [Entrada com biometria](#entrada-com-biometria)
5. [Uma transferência](#uma-transferência)
6. [Situações de uma transferência](#situações-de-uma-transferência)
7. [Relação com o DW de CRM](#relação-com-o-dw-de-crm)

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

A biometria nunca sai do aparelho. O servidor recebe só uma assinatura e a confere com a chave pública guardada em `acesso.passkey`.

## Modelo de dados

O diagrama mostra as chaves e as principais colunas. A lista completa está no [dicionário de dados](dicionario_de_dados.md).

```mermaid
erDiagram
    usuario ||--o| conta : "tem"
    usuario ||--o{ passkey : "cadastra"
    usuario ||--o{ sessao : "abre"
    usuario ||--o{ codigo_recuperacao : "recebe"
    usuario |o--o{ desafio : "assina"
    usuario |o--o{ evento : "gera"
    conta ||--o{ transferencia : "envia"
    conta ||--o{ transferencia : "recebe"
    conta ||--o{ lancamento : "tem"
    categoria ||--o{ lancamento : "classifica"
    transferencia |o--o{ lancamento : "gera"
    transferencia |o--o{ desafio : "exige"

    usuario {
        int id_usuario PK
        varchar tipo
        nvarchar nome
        nvarchar email UK
        varchar senha_hash
    }
    passkey {
        int id_passkey PK
        int id_usuario FK
        varbinary credencial UK
        varbinary chave_publica
        bigint contador
    }
    sessao {
        int id_sessao PK
        int id_usuario FK
        binary token_hash UK
        varchar metodo
        datetime2 expira_em
    }
    codigo_recuperacao {
        int id_codigo PK
        int id_usuario FK
        binary codigo_hash
        datetime2 usado_em
    }
    desafio {
        uniqueidentifier id_desafio PK
        int id_usuario FK
        bigint id_transferencia FK
        varchar finalidade
        datetime2 usado_em
    }
    conta {
        int id_conta PK
        int id_usuario FK
        varchar numero UK
        decimal saldo
        decimal limite_transferencia
    }
    transferencia {
        bigint id_transferencia PK
        int id_conta_origem FK
        int id_conta_destino FK
        decimal valor
        varchar situacao
        uniqueidentifier chave_idempotencia
    }
    lancamento {
        bigint id_lancamento PK
        int id_conta FK
        tinyint id_categoria FK
        bigint id_transferencia FK
        decimal valor
        decimal saldo_apos
    }
    categoria {
        tinyint id_categoria PK
        nvarchar nome
    }
    evento {
        bigint id_evento PK
        int id_usuario FK
        varchar evento
        datetime2 ocorrido_em
    }
    falha_entrada {
        binary email_hash PK
        tinyint falhas
        datetime2 bloqueado_ate
    }
```

`falha_entrada` não se liga a ninguém de propósito: ela conta senhas erradas pelo hash do e-mail, exista conta ou não. Assim o bloqueio não revela quem tem conta.

## Quem pode o quê no banco

```mermaid
flowchart LR
    api["API<br/>usuario_api"]
    subgraph liberado["papel_api: só EXECUTE"]
        acesso["Procedures<br/>acesso"]
        banco["Procedures<br/>banco"]
    end
    subgraph fechado["Sem acesso direto"]
        interno["Rotinas<br/>interno"]
        tabelas[("Tabelas")]
    end
    api --> acesso
    api --> banco
    acesso --> interno
    banco --> interno
    acesso --> tabelas
    banco --> tabelas
    interno --> tabelas
    api -.-x|recusado| interno
    api -.-x|recusado| tabelas
```

Só `interno.usp_lancar` muda saldo. Ela grava o saldo e o lançamento juntos.

## Entrada com biometria

```mermaid
sequenceDiagram
    actor P as Pessoa
    participant T as Telas
    participant A as API
    participant B as SQL Server

    P->>T: Toca em entrar com biometria
    T->>A: Pede um desafio
    A->>B: usp_criar_desafio (vale 5 minutos)
    B-->>A: Id do desafio
    A-->>T: Desafio
    T->>P: Pede digital, rosto ou PIN
    P-->>T: O aparelho assina o desafio
    T->>A: Envia a assinatura
    A->>B: usp_consumir_desafio
    B-->>A: Valor do desafio, uma única vez
    A->>B: usp_obter_passkey
    B-->>A: Chave pública
    Note over A: Confere a assinatura, o endereço do site e o contador
    A->>B: usp_registrar_uso_passkey
    A->>B: usp_criar_sessao, só com o hash do token
    A-->>T: Cookie HttpOnly
    T->>P: Mostra a conta
```

## Uma transferência

São duas etapas. A primeira não move dinheiro.

```mermaid
sequenceDiagram
    actor P as Pessoa
    participant T as Telas
    participant A as API
    participant B as SQL Server

    P->>T: Informa a chave e o valor
    T->>A: Busca a chave
    A->>B: usp_buscar_chave
    B-->>T: Nome de quem recebe
    P->>T: Continua
    T->>A: Inicia, com a chave de idempotência
    A->>B: usp_iniciar_transferencia
    Note over B: Confere valor, destino, limite e saldo. Grava como pendente
    B-->>T: Resumo e prazo de 5 minutos
    P->>T: Confirma com biometria
    T->>A: Pede um desafio desta transferência
    A->>B: usp_criar_desafio
    B-->>T: Desafio
    P-->>T: O aparelho assina
    T->>A: Envia a assinatura
    A->>B: usp_consumir_desafio
    Note over A: Confere a assinatura
    A->>B: usp_confirmar_transferencia
    Note over B: Na mesma transação:<br/>trava as duas contas em ordem,<br/>confere o saldo de novo,<br/>lança a saída e a entrada
    B-->>T: Comprovante
```

Quem confirma por senha pula o desafio: a API confere a senha e chama a mesma procedure. A conta de demonstração, que não tem senha, confirma só com a sessão.

### As regras da transferência

1. **Iniciar** (`banco.usp_iniciar_transferencia`). Confere o valor, a chave do destino (o e-mail), o limite e o saldo, e registra o pedido como `pendente`. O prazo para confirmar é de 5 minutos.
2. **Confirmar** (`banco.usp_confirmar_transferencia`). Confere o método de confirmação, trava as contas, confere o saldo de novo, grava o código do comprovante (`VRD-xxxx-xxxx`) e lança uma saída na origem e uma entrada no destino, na mesma transação.

Os pontos que importam:

- **Idempotência.** O navegador envia uma chave a cada pedido. Repetir o pedido com a mesma chave não cria outra transferência. Se a chave voltar com outro valor ou outro destino, o banco recusa (erro 52008). Confirmar duas vezes devolve o mesmo comprovante e não cobra de novo.
- **Prazo de 5 minutos.** Se a confirmação chegar depois, a transferência fica `expirada` e é recusada (erro 52006).
- **Método de confirmação.** `passkey` exige o desafio desta transferência, já usado nos últimos 2 minutos. `senha` vale para cliente. `sessao` vale só para conta de demonstração, que não tem senha.
- **Trava na mesma ordem.** As duas contas são travadas da menor para a maior, nunca da origem para o destino. Assim duas transferências cruzadas não se bloqueiam uma à outra.
- **Saldo conferido de novo.** O saldo pode cair entre iniciar e confirmar. A confirmação confere com a conta travada.
- **Limite de R$ 1.000,00 por transferência**, conferido nas duas etapas.

Os erros têm número fixo (51001 a 51005 no acesso, 52001 a 52009 no banco), listados no começo dos scripts 04 e 05, para a API traduzir em mensagem.

## Situações de uma transferência

```mermaid
stateDiagram-v2
    [*] --> pendente: iniciar
    pendente --> concluida: confirmar dentro de 5 minutos
    pendente --> expirada: tentar confirmar depois do prazo
    concluida --> concluida: confirmar de novo devolve o mesmo comprovante
    expirada --> [*]
    concluida --> [*]
```

Nenhuma rotina agendada expira as transferências. A pendente com prazo vencido só muda para `expirada` quando alguém tenta confirmar.

## Relação com o DW de CRM

A Vereda tem dois projetos. Eles usam a mesma marca fictícia e o mesmo SQL Server, mas **não trocam dados**.

```mermaid
flowchart TB
    subgraph op["Internet banking: operação"]
        direction LR
        telas["Telas React"] --> api["API Node"] --> app[("vereda_app<br/>tabelas normalizadas")]
    end
    subgraph an["DW de CRM: análise"]
        direction LR
        crm["CRM simulado<br/>ou API estática"] --> carga["Cargas<br/>stg e trt"] --> dw[("dw_crm<br/>modelo estrela")] --> painel["Painel web"]
    end
    op ~~~ an
```

| | Internet banking | DW de CRM |
|---|---|---|
| Para que serve | Registrar operações, uma de cada vez | Analisar muitos registros de uma vez |
| Banco | `vereda_app` | `dw_crm` |
| Modelo | Normalizado, com regras nas procedures | Estrela, com histórico de clientes |
| Os dados mudam | A cada clique, em transações curtas | A cada carga, em lotes |
| Pessoas | Contas criadas no app | Clientes gerados por script |

Não há chave em comum entre os clientes dos dois bancos.
