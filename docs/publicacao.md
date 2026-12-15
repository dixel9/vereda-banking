# Publicação

O app completo roda só no PC, com o SQL Server local e sem nenhum custo. Na internet fica só uma demonstração das telas.

## Demonstração no GitHub Pages

Endereço: https://dixel9.github.io/vereda-banking/

O GitHub Pages só entrega arquivos prontos: não roda a API nem o SQL Server. Por isso, o build de demonstração troca a API por uma simulação em `app\web\src\simulada.ts`, que guarda tudo na memória da página.

| Parte | Na demonstração |
|---|---|
| Início, extrato, transferência e comprovante | Funcionam com dados fictícios |
| Entrada | Só pelo botão da demonstração |
| Cadastro, senha, biometria, recuperação e captcha | Desligados, para ninguém digitar uma senha real |
| Segurança | Mostra só a própria sessão e a atividade |

**A simulação não prova a segurança do projeto.** Ela repete as regras de limite, saldo, prazo e pedido repetido, mas roda no navegador de quem visita. As garantias estão nas procedures e na API.

O app de verdade não leva a simulação: ela só entra com `--mode demonstracao`. Para ver no PC:

```powershell
npm --prefix app\web run dev -- --mode demonstracao
```

Para publicar uma versão nova, depois do commit:

```powershell
pwsh -File app\web\publicar_demonstracao.ps1
```

## Tentativa no Azure

Esta parte fica como referência.

Em dezembro de 2026, os scripts criaram o banco no Azure SQL com sucesso. Depois do teste, tudo foi apagado de lá. O site não foi publicado: a conta de avaliação do Azure tem cota zero para o plano F1, e liberar exigiria mudar para pagamento conforme o uso.

O plano usa só ofertas gratuitas:

| Peça | Serviço |
|---|---|
| Banco | Azure SQL Database, oferta gratuita |
| Telas e API, juntas | Azure App Service, plano F1 no Linux |
| Captcha | Cloudflare Turnstile |

1. **Criar o banco no portal do Azure**, com a oferta gratuita aplicada e a opção de **pausar até o mês seguinte** quando a cota acabar. A outra opção cobra pelo excedente. Usar só a entrada do Microsoft Entra, sem senha de SQL, e liberar no firewall o IP do PC. Depois de criar o site, liberar só os endereços de saída dele, e não todos os serviços do Azure.
2. **Criar o App Service** F1, em Linux com Node, e ligar a identidade gerenciada do sistema.
3. **Criar o widget do Turnstile** com o endereço do site. Ele dá uma chave pública e uma secreta.
4. **Criar as tabelas e liberar o site no banco.** O script abre o navegador para entrar com a conta Microsoft. O ID do diretório fica na página do Microsoft Entra ID, no portal:

```powershell
pwsh -File app\banco\criar_banco.ps1 -Servidor NOME.database.windows.net -Usuario SEU_EMAIL -Diretorio ID_DO_DIRETORIO -Site NOME_DO_SITE
```

5. **Preencher as configurações do App Service.** O comando de inicialização é `node src/servidor.ts`.

| Configuração | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `ORIGEM` | O endereço do site, com https |
| `TELAS` | `telas` |
| `BANCO_SERVIDOR` | `NOME.database.windows.net` |
| `BANCO_NOME` | `vereda_app` |
| `CHAVE_HMAC` | Uma chave nova, diferente da do PC |
| `TURNSTILE_SEGREDO` | A chave secreta do Turnstile |

6. **Montar o pacote** com a chave pública do Turnstile. O script não envia nada para a internet:

```powershell
pwsh -File app\empacotar.ps1 -ChaveDoCaptcha CHAVE_PUBLICA
```

7. **Enviar `app\pacote.zip`** para o App Service e testar no endereço final, inclusive em um celular.

O que muda na nuvem:

- **O banco dorme quando ninguém usa.** A primeira visita espera até ele acordar, e a tela avisa. Ele só é acordado quando a pessoa toca em algo, para um robô de busca não gastar a cota.
- **Não há senha de banco.** O site entra com a identidade gerenciada, que recebe só o `papel_api`.
- **A biometria é do endereço.** Uma passkey criada em `localhost` não vale no site.
