# Decisões e limites

## Segurança

- **Hash Argon2id exigido por `CHECK`.** A coluna `senha_hash` só aceita texto que começa com `$argon2id$`. Uma senha em texto puro é recusada pelo banco, mesmo que a API erre. O `CHECK` confere o prefixo, não a qualidade do hash.
- **A passkey guarda só a chave pública.** Quem ler a tabela não consegue entrar como o usuário. A biometria nunca chega ao servidor.
- **Token de sessão e código de recuperação só como hash.** Quem ler a tabela não consegue usar uma sessão nem um código.
- **Desafio de uso único, preso à transferência.** O desafio é marcado como usado e devolvido no mesmo comando, então dois pedidos iguais não passam juntos. Na transferência, ele fica ligado a ela (um `CHECK` garante o vínculo): a assinatura de uma não serve para outra. Vale 5 minutos.
- **Bloqueio de 5 senhas erradas por 15 minutos.** A contagem é feita pelo hash do e-mail, mesmo sem conta. Assim o bloqueio não revela quais e-mails têm conta. Insistir durante o bloqueio não aumenta o prazo, e a contagem recomeça 15 minutos depois da última falha.
- **Sessão de 10 minutos sem uso e 12 horas no total.** Passou de qualquer um dos dois prazos, a sessão deixa de valer. Trocar a senha encerra as outras sessões.
- **A API só tem `EXECUTE`.** O papel `papel_api` executa as procedures dos schemas `acesso` e `banco`. Não lê nem grava tabela, e não chama o schema `interno`. Por isso não muda saldo, lançamento nem auditoria por fora das regras.
- **CPF fictício com dígito errado de propósito.** O gerador calcula os dois dígitos e troca o último. O CPF nunca é válido, então nunca é o de alguém. O script 08 confere isso.
- **Auditoria sem IP.** A tabela não guarda IP, senha, token nem código.
- **Cookie `HttpOnly` e `SameSite=Strict`.** Script da página não lê o cookie, e outro site não o envia. Em https o nome vira `__Host-sessao`: o navegador exige https e impede que um subdomínio troque o cookie.
- **Conferência do `Origin`.** Todo pedido que não é `GET` ou `HEAD` precisa vir do endereço configurado em `ORIGEM`. É a segunda barreira, depois do `SameSite`: outro site não age em nome de quem está com a sessão aberta.
- **A API assume o usuário `usuario_api` a cada chamada.** Mesmo que a conexão tenha sido aberta por um administrador, cada procedure roda com o `EXECUTE` do `papel_api` e nada mais.
- **Mesma resposta e mesmo trabalho de hash para e-mail inexistente.** Senha errada e e-mail sem conta devolvem a mesma mensagem. Sem conta, a API confere a senha contra um hash falso, para a resposta levar o mesmo tempo.
- **E-mails e códigos com HMAC.** O contador de falhas e os códigos de recuperação são guardados como HMAC-SHA256 com uma chave só da API (`CHAVE_HMAC`), com uso separado para senha e código. Quem ler essas tabelas não descobre por tentativa os códigos nem os e-mails sem conta que alguém digitou. Se a chave mudar, os códigos já gerados deixam de valer.
- **Entrada de até 15 minutos para mudar passkeys e códigos.** Cadastrar ou remover passkey e gerar códigos pedem uma sessão aberta há no máximo 15 minutos. Um cookie roubado e antigo não basta para tomar a conta. Quem entrou por código de recuperação precisa dela também para trocar a senha.
- **Limite de pedidos por minuto.** As rotas que conferem segredo ou criam dados aceitam 20 pedidos por minuto, e há um teto geral maior para as demais. Passou disso, a API responde 429.
- **Captcha que recusa na dúvida.** Cadastro, conta de demonstração e código de recuperação exigem o Turnstile da Cloudflare. Se a Cloudflare não responder em 5 segundos ou a resposta vier estranha, o pedido é recusado. O IP do visitante não é enviado. Em produção, o `hostname` da resposta precisa ser o do site. Nas telas, a chave pública vem de `VITE_TURNSTILE_CHAVE`; sem ela, vale a chave de teste da Cloudflare.
- **Log sem IP, cookie ou corpo.** O log de pedidos guarda só o método e a rota, sem a query.
- **O navegador só roda código do próprio site e do captcha.** Uma Content-Security-Policy recusa qualquer outro script, e o site não pode ser aberto dentro de outro.
- **Na nuvem, o limite de pedidos conta por visitante.** Só vale o endereço anotado pelo servidor do Azure. Um endereço inventado no cabeçalho é ignorado.
- **Em produção, a API não sobe com http nem com a chave de teste do captcha.** A chave de teste da Cloudflare aprova qualquer robô, e http deixaria o cookie `Secure` e o `__Host-` de fora.

