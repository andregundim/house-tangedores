# Publicar o HOUSE Tangedores

O app roda na **Vercel** (site e API) com os dados no **Supabase** (Postgres) e os
arquivos enviados (fotos, áudios, mídias das aulas) no **Vercel Blob**.
Endereço planejado: `tangedores.housesuacasa.com.br`.

## Como está organizado

| Parte | Onde fica |
|---|---|
| Site compilado (`dist/`) | CDN da Vercel |
| API (`server.mjs`, via `api/index.mjs`) | Função da Vercel em São Paulo (`gru1`) |
| Músicas, usuários, cultos, aulas, histórico, sessões | Supabase, projeto `house-tangedores` (`sa-east-1`) |
| Fotos, áudios e mídias das aulas | Vercel Blob `house-tangedores-midia` (`gru1`) |

As tabelas estão em `supabase/schema.sql`. O app acessa o banco com o usuário
próprio `house_app`; a API pública do Supabase não expõe nenhuma tabela.

## Variáveis de ambiente (Vercel)

- `DATABASE_URL`: conexão do usuário `house_app` pelo pooler do Supabase (porta 6543).
- `BLOB_READ_WRITE_TOKEN`: criada automaticamente ao conectar o Blob ao projeto.
- `PG_POOL_MAX`: conexões por instância (padrão 3).
- `MIGRATION_TOKEN`: só durante a migração inicial. **Remova depois** para desativar `/api/admin/migrate`.

## Atualizar o app

Cada `git push` na branch `main` publica uma nova versão automaticamente.
Os dados não são afetados por novas versões.

## Rodar no computador

```bash
npm ci
DATABASE_URL=postgres://... PGSSL=disable npm start   # usa um Postgres local
```

Sem `BLOB_READ_WRITE_TOKEN`, os arquivos enviados ficam em `.data/` (ou em `LOCAL_MEDIA_DIR`).
Para criar as tabelas num Postgres novo, rode `supabase/schema.sql`.

## Migração dos dados antigos (.data)

```bash
MIGRATION_URL=https://<app>/api/admin/migrate MIGRATION_TOKEN=... node scripts/migrate-data.mjs caminho/da/.data
```

O script copia músicas, usuários (com as senhas protegidas como estavam), cultos,
aulas, histórico, acordes e arquivos, mantendo os mesmos endereços `/media/...`.

## Backup semanal

Toda segunda-feira às 03h17 (horário de Brasília) a Vercel Cron chama
`/api/cron/backup`, que exporta todas as tabelas para um `.json.gz` e guarda no
Blob **privado** `house-tangedores-backups` (pasta `backups/`). Ficam os últimos
12 backups (variável `BACKUP_KEEP`).

Variáveis: `CRON_SECRET` (protege a rota) e `BACKUP_READ_WRITE_TOKEN` (criada ao
conectar o Blob de backups ao projeto com o prefixo `BACKUP`).

Para restaurar: baixe o arquivo pelo painel da Vercel (Storage →
house-tangedores-backups) e rode

```bash
DATABASE_URL=... node scripts/restore-backup.mjs house-tangedores-....json.gz
```

A restauração substitui todo o conteúdo atual pelo do backup e encerra as sessões
(todos entram de novo). Os arquivos de mídia não são copiados; o backup guarda
os endereços deles no Blob de mídia.
