-- Rode este arquivo inteiro no SQL Editor do Supabase.
-- Serve para instalação nova e para atualizar uma que já existe; pode ser rodado de novo.

-- 1) Lista de e-mails que podem usar o caderno ------------------------------
create table if not exists public.allowed_emails (
  email text primary key
);
alter table public.allowed_emails add column if not exists convidado_por uuid;
alter table public.allowed_emails enable row level security;

drop policy if exists "cada um ve o proprio e-mail" on public.allowed_emails;
create policy "cada um ve o proprio e-mail" on public.allowed_emails
  for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

create or replace function public.is_allowed()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(auth.jwt() ->> 'email')
  );
$$;

-- 2) Tabelas ---------------------------------------------------------------
-- Um documento por item. user_id é o DONO DO PROJETO; criado_por é quem criou o item.
create table if not exists public.docs (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.docs add column if not exists criado_por uuid default auth.uid();
alter table public.docs add column if not exists autor text;
alter table public.docs add column if not exists liberados text[] not null default '{}';
alter table public.docs add column if not exists versao bigint not null default 1;
alter table public.docs enable row level security;

-- quem foi convidado para cada projeto
create table if not exists public.membros (
  dono      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  projeto   text not null,
  email     text not null check (email = lower(email) and length(email) <= 254
              and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  papel     text not null check (papel in ('leitor', 'editor')),
  criado_em timestamptz not null default now(),
  primary key (dono, projeto, email)
);
alter table public.membros enable row level security;

-- a qual projeto e item pertence cada arquivo do bucket (caminho: enviado_por/id)
create table if not exists public.arquivos (
  id          text primary key,
  enviado_por uuid not null default auth.uid(),
  dono        uuid not null references auth.users (id) on delete cascade,
  projeto     text not null,
  item        text not null
);
alter table public.arquivos enable row level security;

-- 3) Ajuste dos dados antigos ----------------------------------------------
drop trigger if exists docs_antes on public.docs;
drop trigger if exists docs_depois_de_apagar on public.docs;
drop policy if exists "docs do proprio usuario" on public.docs;

update public.docs set criado_por = user_id where criado_por is null;
update public.docs d set autor = lower(u.email) from auth.users u
  where d.autor is null and u.id = d.criado_por;

-- o antigo "projeto sem nome próprio" (itens sem proj) vira um projeto de verdade
do $$
declare u record; novo text; nome text; pergunta text;
begin
  for u in
    select distinct user_id from public.docs
    where (data ->> 'kind' not in ('projeto', 'meta') and coalesce(data ->> 'proj', '') in ('', 'legacy'))
       or (data ->> 'kind' = 'projeto' and id = 'legacy')
       or id = 'meta'
  loop
    novo := 'leg' || substr(replace(u.user_id::text, '-', ''), 1, 16);
    if exists (select 1 from public.docs d where d.user_id = u.user_id and (
         d.id = 'legacy' or (d.data ->> 'kind' not in ('projeto', 'meta') and coalesce(d.data ->> 'proj', '') in ('', 'legacy')))) then
      select coalesce(max(d.data ->> 'nome') filter (where d.id = 'legacy'), max(d.data ->> 'nome') filter (where d.id = 'meta'), 'Projeto anterior'),
             coalesce(max(d.data ->> 'pergunta') filter (where d.id = 'legacy'), max(d.data ->> 'pergunta') filter (where d.id = 'meta'), '')
        into nome, pergunta from public.docs d where d.user_id = u.user_id;
      insert into public.docs (user_id, id, data, criado_por, autor)
        select u.user_id, novo, jsonb_build_object('id', novo, 'kind', 'projeto', 'nome', nome, 'pergunta', pergunta, 'criado', 0,
                 'arquivado', exists (select 1 from public.docs d where d.user_id = u.user_id and d.id = 'legacy' and d.data ->> 'arquivado' = 'true')),
               u.user_id, (select lower(email) from auth.users where id = u.user_id)
        on conflict do nothing;
      update public.docs d set
          id = case when d.id like 'esclegacy%' then 'esc' || novo || substr(d.id, 10) else d.id end,
          data = d.data || jsonb_build_object('proj', novo,
            'id', case when d.id like 'esclegacy%' then 'esc' || novo || substr(d.id, 10) else d.id end)
        where d.user_id = u.user_id and d.data ->> 'kind' not in ('projeto', 'meta')
          and coalesce(d.data ->> 'proj', '') in ('', 'legacy');
      delete from public.docs where user_id = u.user_id and id = 'legacy';
    end if;
    update public.docs set id = 'meta' || novo where user_id = u.user_id and id = 'meta';
  end loop;
end $$;

insert into public.arquivos (id, enviado_por, dono, projeto, item)
  select d.data ->> 'pdf', d.user_id, d.user_id, coalesce(d.data ->> 'proj', ''), d.id
  from public.docs d where coalesce(d.data ->> 'pdf', '') <> ''
  union all
  select a ->> 'asset', d.user_id, d.user_id, coalesce(d.data ->> 'proj', ''), d.id
  from public.docs d,
       jsonb_array_elements(case when jsonb_typeof(d.data -> 'anexos') = 'array' then d.data -> 'anexos' else '[]'::jsonb end) a
  where coalesce(a ->> 'asset', '') <> ''
on conflict do nothing;

create unique index if not exists docs_id_unico on public.docs (id);

-- limite por registro, para ninguém encher o banco com um item só
alter table public.docs drop constraint if exists docs_tamanho;
alter table public.docs add constraint docs_tamanho
  check (char_length(id) <= 200 and octet_length(data::text) <= 1048576);

-- 4) Quem pode o quê --------------------------------------------------------
create or replace function public.meu_email()
returns text language sql stable as $$ select lower(auth.jwt() ->> 'email') $$;

