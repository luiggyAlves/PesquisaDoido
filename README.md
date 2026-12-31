# ResearchControl

Aplicação web para organizar projetos de pesquisa: leituras (com leitor de PDF e anotações), experimentos, escrita, tarefas e ideias. Cada pessoa entra com a conta Google e vê os próprios projetos e os que foram compartilhados com ela.

Não precisa de build. A pasta `public/` é o site inteiro.

## O que é cada parte

| Pasta ou arquivo | Função |
|---|---|
| `public/index.html` | Telas e estilos, incluindo a página de apresentação (`<template id="inicio">`) |
| `api/` | Servidor MCP (funções da Vercel). Só ele usa o `package.json`; o site continua sem build |
| `public/autorizar.html` | Tela em que a pessoa autoriza um agente |
| `public/inicio/` | Estilos, logo e fonte dos títulos da apresentação (licença OFL junto) |
| `public/js/app.js` | A aplicação (projetos, leitura, experimentos, escrita, tarefas, ideias) |
| `public/js/main.js` | Tela de login, lista de acesso e inicialização |
| `public/js/platform.js` | Liga a aplicação ao banco e ao armazenamento |
| `public/js/juntar.js` | Junta edições feitas ao mesmo tempo por pessoas diferentes |
| `public/config.js` | Endereço e chave pública do seu projeto no Supabase |
| `supabase/schema.sql` | Tabelas, regras de acesso e bucket de arquivos |

## Passo a passo

### 1. Criar o projeto no Supabase
1. Crie uma conta em supabase.com e um projeto novo.
2. Abra **SQL Editor**, cole todo o `supabase/schema.sql` e execute.
3. No fim do arquivo está o `insert` que libera e-mails. Troque pelos reais e execute:
   `insert into public.allowed_emails (email) values ('voce@gmail.com');`
   Quem não estiver nessa lista consegue entrar com o Google, mas não lê nem grava nada.
4. Em **Project Settings > API**, copie a *Project URL* e a chave *anon public* para `public/config.js`.
   Troque também o endereço do Supabase nos cabeçalhos de `vercel.json` (`Content-Security-Policy`); sem isso o navegador bloqueia o banco.

### 2. Ligar o login com Google
1. No Google Cloud Console, crie um projeto.
2. Em **APIs e serviços > Tela de consentimento OAuth**, escolha tipo Externo. O app só usa o login básico (e-mail e perfil). Enquanto o app estiver em modo de teste, adicione os e-mails do grupo como usuários de teste.
3. Em **Credenciais**, crie um *ID do cliente OAuth* do tipo Aplicativo da Web. Em *URIs de redirecionamento autorizados*, coloque `https://SEU-PROJETO.supabase.co/auth/v1/callback`.
4. No Supabase, em **Authentication > Providers > Google**, ative e cole o ID e o segredo do cliente.
5. Em **Authentication > URL Configuration**, coloque o endereço final do site em *Site URL* e em *Redirect URLs* (e `http://localhost:8000` se for testar localmente).

### 3. Publicar
- **Vercel**: importe o repositório (ou rode `vercel` nesta pasta). O `vercel.json` já aponta para `public/`.
- **Netlify**: importe o repositório. O `netlify.toml` já aponta para `public/`.

Para testar na sua máquina: `cd public && python3 -m http.server 8000` e abra `http://localhost:8000`.

## Como os dados são guardados
- Cada item (projeto, leitura, experimento, tarefa, ideia, seção de escrita, anotação) é um registro na tabela `docs`. Quem vê, cria, edita ou apaga é decidido por regra do banco (RLS).
- PDFs e anexos ficam no bucket privado `arquivos`, numa pasta por quem enviou, com limite de 32 MB por arquivo. Cada registro de texto tem limite de 1 MB. Os links são assinados e valem 1 hora.
- O botão **Conta** no topo tem o backup: *Baixar backup* salva no computador um arquivo `caderno-AAAA-MM-DD-HHMM.json` com os registros de texto (sem PDFs nem anexos), e *Importar arquivo de backup* traz de volta o que estiver faltando. O arquivo não é criptografado: guarde-o em lugar seguro. Ele é gerado no próprio navegador e não é enviado ao Supabase; o app também recusa anexá-lo a um experimento. *Importar* lê o arquivo no computador e grava na conta só os registros que faltam, nunca o arquivo.

