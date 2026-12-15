# Dicionário de dados

Banco fictício, feito para estudos. Todas as datas são gravadas em UTC.

## Schemas

| Schema | Conteúdo |
|---|---|
| `acesso` | Usuários, passkeys, sessões, desafios, bloqueio de senha e códigos de recuperação. |
| `banco` | Contas, categorias, transferências e lançamentos. |
| `auditoria` | Registro do que aconteceu. |
| `interno` | Rotinas e a sequência usadas só por outras procedures. A API não tem acesso. |

## Tabelas

### acesso.usuario

Cada linha é uma pessoa: cliente, conta de demonstração ou contato fictício.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_usuario | int identity | Não | PK. |
| id_publico | uniqueidentifier | Não | UNIQUE. Padrão `NEWID()`. Identificador enviado ao navegador no WebAuthn. |
| tipo | varchar(15) | Não | CHECK: `cliente`, `demonstracao`, `contato`. |
| nome | nvarchar(100) | Não | CHECK: pelo menos 2 caracteres após remover espaços das pontas. |
| email | nvarchar(254) | Não | UNIQUE. |
| cpf_ficticio | char(11) | Não | UNIQUE. Gerado com o último dígito verificador errado, para nunca ser um CPF real. |
| senha_hash | varchar(255) | Sim | CHECK: começa com `$argon2id$`. Hash da senha. |
| senha_alterada_em | datetime2(3) | Sim | Data da última definição ou troca da senha. |
| criado_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |

- Só o tipo `cliente` tem senha. Nos tipos `demonstracao` e `contato`, `senha_hash` é nulo.

### acesso.passkey

Cada linha é a chave pública de um aparelho de um usuário.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_passkey | int identity | Não | PK. |
| id_usuario | int | Não | FK para `acesso.usuario`. |
| credencial | varbinary(1023) | Não | UNIQUE. Identificador da credencial. |
| chave_publica | varbinary(1024) | Não | Chave pública do aparelho. |
| contador | bigint | Não | CHECK: maior ou igual a 0. Contador de assinaturas. |
| transportes | varchar(100) | Sim | Meios de conexão informados pelo aparelho. |
| sincronizada | bit | Não | Indica se a passkey é sincronizada. |
| apelido | nvarchar(60) | Não | Nome dado ao aparelho. |
| criada_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |
| ultimo_uso_em | datetime2(3) | Sim | Último uso. |

- Índice `ix_passkey_usuario` em `id_usuario`.
- Limite de 10 passkeys por usuário, aplicado por `acesso.usp_adicionar_passkey`.

### acesso.sessao

Cada linha é uma sessão de entrada.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_sessao | int identity | Não | PK. |
| id_usuario | int | Não | FK para `acesso.usuario`. |
| token_hash | binary(32) | Não | UNIQUE. Só o hash do token é gravado. |
| metodo | varchar(15) | Não | CHECK: `passkey`, `senha`, `codigo`, `cadastro`, `demonstracao`. |
| aparelho | nvarchar(100) | Não | Descrição do aparelho. |
| criada_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |
| ultimo_uso_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |
| expira_em | datetime2(3) | Não | Fim máximo da sessão. |
| encerrada_em | datetime2(3) | Sim | Preenchido quando a sessão é encerrada. |

- Índice `ix_sessao_usuario` em `(id_usuario, encerrada_em)`.
- A sessão vale por até 12 horas (`expira_em`) e deixa de valer após 10 minutos sem uso. As duas regras estão nas procedures.

### acesso.falha_entrada

Cada linha conta as senhas erradas de um e-mail, exista ele ou não.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| email_hash | binary(32) | Não | PK. Hash do e-mail. |
| falhas | tinyint | Não | Quantidade de falhas na contagem atual. |
| ultima_falha_em | datetime2(3) | Não | Data da última falha. |
| bloqueado_ate | datetime2(3) | Sim | Fim do bloqueio, quando há. |

- 5 falhas bloqueiam por 15 minutos. A contagem recomeça 15 minutos depois da última falha (`acesso.usp_registrar_falha`).

### acesso.codigo_recuperacao