create or replace function public.proj_de(p_id text, p_data jsonb)
returns text language sql immutable as $$
  select case when p_data ->> 'kind' = 'projeto' then p_id else coalesce(p_data ->> 'proj', '') end
$$;

-- 'dono', 'editor', 'leitor' ou nulo (sem acesso)
create or replace function public.papel_em(p_dono uuid, p_projeto text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not public.is_allowed() then null
    when p_dono = auth.uid() then 'dono'
    else (select m.papel from public.membros m
          where m.dono = p_dono and m.projeto = p_projeto and m.email = public.meu_email())
  end
$$;

-- regra geral: cada um mexe no que criou, ou no que o criador liberou; o dono mexe em tudo.
-- anotações também seguem a leitura a que pertencem.
create or replace function public.pode_apagar_item(p_dono uuid, p_id text, p_data jsonb, p_criado_por uuid, p_liberados text[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case public.papel_em(p_dono, public.proj_de(p_id, p_data))
    when 'dono' then true
    when 'editor' then
      p_criado_por = auth.uid()
      or public.meu_email() = any (p_liberados)
      or (p_data ->> 'kind' = 'anotacao' and exists (
            select 1 from public.docs l
            where l.user_id = p_dono and l.id = p_data ->> 'leitura'
              and (l.criado_por = auth.uid() or public.meu_email() = any (l.liberados))))
    else false
  end, false)
$$;

-- editar: igual a apagar, mais o texto da aba Escrita, que é de todos os editores
create or replace function public.pode_editar_item(p_dono uuid, p_id text, p_data jsonb, p_criado_por uuid, p_liberados text[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.pode_apagar_item(p_dono, p_id, p_data, p_criado_por, p_liberados)
    or coalesce(p_data ->> 'kind' = 'escrita'
         and public.papel_em(p_dono, public.proj_de(p_id, p_data)) = 'editor', false)
$$;

-- campos que ninguém troca pela API, e controle de versão (transações)
create or replace function public.docs_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.criado_por := auth.uid();
      new.autor := public.meu_email();
      new.liberados := '{}';
    end if;
    new.versao := 1;
  else
    if auth.uid() is not null then
      if new.user_id <> old.user_id or new.id <> old.id
         or new.criado_por is distinct from old.criado_por or new.autor is distinct from old.autor
         or new.data ->> 'kind' is distinct from old.data ->> 'kind'
         or new.data ->> 'proj' is distinct from old.data ->> 'proj'
         or new.data ->> 'leitura' is distinct from old.data ->> 'leitura' then
        raise exception 'esse campo não pode ser alterado' using errcode = '42501';
      end if;
      if new.liberados is distinct from old.liberados
         and auth.uid() <> old.user_id and auth.uid() is distinct from old.criado_por then
        raise exception 'só quem criou o item ou o dono do projeto libera a edição' using errcode = '42501';
      end if;
    end if;
    new.versao := old.versao + 1;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger docs_antes before insert or update on public.docs
  for each row execute function public.docs_antes();

create or replace function public.docs_depois_de_apagar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.data ->> 'kind' = 'projeto' then
    delete from public.membros where dono = old.user_id and projeto = old.id;
  end if;
  return old;
end $$;
create trigger docs_depois_de_apagar after delete on public.docs
  for each row execute function public.docs_depois_de_apagar();

drop policy if exists "docs: ver" on public.docs;
create policy "docs: ver" on public.docs for select to authenticated
  using (public.papel_em(user_id, public.proj_de(id, data)) is not null);

drop policy if exists "docs: criar" on public.docs;
create policy "docs: criar" on public.docs for insert to authenticated
  with check (
    criado_por = auth.uid()
    and public.papel_em(user_id, public.proj_de(id, data)) in ('dono', 'editor')
    and (user_id = auth.uid()
         or data ->> 'kind' in ('leitura', 'experimento', 'tarefa', 'ideia', 'anotacao', 'escrita'))
  );

drop policy if exists "docs: editar" on public.docs;
create policy "docs: editar" on public.docs for update to authenticated
  using      (public.pode_editar_item(user_id, id, data, criado_por, liberados))
  with check (public.pode_editar_item(user_id, id, data, criado_por, liberados));

drop policy if exists "docs: apagar" on public.docs;
create policy "docs: apagar" on public.docs for delete to authenticated
  using (public.pode_apagar_item(user_id, id, data, criado_por, liberados));

-- 5) Convites: até 5 pessoas por projeto ------------------------------------
create or replace function public.membros_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- a trava faz dois convites simultâneos entrarem um de cada vez
  perform pg_advisory_xact_lock(hashtext(new.dono::text || '/' || new.projeto));
  if (select count(*) from public.membros
      where dono = new.dono and projeto = new.projeto and email <> new.email) >= 5 then
    raise exception 'limite de 5 colaboradores por projeto' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists membros_antes on public.membros;
create trigger membros_antes before insert on public.membros
  for each row execute function public.membros_antes();

-- receber um convite libera o e-mail para usar o caderno
create or replace function public.membros_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.allowed_emails where lower(email) = new.email) then
    insert into public.allowed_emails (email, convidado_por) values (new.email, new.dono);
  end if;
  return new;
end $$;
drop trigger if exists membros_depois on public.membros;
create trigger membros_depois after insert on public.membros
  for each row execute function public.membros_depois();

drop policy if exists "membros: ver" on public.membros;
create policy "membros: ver" on public.membros for select to authenticated
  using (public.papel_em(dono, projeto) is not null);

drop policy if exists "membros: convidar" on public.membros;
create policy "membros: convidar" on public.membros for insert to authenticated
  with check (
    dono = auth.uid() and public.is_allowed() and email <> public.meu_email()
    and exists (select 1 from public.docs p
                where p.user_id = auth.uid() and p.id = projeto and p.data ->> 'kind' = 'projeto')
  );

drop policy if exists "membros: mudar papel" on public.membros;
create policy "membros: mudar papel" on public.membros for update to authenticated
  using (dono = auth.uid() and public.is_allowed())
  with check (dono = auth.uid());

drop policy if exists "membros: remover ou sair" on public.membros;
create policy "membros: remover ou sair" on public.membros for delete to authenticated
  using ((dono = auth.uid() and public.is_allowed()) or email = public.meu_email());

-- 6) Arquivos (PDFs e anexos): bucket privado --------------------------------
create or replace function public.pode_ver_arquivo(p_caminho text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.arquivos a
    where a.id = split_part(p_caminho, '/', 2) and a.enviado_por::text = split_part(p_caminho, '/', 1)
      and public.papel_em(a.dono, a.projeto) is not null)
$$;

create or replace function public.arquivo_registrado(p_caminho text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.arquivos a
    where a.id = split_part(p_caminho, '/', 2) and a.enviado_por::text = split_part(p_caminho, '/', 1))
$$;

create or replace function public.pode_apagar_registro(p_dono uuid, p_projeto text, p_item text, p_enviado_por uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case public.papel_em(p_dono, p_projeto)
    when 'dono' then true
    when 'editor' then
      case when exists (select 1 from public.docs d where d.id = p_item)
        then exists (select 1 from public.docs d where d.id = p_item and d.user_id = p_dono
                     and public.pode_apagar_item(d.user_id, d.id, d.data, d.criado_por, d.liberados))
        else p_enviado_por = auth.uid() end
    else false
  end, false)
$$;

create or replace function public.pode_apagar_arquivo(p_caminho text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.arquivos a
    where a.id = split_part(p_caminho, '/', 2) and a.enviado_por::text = split_part(p_caminho, '/', 1)
      and public.pode_apagar_registro(a.dono, a.projeto, a.item, a.enviado_por))
$$;

-- o arquivo só pode ser ligado a um item que ainda não existe ou que a pessoa pode editar
create or replace function public.pode_usar_item(p_dono uuid, p_projeto text, p_item text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.papel_em(p_dono, p_projeto) in ('dono', 'editor')
    and not exists (select 1 from public.docs d where d.id = p_item
      and not (d.user_id = p_dono and public.proj_de(d.id, d.data) = p_projeto
               and public.pode_editar_item(d.user_id, d.id, d.data, d.criado_por, d.liberados)))
$$;

drop policy if exists "arquivos: ver" on public.arquivos;
create policy "arquivos: ver" on public.arquivos for select to authenticated
  using (public.papel_em(dono, projeto) is not null);

drop policy if exists "arquivos: registrar" on public.arquivos;
create policy "arquivos: registrar" on public.arquivos for insert to authenticated
  with check (enviado_por = auth.uid() and public.pode_usar_item(dono, projeto, item));

drop policy if exists "arquivos: apagar" on public.arquivos;
create policy "arquivos: apagar" on public.arquivos for delete to authenticated
  using (public.pode_apagar_registro(dono, projeto, item, enviado_por));

insert into storage.buckets (id, name, public, file_size_limit)
values ('arquivos', 'arquivos', false, 33554432)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

drop policy if exists "arquivos do proprio usuario" on storage.objects;

drop policy if exists "bucket arquivos: ver" on storage.objects;
create policy "bucket arquivos: ver" on storage.objects for select to authenticated
  using (bucket_id = 'arquivos' and (
    public.pode_ver_arquivo(name)
    or (split_part(name, '/', 1) = auth.uid()::text and public.is_allowed() and not public.arquivo_registrado(name))));

drop policy if exists "bucket arquivos: enviar" on storage.objects;
create policy "bucket arquivos: enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'arquivos' and split_part(name, '/', 1) = auth.uid()::text and public.is_allowed());

drop policy if exists "bucket arquivos: apagar" on storage.objects;
create policy "bucket arquivos: apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'arquivos' and (
    public.pode_apagar_arquivo(name)
    or (split_part(name, '/', 1) = auth.uid()::text and public.is_allowed() and not public.arquivo_registrado(name))));