## Colaboração
O dono de um projeto usa **Compartilhar** para convidar até 5 pessoas pelo e-mail da conta Google. O app não envia e-mail: avise a pessoa (há um botão que abre a mensagem pronta). Todo convidado passa a poder entrar no app, mesmo depois de removido do projeto; para bloquear, apague o e-mail na tabela `allowed_emails`.

| | Dono | Editor | Leitor |
|---|---|---|---|
| Ver tudo do projeto, inclusive PDFs e anexos | sim | sim | sim |
| Criar leituras, experimentos, tarefas, ideias e anotações | sim | sim | não |
| Editar e apagar o que criou | sim | sim | não |
| Editar e apagar o que é dos outros | sim | só se o criador liberar | não |
| Escrever na aba Escrita | sim | sim | não |
| Convidar, mudar papel, remover pessoas, apagar o projeto | sim | não | não |

- **Liberar edição** (em leituras e experimentos) é usado por quem criou o item ou pelo dono do projeto. Liberar uma leitura vale também para as anotações dela e para o caderno da leitura.
- Cada gravação confere a versão do registro. Se duas pessoas gravam o mesmo texto ao mesmo tempo, as duas mudanças são juntadas; se foi no mesmo trecho, as duas versões ficam e o app avisa.
- Quem é removido de um projeto perde o acesso, e o que criou continua no projeto.
- O backup baixa só os projetos de que você é dono.

## Agentes de IA (MCP)
O endereço `https://researchcontrol.vercel.app/mcp` é um servidor MCP. O agente entra com a conta Google da pessoa (OAuth) e passa pelas mesmas regras de acesso do banco; a seção 11 do `schema.sql` ainda impede apagar, convidar e mexer em arquivos. Cada pessoa liga ou desliga em **Conta → Agentes de IA** (começa desligado).

Para ativar, uma vez: rode o `schema.sql` (ou só a seção 11) e, no painel do Supabase, em **Authentication → OAuth Server**, ligue o servidor OAuth, o registro dinâmico de aplicativos e use `/autorizar` como *Authorization Path*. Em **Authentication → URL Configuration**, o *Site URL* deve ser o endereço do site.

No Claude Code: `claude mcp add --transport http researchcontrol https://researchcontrol.vercel.app/mcp`

## Administrador
Quem é administrador vê em **Conta** o botão **Convidar pessoas**, com a lista de quem pode entrar no app. Para se tornar administrador, rode no SQL Editor, com o e-mail com que você entra:

`update public.allowed_emails set admin = true where lower(email) = 'voce@gmail.com';`

## Atualizar um banco que já existe
Antes de publicar uma versão nova do site, execute de novo todo o `supabase/schema.sql` no **SQL Editor**. Ele pode ser executado várias vezes. Baixe um backup antes.

## Testar o login de pessoas convidadas
Se o app no Google Cloud estiver em **modo de teste**, o Google só deixa entrar quem estiver cadastrado lá. Para qualquer convidado conseguir entrar, publique o app na tela de consentimento OAuth.

## Limitações conhecidas
- O texto de outra pessoa chega em segundos. Exclusões e remoção de acesso podem levar até 15 segundos para sumir da tela. Não há cursor ao vivo como no Overleaf.
- Para trazer dados da versão que rodava dentro do Claude, pegue o arquivo de backup no seu Drive e use **Importar arquivo de backup** no botão Conta. PDFs e anexos não migram.
- Esta versão foi testada com um Supabase simulado. Faça um teste completo com o seu projeto antes de convidar o grupo: entrar, criar projeto, anexar PDF, abrir o leitor.
