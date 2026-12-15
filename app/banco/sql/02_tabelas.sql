/*
  02 - Schemas e tabelas.
  Se as tabelas já existem, o script não faz nada: nenhum dado é apagado.
  Todas as datas são gravadas em UTC.

  acesso    = usuários, passkeys, sessões e recuperação
  banco     = contas, transferências e lançamentos
  auditoria = registro do que aconteceu
  interno   = rotinas usadas só por outras procedures; a API não tem acesso
*/
USE [$(banco)];
GO

IF SCHEMA_ID(N'acesso')    IS NULL EXEC (N'CREATE SCHEMA acesso');
IF SCHEMA_ID(N'banco')     IS NULL EXEC (N'CREATE SCHEMA banco');
IF SCHEMA_ID(N'auditoria') IS NULL EXEC (N'CREATE SCHEMA auditoria');
IF SCHEMA_ID(N'interno')   IS NULL EXEC (N'CREATE SCHEMA interno');
GO

IF OBJECT_ID(N'acesso.usuario') IS NOT NULL
BEGIN
    PRINT 'As tabelas já existem. Nada foi alterado.';
    SET NOEXEC ON;
END;
GO

CREATE TABLE acesso.usuario
(
    id_usuario        int              NOT NULL IDENTITY CONSTRAINT pk_usuario PRIMARY KEY,
    -- Identificador enviado ao navegador no WebAuthn. Não revela nada sobre a pessoa.
    id_publico        uniqueidentifier NOT NULL CONSTRAINT df_usuario_publico DEFAULT NEWID() CONSTRAINT uq_usuario_publico UNIQUE,
    tipo              varchar(15)      NOT NULL CONSTRAINT ck_usuario_tipo CHECK (tipo IN ('cliente', 'demonstracao', 'contato')),
    nome              nvarchar(100)    NOT NULL CONSTRAINT ck_usuario_nome CHECK (LEN(TRIM(nome)) >= 2),
    email             nvarchar(254)    NOT NULL CONSTRAINT uq_usuario_email UNIQUE,
    -- Gerado com dígito verificador errado, para nunca ser o CPF de alguém
    cpf_ficticio      char(11)         NOT NULL CONSTRAINT uq_usuario_cpf UNIQUE,
    -- Exige o prefixo do Argon2id, para uma senha em texto não ser gravada por engano
    senha_hash        varchar(255)     NULL CONSTRAINT ck_usuario_senha CHECK (senha_hash LIKE '$argon2id$%'),
    senha_alterada_em datetime2(3)     NULL,
    criado_em         datetime2(3)     NOT NULL CONSTRAINT df_usuario_criado DEFAULT SYSUTCDATETIME(),
    -- Só o cliente tem senha. Contas de demonstração e contatos não entram por senha.
    CONSTRAINT ck_usuario_senha_tipo CHECK ((tipo = 'cliente' AND senha_hash IS NOT NULL) OR (tipo <> 'cliente' AND senha_hash IS NULL))
);

-- Chave pública de cada aparelho. A biometria nunca chega ao servidor.
CREATE TABLE acesso.passkey
(
    id_passkey    int             NOT NULL IDENTITY CONSTRAINT pk_passkey PRIMARY KEY,
    id_usuario    int             NOT NULL CONSTRAINT fk_passkey_usuario REFERENCES acesso.usuario (id_usuario),
    credencial    varbinary(1023) NOT NULL CONSTRAINT uq_passkey_credencial UNIQUE NONCLUSTERED,
    chave_publica varbinary(1024) NOT NULL,
    contador      bigint          NOT NULL CONSTRAINT ck_passkey_contador CHECK (contador >= 0),
    transportes   varchar(100)    NULL,
    sincronizada  bit             NOT NULL,
    apelido       nvarchar(60)    NOT NULL,
    criada_em     datetime2(3)    NOT NULL CONSTRAINT df_passkey_criada DEFAULT SYSUTCDATETIME(),
    ultimo_uso_em datetime2(3)    NULL,
    INDEX ix_passkey_usuario (id_usuario)
);

-- Só o hash do token é gravado. Quem ler a tabela não consegue usar a sessão.
CREATE TABLE acesso.sessao
(
    id_sessao     int           NOT NULL IDENTITY CONSTRAINT pk_sessao PRIMARY KEY,
    id_usuario    int           NOT NULL CONSTRAINT fk_sessao_usuario REFERENCES acesso.usuario (id_usuario),
    token_hash    binary(32)    NOT NULL CONSTRAINT uq_sessao_token UNIQUE,
    metodo        varchar(15)   NOT NULL CONSTRAINT ck_sessao_metodo CHECK (metodo IN ('passkey', 'senha', 'codigo', 'cadastro', 'demonstracao')),
    aparelho      nvarchar(100) NOT NULL,
    criada_em     datetime2(3)  NOT NULL CONSTRAINT df_sessao_criada DEFAULT SYSUTCDATETIME(),
    ultimo_uso_em datetime2(3)  NOT NULL CONSTRAINT df_sessao_uso DEFAULT SYSUTCDATETIME(),
    expira_em     datetime2(3)  NOT NULL,
    encerrada_em  datetime2(3)  NULL,
    INDEX ix_sessao_usuario (id_usuario, encerrada_em)
);