-- 7) Atualização ao vivo ----------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; -- já estava
end $$;

-- o RLS não vale para avisos de exclusão: não publicar (o app confere de tempos em tempos)
alter publication supabase_realtime set (publish = 'insert, update, truncate');

-- 8) Libere os primeiros e-mails (troque pelos reais) -----------------------
-- insert into public.allowed_emails (email) values ('voce@gmail.com'), ('colega@gmail.com');

-- 9) Permissões (o RLS acima decide linha a linha) ---------------------------
grant usage on schema public to authenticated;
revoke all on public.allowed_emails, public.docs, public.membros, public.arquivos from anon, authenticated;
grant select on public.allowed_emails to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select, insert, delete on public.membros to authenticated;
grant update (papel) on public.membros to authenticated;
grant select, insert, delete on public.arquivos to authenticated;
grant execute on function public.is_allowed() to authenticated;

-- 10) Administrador ---------------------------------------------------------
-- administrador: pode ver a lista de acesso, convidar e remover
alter table public.allowed_emails add column if not exists admin boolean not null default false;
alter table public.allowed_emails alter column convidado_por set default auth.uid();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.allowed_emails
    where admin and lower(email) = lower(auth.jwt() ->> 'email')
  );
$$;

drop policy if exists "admin ve a lista" on public.allowed_emails;
create policy "admin ve a lista" on public.allowed_emails
  for select to authenticated using (public.is_admin());
