// Camada de dados no Postgres (Supabase).
// Cada "arquivo" antigo da pasta .data virou uma tabela com uma linha por item
// (coluna data jsonb). As funções read/write mantêm a mesma forma de antes
// (listas e objetos), mas a gravação só altera as linhas que mudaram desde a
// leitura feita na mesma requisição. Assim, duas pessoas editando itens
// diferentes ao mesmo tempo não sobrescrevem o trabalho uma da outra.
import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';

const context = new AsyncLocalStorage();
let pool;

export function requestContext(_req, _res, next) {
  context.run({ snapshots: {} }, next);
}

export function db() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL não configurada.');
    pool = new pg.Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 3),
      idleTimeoutMillis: 10_000,
      ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
    });
  }
  return pool;
}

export function query(text, params) {
  return db().query(text, params);
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
  }
  return value;
}
const stable = (value) => JSON.stringify(sortKeys(value));

const TABLES = new Set(['songs', 'users', 'requests', 'notifications', 'audit', 'lessons', 'events', 'practice']);
function table(name) {
  if (!TABLES.has(name)) throw new Error(`Tabela desconhecida: ${name}`);
  return name;
}

function remember(name, rows) {
  const store = context.getStore();
  if (store) store.snapshots[name] = new Map(rows.map((row) => [String(row.id), stable(row.data)]));
}

/** Lê todos os itens de uma tabela, na ordem de inserção (ou inversa). */
export async function readCollection(name, { newestFirst = false } = {}) {
  const { rows } = await query(`select id, data from ${table(name)} order by seq ${newestFirst ? 'desc' : 'asc'}`);
  remember(name, rows);
  return rows.map((row) => row.data);
}

/**
 * Grava a lista completa, alterando somente o que mudou em relação à última
 * leitura desta mesma requisição (ou ao banco, se não houve leitura).
 * Itens novos no início da lista ficam com seq maior (mais recentes).
 */
export async function writeCollection(name, items, idOf = (item) => item.id) {
  table(name);
  const store = context.getStore();
  let snapshot = store?.snapshots[name];
  if (!snapshot) {
    const { rows } = await query(`select id, data from ${name}`);
    snapshot = new Map(rows.map((row) => [String(row.id), stable(row.data)]));
  }
  const seen = new Set();
  const changed = [];
  for (const item of items) {
    const id = String(idOf(item));
    if (seen.has(id)) continue;
    seen.add(id);
    if (snapshot.get(id) !== stable(item)) changed.push({ id, data: item, isNew: !snapshot.has(id) });
  }
  const removed = [...snapshot.keys()].filter((id) => !seen.has(id));
  // Itens novos que estão no começo da lista (padrão unshift) devem receber o
  // maior seq; por isso são inseridos de trás para frente.
  const ordered = [...changed.filter((item) => !item.isNew), ...changed.filter((item) => item.isNew).reverse()];
  if (ordered.length || removed.length) {
    const client = await db().connect();
    try {
      await client.query('begin');
      if (ordered.length) {
        await client.query(
          `insert into ${name} (id, data)
           select x->>'id', x->'data' from jsonb_array_elements($1::jsonb) with ordinality as t(x, n) order by n
           on conflict (id) do update set data = excluded.data, updated_at = now()`,
          [JSON.stringify(ordered.map(({ id, data }) => ({ id, data })))],
        );
      }
      if (removed.length) await client.query(`delete from ${name} where id = any($1::text[])`, [removed]);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  if (store) store.snapshots[name] = new Map(items.map((item) => [String(idOf(item)), stable(item)]));
}

export async function readValue(key, fallback) {
  const { rows } = await query('select data from kv where key = $1', [key]);
  return rows.length ? rows[0].data : fallback;
}

export async function writeValue(key, value) {
  await query(
    `insert into kv (key, data) values ($1, $2::jsonb)
     on conflict (key) do update set data = excluded.data, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

/* Sessões: o token fica só no cookie; o banco guarda o hash SHA-256. */
export async function createSession(tokenHash, kind, userId, expiresAt) {
  await query('insert into sessions (token_hash, kind, user_id, expires_at) values ($1, $2, $3, $4)', [tokenHash, kind, userId, new Date(expiresAt)]);
  if (Math.random() < 0.05) await query('delete from sessions where expires_at < now()').catch(() => {});
}

export async function findSession(tokenHash, kind) {
  const { rows } = await query('select user_id, expires_at from sessions where token_hash = $1 and kind = $2 and expires_at > now()', [tokenHash, kind]);
  return rows[0] ? { userId: rows[0].user_id, expiresAt: new Date(rows[0].expires_at).getTime() } : null;
}

export async function deleteSession(tokenHash) {
  await query('delete from sessions where token_hash = $1', [tokenHash]);
}

/* Limite de tentativas compartilhado entre todas as instâncias do servidor. */
export async function hitRateLimit(key, max, windowMs) {
  const seconds = Math.ceil(windowMs / 1000);
  const { rows } = await query(
    `with cleanup as (delete from rate_hits where key = $1 and at < now() - make_interval(secs => $2))
     select count(*)::int as total from rate_hits where key = $1 and at >= now() - make_interval(secs => $2)`,
    [key, seconds],
  );
  if (rows[0].total >= max) return false;
  await query('insert into rate_hits (key) values ($1)', [key]);
  return true;
}

export async function logImportError(entry) {
  await query('insert into import_errors (data) values ($1::jsonb)', [JSON.stringify(entry)]).catch(() => {});
}

/* Mapeia o endereço público do app (/media/...) para o arquivo guardado. */
export async function findMedia(path) {
  const { rows } = await query('select path, url, content_type from media where path = $1', [path]);
  return rows[0] || null;
}

export async function saveMediaRecord(path, url, contentType, size) {
  await query(
    `insert into media (path, url, content_type, size) values ($1, $2, $3, $4)
     on conflict (path) do update set url = excluded.url, content_type = excluded.content_type, size = excluded.size`,
    [path, url, contentType || null, size || null],
  );
}

export async function deleteMediaRecord(path) {
  const { rows } = await query('delete from media where path = $1 returning url', [path]);
  return rows[0]?.url || null;
}