-- Conta as senhas erradas por e-mail, exista ele ou não. Assim o bloqueio não revela quem tem conta.
CREATE TABLE acesso.falha_entrada
(
    email_hash      binary(32)   NOT NULL CONSTRAINT pk_falha_entrada PRIMARY KEY,
    falhas          tinyint      NOT NULL,
    ultima_falha_em datetime2(3) NOT NULL,
    bloqueado_ate   datetime2(3) NULL
);

CREATE TABLE acesso.codigo_recuperacao
(
    id_codigo   int          NOT NULL IDENTITY CONSTRAINT pk_codigo_recuperacao PRIMARY KEY,
    id_usuario  int          NOT NULL CONSTRAINT fk_codigo_usuario REFERENCES acesso.usuario (id_usuario),
    codigo_hash binary(32)   NOT NULL,
    criado_em   datetime2(3) NOT NULL CONSTRAINT df_codigo_criado DEFAULT SYSUTCDATETIME(),
    usado_em    datetime2(3) NULL,
    CONSTRAINT uq_codigo_usuario UNIQUE (id_usuario, codigo_hash)
);

CREATE TABLE banco.conta
(
    id_conta             int            NOT NULL IDENTITY CONSTRAINT pk_conta PRIMARY KEY,
    id_usuario           int            NOT NULL CONSTRAINT fk_conta_usuario REFERENCES acesso.usuario (id_usuario) CONSTRAINT uq_conta_usuario UNIQUE,
    agencia              char(4)        NOT NULL CONSTRAINT df_conta_agencia DEFAULT '0001',
    numero               varchar(12)    NOT NULL CONSTRAINT uq_conta_numero UNIQUE,
    saldo                decimal(15, 2) NOT NULL CONSTRAINT df_conta_saldo DEFAULT 0 CONSTRAINT ck_conta_saldo CHECK (saldo >= 0),
    limite_transferencia decimal(15, 2) NOT NULL CONSTRAINT df_conta_limite DEFAULT 1000 CONSTRAINT ck_conta_limite CHECK (limite_transferencia > 0),
    aberta_em            datetime2(3)   NOT NULL CONSTRAINT df_conta_aberta DEFAULT SYSUTCDATETIME()
);

CREATE TABLE banco.categoria
(
    id_categoria tinyint      NOT NULL CONSTRAINT pk_categoria PRIMARY KEY,
    nome         nvarchar(30) NOT NULL CONSTRAINT uq_categoria_nome UNIQUE
);

INSERT INTO banco.categoria (id_categoria, nome)
VALUES (1, N'Entradas'), (2, N'Moradia'), (3, N'Mercado'), (4, N'Saúde'), (5, N'Assinaturas'), (6, N'Lazer'), (7, N'Pix enviado');

CREATE TABLE banco.transferencia
(
    id_transferencia   bigint           NOT NULL IDENTITY CONSTRAINT pk_transferencia PRIMARY KEY,
    id_publico         uniqueidentifier NOT NULL CONSTRAINT df_transferencia_publico DEFAULT NEWID() CONSTRAINT uq_transferencia_publico UNIQUE,
    id_conta_origem    int              NOT NULL CONSTRAINT fk_transferencia_origem  REFERENCES banco.conta (id_conta),
    id_conta_destino   int              NOT NULL CONSTRAINT fk_transferencia_destino REFERENCES banco.conta (id_conta),
    valor              decimal(15, 2)   NOT NULL CONSTRAINT ck_transferencia_valor CHECK (valor > 0),
    mensagem           nvarchar(140)    NULL,
    situacao           varchar(10)      NOT NULL CONSTRAINT df_transferencia_situacao DEFAULT 'pendente'
                       CONSTRAINT ck_transferencia_situacao CHECK (situacao IN ('pendente', 'concluida', 'expirada')),
    metodo_confirmacao varchar(10)      NULL CONSTRAINT ck_transferencia_metodo CHECK (metodo_confirmacao IN ('passkey', 'senha', 'sessao')),
    codigo             char(13)         NULL,
    -- Enviada pelo navegador. Repetir o pedido com a mesma chave não cria outra transferência.
    chave_idempotencia uniqueidentifier NOT NULL,
    criada_em          datetime2(3)     NOT NULL CONSTRAINT df_transferencia_criada DEFAULT SYSUTCDATETIME(),
    expira_em          datetime2(3)     NOT NULL,
    concluida_em       datetime2(3)     NULL,
    CONSTRAINT uq_transferencia_idempotencia UNIQUE (id_conta_origem, chave_idempotencia),
    CONSTRAINT ck_transferencia_contas CHECK (id_conta_origem <> id_conta_destino),
    CONSTRAINT ck_transferencia_conclusao CHECK
    (
        (situacao = 'concluida' AND concluida_em IS NOT NULL AND metodo_confirmacao IS NOT NULL AND codigo IS NOT NULL)
        OR (situacao <> 'concluida' AND concluida_em IS NULL AND metodo_confirmacao IS NULL AND codigo IS NULL)
    )
);

