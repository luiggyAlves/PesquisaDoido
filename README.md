# Caderno de pesquisa

Aplicação web para organizar projetos de pesquisa: leituras (com leitor de PDF e anotações), experimentos, escrita, tarefas e ideias. Cada pessoa entra com a conta Google e vê só os próprios dados. Há backup opcional no Google Drive.

Não precisa de build. A pasta `public/` é o site inteiro.

## O que é cada parte

| Pasta ou arquivo | Função |
|---|---|
| `public/index.html` | Telas e estilos |
| `public/js/app.js` | A aplicação (projetos, leitura, experimentos, escrita, tarefas, ideias) |
| `public/js/main.js` | Tela de login, lista de acesso e inicialização |
| `public/js/platform.js` | Liga a aplicação ao banco, ao armazenamento e ao Google Drive |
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
1. No Google Cloud Console, crie um projeto e ative a **Google Drive API** (usada no backup).
2. Em **APIs e serviços > Tela de consentimento OAuth**, escolha tipo Externo e adicione o escopo `.../auth/drive.file`. Enquanto o app estiver em modo de teste, adicione os e-mails do grupo como usuários de teste.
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
- O botão **Conta** no topo tem o backup no Google Drive: cada clique em *Salvar no Drive agora* grava um arquivo `caderno-AAAA-MM-DD-HHMM.json` na pasta escolhida, com os registros de texto (sem PDFs nem anexos). *Restaurar do Drive* traz de volta o que estiver faltando.

## Limitações conhecidas
- O Drive só enxerga arquivos criados pelo próprio caderno (escopo `drive.file`). Uma pasta com o mesmo nome criada à mão não é encontrada, e o caderno cria outra.
- O acesso ao Drive vale por cerca de 1 hora depois do login. Passado esse tempo, o backup pede para sair e entrar de novo.
- O backup nunca apaga arquivos antigos. Limpe a pasta de vez em quando.
- Exclusões feitas em outro dispositivo aparecem aqui só ao recarregar a página.
- Para trazer dados da versão que rodava dentro do Claude, baixe o arquivo de backup do Drive e use **Importar arquivo de backup** no botão Conta. PDFs e anexos não migram.
- Esta versão foi testada com um Supabase simulado e com a API do Google simulada. Faça um teste completo com o seu projeto antes de convidar o grupo: entrar, criar projeto, anexar PDF, abrir o leitor, salvar no Drive.