drop policy if exists "admin convida" on public.allowed_emails;
create policy "admin convida" on public.allowed_emails
  for insert to authenticated
  with check (public.is_admin() and not admin and convidado_por = auth.uid()
              and email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$');
drop policy if exists "admin remove" on public.allowed_emails;
create policy "admin remove" on public.allowed_emails
  for delete to authenticated using (public.is_admin() and not admin);

grant insert (email), delete on public.allowed_emails to authenticated;
grant execute on function public.is_admin() to authenticated;

-- torne-se administrador (troque pelo e-mail com que você entra):
-- update public.allowed_emails set admin = true where lower(email) = 'voce@gmail.com';

-- 11) Agentes de IA (MCP) ---------------------------------------------------
-- O token que um agente recebe (OAuth) traz o campo client_id; o da pessoa no site não.
-- Cada pessoa decide se agentes podem usar a conta dela. Começa desligado.
create table if not exists public.preferencias (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  agentes boolean not null default false
);
alter table public.preferencias enable row level security;

create or replace function public.e_agente()
returns boolean language sql stable as $$ select coalesce(auth.jwt() ->> 'client_id', '') <> '' $$;

create or replace function public.agentes_liberados()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.preferencias where user_id = auth.uid() and agentes)
$$;

drop policy if exists "preferencias: ver a propria" on public.preferencias;
create policy "preferencias: ver a propria" on public.preferencias for select to authenticated
  using (user_id = auth.uid());