Cada linha é um código de recuperação de um usuário.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_codigo | int identity | Não | PK. |
| id_usuario | int | Não | FK para `acesso.usuario`. |
| codigo_hash | binary(32) | Não | Hash do código. |
| criado_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |
| usado_em | datetime2(3) | Sim | Preenchido quando o código é usado. |

- UNIQUE em `(id_usuario, codigo_hash)`.
- Cada usuário tem 8 códigos. Gerar novos apaga os antigos (`acesso.usp_trocar_codigos`).

### acesso.desafio

Cada linha é um número aleatório que o aparelho assina com a passkey.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_desafio | uniqueidentifier | Não | PK (não clusterizada). Padrão `NEWID()`. |
| valor | varbinary(64) | Não | CHECK: pelo menos 16 bytes. |
| finalidade | varchar(15) | Não | CHECK: `cadastro`, `entrada`, `transferencia`. |
| id_usuario | int | Sim | FK para `acesso.usuario`. |
| id_transferencia | bigint | Sim | FK para `banco.transferencia`. |
| criado_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |
| expira_em | datetime2(3) | Não | Criado com 5 minutos de validade. |
| usado_em | datetime2(3) | Sim | Preenchido quando o desafio é consumido. |

- Índice clusterizado `ix_desafio_criado` em `criado_em`.
- Regra de vínculo por finalidade:
  - `entrada`: `id_transferencia` é nulo.
  - `cadastro`: `id_usuario` preenchido e `id_transferencia` nulo.
  - `transferencia`: `id_usuario` e `id_transferencia` preenchidos.

### auditoria.evento

Cada linha é um fato registrado sobre um usuário. Não guarda IP, senha, token nem código.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_evento | bigint identity | Não | PK. |
| id_usuario | int | Sim | FK para `acesso.usuario`. |
| evento | varchar(40) | Não | Nome do evento. |
| detalhe | nvarchar(200) | Sim | Complemento do evento. |
| ocorrido_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |

- Índice `ix_evento_usuario` em `(id_usuario, ocorrido_em DESC)`.

### banco.conta

Cada linha é a conta de um usuário.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_conta | int identity | Não | PK. |
| id_usuario | int | Não | FK para `acesso.usuario`. UNIQUE: um usuário tem uma conta. |
| agencia | char(4) | Não | Padrão `'0001'`. |
| numero | varchar(12) | Não | UNIQUE. Número com dígito, no formato `NNNNN-D`. |
| saldo | decimal(15,2) | Não | Padrão 0. CHECK: maior ou igual a 0. |
| limite_transferencia | decimal(15,2) | Não | Padrão 1000. CHECK: maior que 0. Limite por transferência. |
| aberta_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |

- O saldo só muda por `interno.usp_lancar`, junto com o lançamento.

### banco.categoria

Cada linha é uma categoria de lançamento. A tabela é preenchida na criação com 7 valores.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_categoria | tinyint | Não | PK. Sem identity. |
| nome | nvarchar(30) | Não | UNIQUE. |

- Valores: 1 Entradas, 2 Moradia, 3 Mercado, 4 Saúde, 5 Assinaturas, 6 Lazer, 7 Pix enviado.

### banco.transferencia

Cada linha é um pedido de transferência entre duas contas, em duas etapas: iniciar e confirmar.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_transferencia | bigint identity | Não | PK. |
| id_publico | uniqueidentifier | Não | UNIQUE. Padrão `NEWID()`. Identificador usado fora do banco. |
| id_conta_origem | int | Não | FK para `banco.conta`. |
| id_conta_destino | int | Não | FK para `banco.conta`. |
| valor | decimal(15,2) | Não | CHECK: maior que 0. |
| mensagem | nvarchar(140) | Sim | Texto opcional. |
| situacao | varchar(10) | Não | Padrão `'pendente'`. CHECK: `pendente`, `concluida`, `expirada`. |
| metodo_confirmacao | varchar(10) | Sim | CHECK: `passkey`, `senha`, `sessao`. |
| codigo | char(13) | Sim | Código do comprovante, no formato `VRD-XXXX-XXXX`. |
| chave_idempotencia | uniqueidentifier | Não | Enviada pelo navegador. |
| criada_em | datetime2(3) | Não | Padrão `SYSUTCDATETIME()`. |
| expira_em | datetime2(3) | Não | Criada com 5 minutos de validade. |
| concluida_em | datetime2(3) | Sim | Preenchido na confirmação. |

