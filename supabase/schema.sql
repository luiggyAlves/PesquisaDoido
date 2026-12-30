-- Rode este arquivo inteiro no SQL Editor do Supabase (uma vez).

-- 1) Lista de e-mails que podem usar o caderno ------------------------------
create table if not exists public.allowed_emails (
  email text primary key
);
alter table public.allowed_emails enable row level security;

drop policy if exists "cada um ve o proprio e-mail" on public.allowed_emails;
create policy "cada um ve o proprio e-mail" on public.allowed_emails
  for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

create or replace function public.is_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(auth.jwt() ->> 'email')
  );
$$;

-- 2) Dados: um documento por item, separado por usuário --------------------
create table if not exists public.docs (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.docs enable row level security;

drop policy if exists "docs do proprio usuario" on public.docs;
create policy "docs do proprio usuario" on public.docs
  for all to authenticated
  using      (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- limite por registro, para ninguém encher o banco com um item só
alter table public.docs drop constraint if exists docs_tamanho;
alter table public.docs add constraint docs_tamanho
  check (char_length(id) <= 200 and octet_length(data::text) <= 1048576);

do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; -- já estava: pode rodar o arquivo de novo
end $$;

-- o RLS não vale para avisos de exclusão, e o app não os recebe: não publicar
alter publication supabase_realtime set (publish = 'insert, update, truncate');

-- 3) Arquivos (PDFs e anexos): bucket privado, uma pasta por usuário --------
insert into storage.buckets (id, name, public, file_size_limit)
values ('arquivos', 'arquivos', false, 33554432)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

drop policy if exists "arquivos do proprio usuario" on storage.objects;
create policy "arquivos do proprio usuario" on storage.objects
  for all to authenticated
  using (
    bucket_id = 'arquivos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_allowed()
  )
  with check (
    bucket_id = 'arquivos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_allowed()
  );

-- 4) Libere os primeiros e-mails (troque pelos reais) -----------------------
-- insert into public.allowed_emails (email) values ('voce@gmail.com'), ('colega@gmail.com');

-- 5) Permissões para usuários logados (projetos novos do Supabase não as dão sozinhos)
grant usage on schema public to authenticated;
grant select on public.allowed_emails to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant execute on function public.is_allowed() to authenticated;