-- só a própria pessoa, no site, liga ou desliga: o agente não se libera sozinho
drop policy if exists "preferencias: criar" on public.preferencias;
create policy "preferencias: criar" on public.preferencias for insert to authenticated
  with check (user_id = auth.uid() and not public.e_agente());
drop policy if exists "preferencias: mudar" on public.preferencias;
create policy "preferencias: mudar" on public.preferencias for update to authenticated
  using (user_id = auth.uid() and not public.e_agente())
  with check (user_id = auth.uid() and not public.e_agente());

-- Regras "restrictive": valem em cima de todas as outras, só tiram permissão.
-- docs: com a chave desligada o agente não vê nada; nunca apaga; só mexe em registros de trabalho.
drop policy if exists "agente: so liberado" on public.docs;
create policy "agente: so liberado" on public.docs as restrictive for all to authenticated
  using (not public.e_agente() or public.agentes_liberados())
  with check (not public.e_agente() or public.agentes_liberados());
drop policy if exists "agente: nao apaga" on public.docs;
create policy "agente: nao apaga" on public.docs as restrictive for delete to authenticated
  using (not public.e_agente());
drop policy if exists "agente: o que cria" on public.docs;
create policy "agente: o que cria" on public.docs as restrictive for insert to authenticated
  with check (not public.e_agente() or data ->> 'kind' in ('leitura', 'experimento', 'tarefa', 'ideia', 'escrita'));
drop policy if exists "agente: o que edita" on public.docs;
create policy "agente: o que edita" on public.docs as restrictive for update to authenticated
  using (not public.e_agente() or data ->> 'kind' in ('leitura', 'experimento', 'tarefa', 'ideia', 'escrita'));

-- agente não libera edição para outras pessoas nem mexe em PDF e anexos
create or replace function public.docs_agente()
returns trigger language plpgsql as $$
begin
  if public.e_agente() then
    if tg_op = 'INSERT' then
      if new.data ? 'pdf' or new.data ? 'anexos' then
        raise exception 'agentes não enviam arquivos' using errcode = '42501';
      end if;
    elsif new.liberados is distinct from old.liberados
       or new.data -> 'pdf' is distinct from old.data -> 'pdf'
       or new.data -> 'anexos' is distinct from old.data -> 'anexos' then
      raise exception 'agentes não mudam compartilhamento nem arquivos' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists docs_agente on public.docs;
create trigger docs_agente before insert or update on public.docs
  for each row execute function public.docs_agente();

-- convites do projeto: o agente só lê
drop policy if exists "agente: so liberado" on public.membros;
create policy "agente: so liberado" on public.membros as restrictive for select to authenticated
  using (not public.e_agente() or public.agentes_liberados());
drop policy if exists "agente: nao convida" on public.membros;
create policy "agente: nao convida" on public.membros as restrictive for insert to authenticated
  with check (not public.e_agente());
drop policy if exists "agente: nao muda papel" on public.membros;
create policy "agente: nao muda papel" on public.membros as restrictive for update to authenticated
  using (not public.e_agente());
drop policy if exists "agente: nao remove" on public.membros;
create policy "agente: nao remove" on public.membros as restrictive for delete to authenticated
  using (not public.e_agente());

-- lista de acesso, arquivos e PDFs: fechados para agentes
drop policy if exists "agente: nada" on public.allowed_emails;
create policy "agente: nada" on public.allowed_emails as restrictive for all to authenticated
  using (not public.e_agente()) with check (not public.e_agente());
drop policy if exists "agente: nada" on public.arquivos;
create policy "agente: nada" on public.arquivos as restrictive for all to authenticated
  using (not public.e_agente()) with check (not public.e_agente());
drop policy if exists "agente: nada" on storage.objects;
create policy "agente: nada" on storage.objects as restrictive for all to authenticated
  using (not public.e_agente()) with check (not public.e_agente());

revoke all on public.preferencias from anon, authenticated;
grant select, insert, update on public.preferencias to authenticated;
grant execute on function public.e_agente(), public.agentes_liberados() to authenticated;
