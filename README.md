# Caderno de pesquisa

Aplicação web para organizar projetos de pesquisa: leituras (com leitor de PDF e anotações), experimentos, escrita, tarefas e ideias. Cada pessoa entra com a conta Google e vê só os próprios dados.

Não precisa de build. A pasta `public/` é o site inteiro.

## O que é cada parte

| Pasta ou arquivo | Função |
|---|---|
| `public/index.html` | Telas e estilos |
| `public/js/app.js` | A aplicação (projetos, leitura, experimentos, escrita, tarefas, ideias) |
| `public/js/main.js` | Tela de login, lista de acesso e inicialização |
| `public/js/platform.js` | Liga a aplicação ao banco e ao armazenamento |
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
- Cada item (projeto, leitura, experimento, tarefa, ideia, seção de escrita, anotação) é um registro na tabela `docs`, separado por usuário por regra do banco (RLS).
- PDFs e anexos ficam no bucket privado `arquivos`, numa pasta por usuário, com limite de 32 MB por arquivo. Cada registro de texto tem limite de 1 MB. Os links são assinados e valem 1 hora.
- O botão **Conta** no topo tem o backup: *Baixar backup* salva no computador um arquivo `caderno-AAAA-MM-DD-HHMM.json` com os registros de texto (sem PDFs nem anexos), e *Importar arquivo de backup* traz de volta o que estiver faltando. O arquivo não é criptografado: guarde-o em lugar seguro. Ele é gerado no próprio navegador e não é enviado ao Supabase; o app também recusa anexá-lo a um experimento. *Importar* lê o arquivo no computador e grava na conta só os registros que faltam, nunca o arquivo.

## Limitações conhecidas
- Exclusões feitas em outro dispositivo aparecem aqui só ao recarregar a página.
- Para trazer dados da versão que rodava dentro do Claude, pegue o arquivo de backup no seu Drive e use **Importar arquivo de backup** no botão Conta. PDFs e anexos não migram.
- Esta versão foi testada com um Supabase simulado. Faça um teste completo com o seu projeto antes de convidar o grupo: entrar, criar projeto, anexar PDF, abrir o leitor.