- UNIQUE em `(id_conta_origem, chave_idempotencia)`: repetir o pedido com a mesma chave não cria outra transferência.
- CHECK `ck_transferencia_contas`: origem e destino são diferentes.
- CHECK `ck_transferencia_conclusao`: se `situacao = 'concluida'`, `concluida_em`, `metodo_confirmacao` e `codigo` são preenchidos. Nas outras situações, os três são nulos.
- Índice único filtrado `uq_transferencia_codigo` em `codigo`, onde `codigo IS NOT NULL`.

### banco.lancamento

Cada linha é uma entrada ou saída que mudou o saldo de uma conta. Guarda o saldo depois da mudança. Lançamento não é alterado nem apagado.

| Coluna | Tipo | Nulo | Descrição |
|---|---|---|---|
| id_lancamento | bigint identity | Não | PK. |
| id_conta | int | Não | FK para `banco.conta`. |
| id_categoria | tinyint | Não | FK para `banco.categoria`. |
| id_transferencia | bigint | Sim | FK para `banco.transferencia`. Preenchido nos lançamentos de Pix. |
| tipo | varchar(15) | Não | CHECK: `saldo_inicial`, `salario`, `compra`, `pagamento`, `pix_enviado`, `pix_recebido`. |
| descricao | nvarchar(100) | Não | Texto do lançamento. |
| valor | decimal(15,2) | Não | Positivo na entrada, negativo na saída. |
| saldo_apos | decimal(15,2) | Não | CHECK: maior ou igual a 0. Saldo da conta depois do lançamento. |
| ocorrido_em | datetime2(3) | Não | Data do lançamento. |

- CHECK `ck_lancamento_sinal`: `saldo_inicial`, `salario` e `pix_recebido` têm valor maior que 0. `compra`, `pagamento` e `pix_enviado` têm valor menor que 0.
- Índice `ix_lancamento_extrato` em `(id_conta, ocorrido_em)`, com `valor`, `saldo_apos`, `tipo` e `id_categoria` incluídas.
- Índice único filtrado `uq_lancamento_transferencia` em `(id_transferencia, id_conta)`, onde `id_transferencia IS NOT NULL`: uma transferência lança uma vez em cada conta.

## Sequência

`interno.numero_conta` (int, começa em 30951, passo 1) gera o número base das contas.

## Procedures e funções

A API só executa as procedures dos schemas `acesso` e `banco`. O papel `papel_api` tem EXECUTE nesses dois schemas e nenhuma permissão direta nas tabelas. Nada do schema `interno` é acessível a ela.

### acesso

| Nome | O que faz |
|---|---|
| usp_criar_usuario | Cria um cliente com CPF fictício, conta e histórico, e registra o evento. |
| usp_criar_demonstracao | Cria um usuário de demonstração com conta própria. |
| usp_obter_para_entrada | Devolve o id, o hash da senha e o fim do bloqueio, sempre com uma linha. |
| usp_registrar_falha | Conta uma senha errada e bloqueia por 15 minutos na quinta falha. |
| usp_limpar_falhas | Apaga a contagem de falhas de um e-mail. |
| usp_criar_sessao | Cria a sessão, com validade de 12 horas, e registra a entrada. |
| usp_validar_sessao | Confere a sessão, renova o último uso e devolve os dados do usuário. |
| usp_listar_sessoes | Lista as sessões ativas do usuário. |
| usp_encerrar_sessao | Encerra uma sessão do usuário. |
| usp_encerrar_outras_sessoes | Encerra todas as sessões do usuário, menos a atual. |
| usp_trocar_senha | Troca a senha e encerra as outras sessões. |
| usp_criar_desafio | Cria um desafio do WebAuthn, válido por 5 minutos. |
| usp_consumir_desafio | Marca o desafio como usado e devolve o valor, se ainda valer. |
| usp_adicionar_passkey | Grava uma passkey, até o limite de 10 por usuário. |
| usp_obter_passkey | Busca a passkey pela credencial. |
| usp_registrar_uso_passkey | Atualiza o contador e a data de último uso da passkey. |
| usp_listar_passkeys | Lista as passkeys do usuário. |
| usp_remover_passkey | Remove a passkey, exceto se for o único meio de entrada. |
| usp_trocar_codigos | Substitui os códigos de recuperação por 8 novos hashes. |
| usp_usar_codigo | Marca um código de recuperação como usado e devolve o id do usuário. |
| usp_obter_seguranca | Devolve a situação de segurança e os 20 últimos eventos do usuário. |