Nas telas:

- **Códigos de recuperação só na memória da página.** Eles não vão para `localStorage`, `sessionStorage` nem cookie. Somem ao sair, ao recarregar a página ou quando a sessão cai.
- **A tela esconde os dados após 10 minutos sem falar com a API.** A conferência compara horários, e não conta o tempo, porque o relógio da página para quando o aparelho dorme. Também esconde os dados quando a API diz que a sessão acabou.
- **O nome de quem recebe aparece antes de confirmar.** Se a chave digitada ainda não foi buscada, o primeiro envio só busca e mostra o nome. A transferência só é pedida no envio seguinte.
- **A mesma chave de idempotência acompanha as novas tentativas do mesmo pedido.** Um clique repetido ou uma nova tentativa não cobra duas vezes. A chave muda quando a pessoa altera chave, valor ou mensagem, ou quando a transferência vence.
- **O CSV neutraliza textos que virariam fórmula.** Descrição, tipo e categoria que começam com `=`, `+`, `-`, `@`, tabulação ou quebra de linha recebem um apóstrofo na frente.

## Limites

O banco não garante tudo sozinho. O que fica de fora:

- **A conferência da senha, da assinatura da passkey e do captcha fica na API.** O banco confia no que a API informa: se ela disser que a senha estava certa ou que o desafio foi assinado, o banco aceita. Ele só garante que o desafio vale uma vez, está preso à transferência e não venceu.
- **A contagem de erros do código de recuperação também fica na API.** A procedure que usa o código não conta erros. A API conta com `acesso.usp_registrar_falha`, em um contador separado do da senha, e bloqueia por 15 minutos.
- **O cadastro avisa quando o e-mail já existe.** Não há envio de e-mail para confirmar de outro jeito. O captcha e o limite de pedidos dificultam a varredura de e-mails, mas não a impedem.
- **Buscar uma chave Pix mostra o nome do dono.** É assim também no Pix real. Quem tem uma conta consegue descobrir o nome de quem usa um e-mail.
- **O bloqueio por senha permite bloquear a senha de outra pessoa.** Quem errar 5 vezes a senha de um e-mail bloqueia a entrada por senha dele por 15 minutos. Por isso a passkey não é bloqueada: a pessoa continua entrando por ela.
- **As telas não têm teste automático.** Foram conferidas no navegador com um autenticador simulado. A biometria real ainda precisa do teste da pessoa, no Windows Hello.
- **A API não foi testada com o Azure SQL.** O conector da nuvem é diferente do usado no PC. Com ele, só a criação das tabelas e a falha de conexão foram testadas. A API nunca rodou contra o banco do Azure.
- **O pacote foi testado só no Windows, com Node 26.** Falta conferir no Linux e na versão de Node oferecida pelo App Service.
- **Qualquer administrador do SQL Server pode alterar os dados.** As regras valem para a API. Quem tem acesso de administrador pode mudar saldo, lançamento e auditoria por fora delas.
- **O hash Argon2id não é verificado, só o prefixo.** O banco recusa senha em texto, mas não confere se o hash é bem formado.
- **Transferências pendentes só viram `expirada` quando alguém tenta confirmar.** Até lá ficam como `pendente` na tabela, com o prazo vencido.
- **Mudanças nas tabelas não chegam a um banco existente.** O script 02 não altera tabela que já existe, e não há script de migração.
