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
    alter table users add column if not exists ref_by bigint;
    alter table users add column if not exists ref_confirmed_at timestamptz;
    create index if not exists users_ref_by on users (ref_by) where ref_by is not null;
    create table if not exists playtime (
      user_id bigint not null, game text not null, day date not null,
      seconds int not null default 0,
      primary key (user_id, game, day)
    );
    create index if not exists playtime_day on playtime (day);
    create table if not exists game_errors (
      game text not null, error text not null,
      count int not null default 1, last_at timestamptz not null default now(),
      primary key (game, error)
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
// ---------------------------------------------------------------- referrals
export const setReferrer = (id, refBy) => q('update users set ref_by = $2 where id = $1 and ref_by is null and id <> $2', [id, refBy]);
// The friend opened the games and is in every mandatory channel: the invitation counts now. Returns the inviter's id once.
export async function confirmReferral(id) {
  const r = await one('update users set ref_confirmed_at = now() where id = $1 and ref_by is not null and ref_confirmed_at is null returning ref_by', [id]);
  return r ? r.ref_by : null;
}
export const referralCount = async (id) => (await one('select count(*) n from users where ref_by = $1 and ref_confirmed_at is not null', [id])).n;

// ---------------------------------------------------------------- playtime, points and ranking
const TODAY = `(now() at time zone 'Asia/Tashkent')::date`;
export const POINTS_PER_MINUTE = 1, POINTS_PER_FRIEND = 20;
export const addPlaytime = (id, game, seconds) => q(
  `insert into playtime (user_id, game, day, seconds) values ($1, $2, ${TODAY}, $3)
   on conflict (user_id, game, day) do update set seconds = playtime.seconds + excluded.seconds`, [id, game, seconds]);

// Ranking of everyone with points; week = the last 7 days, otherwise all time.
const ranking = (week) => `
  with p as (select user_id, sum(seconds) seconds from playtime ${week ? `where day > ${TODAY} - 7` : ''} group by user_id),
  r as (select ref_by, count(*) friends from users
    where ref_confirmed_at is not null ${week ? `and (ref_confirmed_at at time zone 'Asia/Tashkent')::date > ${TODAY} - 7` : ''} group by ref_by),
  s as (select u.id, u.first_name, coalesce(p.seconds, 0) seconds, coalesce(r.friends, 0) friends,
    coalesce(p.seconds, 0) / 60 * ${POINTS_PER_MINUTE} + coalesce(r.friends, 0) * ${POINTS_PER_FRIEND} points
    from users u left join p on p.user_id = u.id left join r on r.ref_by = u.id),
  ranked as (select *, rank() over (order by points desc) as rank from s where points > 0)`;
export const topPlayers = (week, limit = 50) => all(`${ranking(week)} select * from ranked order by rank, seconds desc, id limit $1`, [limit]);
export const playerRank = (id, week) => one(`${ranking(week)} select * from ranked where id = $1`, [id]);
export const playerTotals = (id) => one('select coalesce(sum(seconds), 0) seconds, count(distinct game) games from playtime where user_id = $1', [id]);
export const favouriteGames = (id) => all('select game, sum(seconds) seconds from playtime where user_id = $1 group by game order by 2 desc limit 3', [id]);

// ---------------------------------------------------------------- games that did not start
export const addGameError = (game, error) => q(
  `insert into game_errors (game, error) values ($1, $2)
   on conflict (game, error) do update set count = game_errors.count + 1, last_at = now()`, [game, error]);
export const listGameErrors = () => all(
  `select e.game, coalesce(g.name, e.game) as name, e.error, e.count from game_errors e
   left join games g on e.game = 'db-' || g.id order by e.count desc, e.last_at desc limit 25`);
export const clearGameErrors = () => q('delete from game_errors');

export const setBlocked = (id, blocked) => q('update users set blocked = $2 where id = $1', [id, blocked]);
export const userCount = async () => +(await one('select count(*) n from users')).n;

export async function stats() {
  return one(`select
    count(*) as total,
    count(*) filter (where not blocked) as active,
    count(*) filter (where blocked) as blocked,
    count(*) filter (where joined_at > now() - interval '1 day') as new_day,
    count(*) filter (where joined_at > now() - interval '7 days') as new_week,
    count(*) filter (where ref_confirmed_at is not null) as referred,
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