### banco

| Nome | O que faz |
|---|---|
| usp_obter_conta | Devolve agência, número, saldo e limite da conta do usuário. |
| usp_obter_extrato | Devolve resumo, lançamentos e saídas por categoria de um período. |
| usp_listar_contatos | Lista até 6 destinatários: quem já recebeu do usuário e os contatos fictícios. |
| usp_buscar_chave | Busca o nome e a conta de um destinatário pela chave (e-mail). |
| usp_iniciar_transferencia | Registra o pedido de transferência, sem mover dinheiro. |
| usp_obter_comprovante | Devolve o comprovante de uma transferência concluída, para origem ou destino. |
| usp_confirmar_transferencia | Confere o método de confirmação e move o dinheiro entre as contas. |

### interno

| Nome | O que faz |
|---|---|
| fn_digitos_cpf | Função. Calcula os dois dígitos verificadores de um CPF a partir de 9 números. |
| fn_inicio_dia_utc | Função. Converte o começo de um dia de Brasília para UTC. |
| usp_gerar_cpf_ficticio | Gera um CPF inválido e ainda não usado. |
| usp_registrar_evento | Grava uma linha em `auditoria.evento`. |
| usp_lancar | Muda o saldo e grava o lançamento. É o único lugar que muda saldo. Exige transação aberta. |
| usp_abrir_conta | Abre a conta com número e histórico de 16 lançamentos em 45 dias. Exige transação aberta. |

## Erros

A API traduz os erros 51xxx e 52xxx para o usuário. Os 59xxx indicam uso incorreto de rotina interna.

| Número | Mensagem | Procedure que levanta |
|---|---|---|
| 51001 | E-mail já cadastrado. | acesso.usp_criar_usuario |
| 51002 | Limite de 10 aparelhos atingido. | acesso.usp_adicionar_passkey |
| 51003 | Este é o único meio de entrada da conta. | acesso.usp_remover_passkey |
| 51004 | São necessários 8 códigos diferentes. | acesso.usp_trocar_codigos |
| 51005 | Este usuário não tem senha. | acesso.usp_trocar_senha |
| 52001 | Transferência não encontrada. | acesso.usp_criar_desafio, banco.usp_confirmar_transferencia |
| 52002 | Nenhuma conta com esta chave. | banco.usp_iniciar_transferencia |
| 52003 | Não dá para transferir para a própria conta. | banco.usp_iniciar_transferencia |
| 52004 | Valor acima do limite por transferência. | banco.usp_iniciar_transferencia, banco.usp_confirmar_transferencia |
| 52005 | Saldo insuficiente. | banco.usp_iniciar_transferencia, banco.usp_confirmar_transferencia |
| 52006 | O prazo para confirmar terminou. | banco.usp_iniciar_transferencia, banco.usp_confirmar_transferencia |
| 52007 | Confirmação inválida. | banco.usp_confirmar_transferencia |
| 52008 | Este pedido já foi usado com outros dados. | banco.usp_iniciar_transferencia |
| 52009 | Informe um valor maior que zero. | banco.usp_iniciar_transferencia |
| 59001 | `<procedure>` precisa de uma transação aberta. | interno.usp_lancar, interno.usp_abrir_conta |
| 59002 | Conta não encontrada ao lançar. | interno.usp_lancar |
