-- Esquema do HOUSE Tangedores no Supabase (Postgres).
-- Cada coleção guarda um item por linha em "data" (jsonb), no mesmo formato
-- dos antigos arquivos da pasta .data.

create table if not exists songs         (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());
create table if not exists users         (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());
create table if not exists requests      (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());
create table if not exists notifications (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());
create table if not exists audit         (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());
create table if not exists lessons       (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());
create table if not exists events        (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());
create table if not exists practice      (id text primary key, data jsonb not null, seq bigserial, updated_at timestamptz not null default now());

create unique index if not exists users_email_key on users ((lower(data->>'email')));

-- Valores únicos: senha do administrador antigo ("admin") e dicionário de acordes ("chords").
create table if not exists kv (key text primary key, data jsonb not null, updated_at timestamptz not null default now());

create table if not exists sessions (
  token_hash text primary key,
  kind text not null check (kind in ('admin', 'member')),
  user_id text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_expires_idx on sessions (expires_at);

create table if not exists rate_hits (key text not null, at timestamptz not null default now());
create index if not exists rate_hits_key_at_idx on rate_hits (key, at);

create table if not exists import_errors (id bigserial primary key, at timestamptz not null default now(), data jsonb not null);

-- Arquivos (fotos, áudios, mídias das aulas): o endereço /media/... usado no app
-- aponta para o arquivo guardado no Vercel Blob.
create table if not exists media (
  path text primary key,
  url text,
  content_type text,
  size bigint,
  created_at timestamptz not null default now()
);

-- Nenhuma tabela é exposta pela API pública do Supabase: só o servidor do app,
-- com o usuário próprio abaixo, acessa os dados.
do $$
declare t text;
begin
  foreach t in array array['songs','users','requests','notifications','audit','lessons','events','practice','kv','sessions','rate_hits','import_errors','media'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from anon, authenticated', t);
  end loop;
end $$;
