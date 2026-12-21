// PostgreSQL storage (Neon or any Postgres): users, games, mandatory channels, settings, broadcasts.
import pg from 'pg';

// bigint (Telegram IDs, counts) as JS numbers: Telegram IDs fit well within 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

let pool = null;

export const connected = () => !!pool;
export function reset() { if (pool) pool.end().catch(() => {}); pool = null; }

export async function connect(url) {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  // sslmode in the URL (Neon: sslmode=require) decides TLS; a remote URL without it still gets TLS.
  // node-postgres already treats require as verify-full (checks the certificate); say so to keep it that way.
  url = url.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=&|$)/, '$1verify-full');
  const opts = { connectionString: url, max: 5, idleTimeoutMillis: 30000 };
  if (!/[?&]sslmode=/.test(url) && !local) opts.ssl = true;
  // libpq's channel_binding=require is not read from the URL by node-postgres; turn it on here.
  if (/[?&]channel_binding=require/.test(url)) opts.enableChannelBinding = true;
  pool = new pg.Pool(opts);
  pool.on('error', (e) => console.error('db pool:', e.message));
  await migrate();
}

export const q = (sql, params) => pool.query(sql, params);
export const one = async (sql, params) => (await pool.query(sql, params)).rows[0] || null;
export const all = async (sql, params) => (await pool.query(sql, params)).rows;
export const close = () => pool && pool.end();

async function migrate() {
  await q(`
    create table if not exists users (
      id bigint primary key,
      first_name text, last_name text, username text, lang text,
      joined_at timestamptz not null default now(),
      last_seen timestamptz not null default now(),
      blocked boolean not null default false
    );
    create table if not exists games (
      id serial primary key,
      name text not null, vendor text, version text,
      file_id text not null, file_unique_id text, file_name text, size int,
      jad_file_id text,
      icon bytea,
      width int not null default 240, height int not null default 320,
      hidden boolean not null default false,
      plays int not null default 0,
      added_by bigint,
      added_at timestamptz not null default now()
    );
    create unique index if not exists games_file_unique on games (file_unique_id);
    create table if not exists channels (
      chat_id bigint primary key,
      title text, username text, invite_link text,
      added_at timestamptz not null default now()
    );
    create table if not exists settings (key text primary key, value text);
    create table if not exists admins (
      id bigint primary key,
      added_by bigint,
      added_at timestamptz not null default now()
    );
    create table if not exists broadcasts (
      id serial primary key,
      admin_id bigint not null,
      from_chat_id bigint not null, message_id int not null,
      reply_markup jsonb,
      status text not null default 'running',
      last_user_id bigint not null default 0,
      total int not null default 0, sent int not null default 0, failed int not null default 0, blocked int not null default 0,
      status_chat_id bigint, status_message_id int,
      created_at timestamptz not null default now(), finished_at timestamptz
    );
  `);
}

// ---------------------------------------------------------------- users
// Returns true when the user is new.
export async function touchUser(u) {
  const r = await q(
    `insert into users (id, first_name, last_name, username, lang) values ($1, $2, $3, $4, $5)
     on conflict (id) do nothing returning id`,
    [u.id, u.first_name || null, u.last_name || null, u.username || null, u.language_code || null]);
  if (r.rowCount) return true;
  await q(`update users set first_name = $2, last_name = $3, username = $4, last_seen = now(), blocked = false where id = $1`,
    [u.id, u.first_name || null, u.last_name || null, u.username || null]);
  return false;
}
export const setBlocked = (id, blocked) => q('update users set blocked = $2 where id = $1', [id, blocked]);
export const userCount = async () => +(await one('select count(*) n from users')).n;

export async function stats() {
  return one(`select
    count(*) as total,
    count(*) filter (where not blocked) as active,
    count(*) filter (where blocked) as blocked,
    count(*) filter (where joined_at > now() - interval '1 day') as new_day,
    count(*) filter (where joined_at > now() - interval '7 days') as new_week,
    count(*) filter (where last_seen > now() - interval '1 day') as seen_day
    from users`);
}

export const userById = (id) => one('select * from users where id = $1', [id]);
export const userByUsername = (name) => one('select * from users where lower(username) = lower($1) order by last_seen desc limit 1', [name]);

// ---------------------------------------------------------------- admins (added in the bot; ADMIN_IDS are the main admins)
export const listAdmins = () => all(
  `select a.id, a.added_by, a.added_at, u.first_name, u.last_name, u.username
   from admins a left join users u on u.id = a.id order by a.added_at`);
export async function addAdmin(id, addedBy) {
  const r = await q('insert into admins (id, added_by) values ($1, $2) on conflict (id) do nothing', [id, addedBy]);
  return r.rowCount > 0;
}
export const removeAdmin = (id) => q('delete from admins where id = $1', [id]);

// ---------------------------------------------------------------- games
export const gameById = (id) => one('select * from games where id = $1', [id]);
export const listGames = (includeHidden) => all(
  `select id, name, vendor, version, size, width, height, hidden, plays, (icon is not null) as has_icon, (jad_file_id is not null) as has_jad, file_unique_id
   from games ${includeHidden ? '' : 'where not hidden'} order by added_at desc`);
export async function addGame(g) {
  return one(
    `insert into games (name, vendor, version, file_id, file_unique_id, file_name, size, jad_file_id, icon, width, height, added_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (file_unique_id) do update set file_id = excluded.file_id, hidden = false
     returning *, (xmax = 0) as inserted`,
    [g.name, g.vendor, g.version, g.file_id, g.file_unique_id, g.file_name, g.size, g.jad_file_id || null, g.icon || null, g.width, g.height, g.added_by]);
}
export const updateGame = (id, fields) => {
  const keys = Object.keys(fields);
  const set = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  return q(`update games set ${set} where id = $1`, [id, ...keys.map(k => fields[k])]);
};
export const deleteGame = (id) => q('delete from games where id = $1', [id]);
export const countPlay = (id) => q('update games set plays = plays + 1 where id = $1', [id]);

// ---------------------------------------------------------------- channels
export const listChannels = () => all('select * from channels order by added_at');
export const addChannel = (c) => q(
  `insert into channels (chat_id, title, username, invite_link) values ($1, $2, $3, $4)
   on conflict (chat_id) do update set title = excluded.title, username = excluded.username, invite_link = excluded.invite_link`,
  [c.chat_id, c.title, c.username || null, c.invite_link || null]);
export const deleteChannel = (id) => q('delete from channels where chat_id = $1', [id]);

// ---------------------------------------------------------------- settings
export async function getSetting(key, def = null) {
  const r = await one('select value from settings where key = $1', [key]);
  return r ? r.value : def;
}
export const setSetting = (key, value) => q(
  'insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value', [key, value]);
