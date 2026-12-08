# Instruções para assistentes de IA (ChatGPT/Codex, Claude e outros)

Leia este arquivo inteiro antes de alterar qualquer coisa neste repositório.

## O que é o projeto

**HOUSE Tangedores** é o app de cifras e organização musical da igreja HOUSE
(endereço oficial: https://tangedores.housesuacasa.com.br). Os músicos usam no
celular durante ensaios e cultos, então **estabilidade vem antes de novidade**.

- Frontend: JavaScript puro com Vite (`index.html`, `src/main.js`, `src/*.css`).
  Não há React nem framework de UI.
- Backend: Express (`server.mjs`), publicado como **função da Vercel** por meio de
  `api/index.mjs`. Rotas em `/api/*`; arquivos de mídia em `/media/*`.
- Banco de dados: **Postgres no Supabase** (`db.mjs`, esquema em `supabase/schema.sql`).
- Arquivos enviados (fotos, áudios, mídias das aulas): **Vercel Blob** (`storage.mjs`).
- Backup semanal automático: `backup.mjs` + Vercel Cron (`vercel.json`).

## Regras que NÃO podem ser quebradas

1. **Nunca grave dados em arquivos do disco** (`fs.writeFile`, pasta `.data/`, JSON
   local). Na Vercel o disco é apagado a cada execução e os dados se perdem.
   Toda leitura e gravação passa por `db.mjs`:
   - listas (músicas, usuários, pedidos, notificações, histórico, aulas, eventos,
     prática): `readCollection(nome)` / `writeCollection(nome, itens)`;
   - valores únicos (acordes, senha de admin antigo): `readValue` / `writeValue`.
   As funções `readSongs`, `writeSongs`, `readUsers` etc. em `server.mjs` já usam
   isso; reaproveite-as em vez de criar outras.
2. **Nunca guarde estado na memória do servidor** (Maps de sessão, contadores,
   filas). Cada requisição pode cair numa instância diferente. Sessões e limite de
   tentativas já estão no banco (`createSession`, `findSession`, `hitRateLimit`).
3. **Uploads acima de ~4 MB vão direto do navegador para o Blob** (função
   `directUpload` em `src/main.js` + rota `/api/blob/upload`). A Vercel recusa
   requisições acima de 4,5 MB, então não aumente limites do `multer` esperando que
   funcione em produção.
4. **Nova tabela ou coluna?** Atualize `supabase/schema.sql`, inclua a tabela em
   `TABLES` de `db.mjs` e em `backup.mjs`, e avise no pull request que a migração
   precisa ser aplicada no Supabase **antes** do merge.
5. **Nunca coloque senhas, chaves ou dados de membros no código.** Segredos ficam
   nas variáveis de ambiente da Vercel (`DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`,
   `BACKUP_READ_WRITE_TOKEN`, `CRON_SECRET`). Este repositório é **público**.
6. **Não altere** `db.mjs`, `storage.mjs`, `backup.mjs`, `migrate.mjs`,
   `api/index.mjs`, `vercel.json` nem a parte de sessões/autenticação de
   `server.mjs` sem explicar claramente o motivo no pull request.
7. Respeite as permissões existentes: `requireMember`, `requireSongEditor`,
   `requireAdmin`. Toda rota nova que lê ou altera dados precisa de uma delas.

## Identidade visual (manual da marca HOUSE)

- Cores oficiais: cinza-escuro `#262626`, branco, azul `#0061b2`, turquesa
  `#4bc0ca` e verde-água claro `#c7e5e3` (usado sobre o azul). O azul é a cor de
  destaque do app (botões, links, títulos de marca); a barra superior é cinza-escuro.
  Laranja é reservado para cifras, ensaio e avisos; vermelho para excluir e erros.
- Logo oficial em vetor: `public/brand/house-logo-{dark,white,blue}.svg`. Ícones do
  app: `public/brand/house-icon-*.png`. Não redesenhe nem distorça o logo.
- "TANGEDORES" usa a fonte **Bodrum** (fonte de títulos do manual), convertida em
  desenho: `public/brand/tangedores-{dark,white}.svg`. A fonte em si não está no
  repositório; não a inclua sem confirmar a licença.
- Os estilos ativos ficam no fim de `src/theme-2026.css` (as regras mais abaixo
  vencem as de cima). Prefira acrescentar regras no fim a editar regras antigas.
  As variáveis `--house-gray`, `--house-blue`, `--house-turquoise` e `--house-mint`
  estão definidas lá.

## Como trabalhar

- **Nunca envie direto para `main`.** Crie uma branch (`ajuste/descricao-curta`) e
  abra um **pull request** explicando o que mudou e como testar. O André aprova
  antes de ir ao ar; o merge publica automaticamente na Vercel.
- Cada pull request ganha um **link de teste** da Vercel. ATENÇÃO: até existir um
  banco de testes separado, esse link usa os **dados reais**. Não apague nem edite
  músicas, membros ou eventos de verdade ao testar.
- Faça mudanças pequenas e focadas, um assunto por pull request.
- Ao terminar uma tela nova, atualize o nome do cache em `public/sw.js`
  (`const CACHE = 'cifras-vNN'`, somando 1) para os celulares baixarem a versão nova.
- Antes de abrir o pull request rode:
  - `npm ci`
  - `npm run build` (precisa terminar sem erro)
  - `node --test *.test.mjs` (dois testes de `import.test.mjs` já falhavam antes
    da migração para a Vercel; não piore os demais)
- Textos da interface, comentários e mensagens de commit em **português do Brasil**.

## Rodar no computador (opcional)

Precisa de Node 22 e de um Postgres **de testes** (nunca o de produção):

```bash
npm ci
psql "$DATABASE_URL" -f supabase/schema.sql   # cria as tabelas no banco de testes
DATABASE_URL=postgres://... PGSSL=disable npm run dev
```

Sem `BLOB_READ_WRITE_TOKEN`, os arquivos enviados ficam em `.data/` (só para
testes locais). Detalhes de publicação e backup: `PUBLICAR-NO-SERVIDOR.md`.