CREATE UNIQUE INDEX uq_transferencia_codigo ON banco.transferencia (codigo) WHERE codigo IS NOT NULL;

-- Cada linha muda o saldo e guarda como ele ficou. Lançamento não é alterado nem apagado.
CREATE TABLE banco.lancamento
(
    id_lancamento    bigint         NOT NULL IDENTITY CONSTRAINT pk_lancamento PRIMARY KEY,
    id_conta         int            NOT NULL CONSTRAINT fk_lancamento_conta REFERENCES banco.conta (id_conta),
    id_categoria     tinyint        NOT NULL CONSTRAINT fk_lancamento_categoria REFERENCES banco.categoria (id_categoria),
    id_transferencia bigint         NULL CONSTRAINT fk_lancamento_transferencia REFERENCES banco.transferencia (id_transferencia),
    tipo             varchar(15)    NOT NULL CONSTRAINT ck_lancamento_tipo
                     CHECK (tipo IN ('saldo_inicial', 'salario', 'compra', 'pagamento', 'pix_enviado', 'pix_recebido')),
    descricao        nvarchar(100)  NOT NULL,
    valor            decimal(15, 2) NOT NULL,
    saldo_apos       decimal(15, 2) NOT NULL CONSTRAINT ck_lancamento_saldo CHECK (saldo_apos >= 0),
    ocorrido_em      datetime2(3)   NOT NULL,
    -- Entrada é positiva e saída é negativa
    CONSTRAINT ck_lancamento_sinal CHECK
    (
        (tipo IN ('saldo_inicial', 'salario', 'pix_recebido') AND valor > 0)
        OR (tipo IN ('compra', 'pagamento', 'pix_enviado') AND valor < 0)
    ),
    INDEX ix_lancamento_extrato (id_conta, ocorrido_em) INCLUDE (valor, saldo_apos, tipo, id_categoria)
);

-- Uma transferência lança uma vez em cada conta
CREATE UNIQUE INDEX uq_lancamento_transferencia ON banco.lancamento (id_transferencia, id_conta) WHERE id_transferencia IS NOT NULL;

-- Número aleatório que o aparelho assina com a passkey. Vale uma vez e por poucos minutos.
CREATE TABLE acesso.desafio
(
    id_desafio       uniqueidentifier NOT NULL CONSTRAINT df_desafio_id DEFAULT NEWID() CONSTRAINT pk_desafio PRIMARY KEY NONCLUSTERED,
    valor            varbinary(64)    NOT NULL CONSTRAINT ck_desafio_valor CHECK (DATALENGTH(valor) >= 16),
    finalidade       varchar(15)      NOT NULL CONSTRAINT ck_desafio_finalidade CHECK (finalidade IN ('cadastro', 'entrada', 'transferencia')),
    id_usuario       int              NULL CONSTRAINT fk_desafio_usuario REFERENCES acesso.usuario (id_usuario),
    id_transferencia bigint           NULL CONSTRAINT fk_desafio_transferencia REFERENCES banco.transferencia (id_transferencia),
    criado_em        datetime2(3)     NOT NULL CONSTRAINT df_desafio_criado DEFAULT SYSUTCDATETIME(),
    expira_em        datetime2(3)     NOT NULL,
    usado_em         datetime2(3)     NULL,
    -- Na transferência, o desafio fica preso a ela: a assinatura não serve para outra
    CONSTRAINT ck_desafio_vinculo CHECK
    (
        (finalidade = 'entrada' AND id_transferencia IS NULL)
        OR (finalidade = 'cadastro' AND id_usuario IS NOT NULL AND id_transferencia IS NULL)
        OR (finalidade = 'transferencia' AND id_usuario IS NOT NULL AND id_transferencia IS NOT NULL)
    ),
    INDEX ix_desafio_criado CLUSTERED (criado_em)
);

-- Não guarda IP, senha, token nem código
CREATE TABLE auditoria.evento
(
    id_evento   bigint        NOT NULL IDENTITY CONSTRAINT pk_evento PRIMARY KEY,
    id_usuario  int           NULL CONSTRAINT fk_evento_usuario REFERENCES acesso.usuario (id_usuario),
    evento      varchar(40)   NOT NULL,
    detalhe     nvarchar(200) NULL,
    ocorrido_em datetime2(3)  NOT NULL CONSTRAINT df_evento_ocorrido DEFAULT SYSUTCDATETIME(),
    INDEX ix_evento_usuario (id_usuario, ocorrido_em DESC)
);

CREATE SEQUENCE interno.numero_conta AS int START WITH 30951 INCREMENT BY 1;
GO

SET NOEXEC OFF;
GO
