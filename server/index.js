// One service: serves the Mini App (public/), its API, and the Telegram bot (webhook, or long polling locally).
//
// Environment:
//   BOT_TOKEN      bot token from @BotFather
//   DATABASE_URL   Postgres connection string (Neon); DATABASE_URL_POOLED is preferred when set
//   ADMIN_IDS      comma-separated Telegram user IDs of the admins (send /id to the bot to see yours)
//   PUBLIC_URL     https address of this service (Render sets RENDER_EXTERNAL_URL, used when PUBLIC_URL is empty)
//   PORT           HTTP port (Render sets it)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as db from './db.js';
import { createApi, sleep } from './telegram.js';
import { createBot } from './bot.js';
import { FileCache } from './games.js';
import { verifyInitData, missingChannels, channelUrl, forgetSubscription } from './access.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch (e) { /* no .env: use the real environment */ }

const env = process.env;
const PORT = +(env.PORT || 8080);
const TOKEN = (env.BOT_TOKEN || '').trim();
const DB_URL = env.DATABASE_URL_POOLED || env.DATABASE_URL || '';
const PUBLIC_URL = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
// main admins (ADMIN_IDS) can add and remove other admins in the bot; ADMINS holds both and is kept up to date by the bot
const OWNERS = new Set((env.ADMIN_IDS || '').split(/[\s,;]+/).filter(Boolean).map(Number).filter(Boolean));
const ADMINS = new Set(OWNERS);
const PUBLIC_DIR = path.join(root, 'public');

let api = null, bot = null, ready = false;
// What /health reports (never secrets): why the bot is not running, and whether Telegram reaches us.
const status = { bot: 'starting', error: null, updates: 0, lastUpdate: null, webhook: null, startedAt: new Date().toISOString() };
const clean = (m) => String(m || '').replace(/postgres(ql)?:\/\/\S+/gi, '<url>').replace(/bot\d+:[\w-]+/g, 'bot<token>').slice(0, 300);
const files = new FileCache();
const hookPath = TOKEN ? '/tg/' + crypto.createHash('sha256').update(TOKEN).digest('hex').slice(0, 32) : null;
const hookSecret = TOKEN ? crypto.createHash('sha256').update('secret:' + TOKEN).digest('hex').slice(0, 48) : null;

// ------------------------------------------------------------------ http helpers
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jar': 'application/java-archive', '.jad': 'text/vnd.sun.j2me.app-descriptor',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json; charset=utf-8' };

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

async function readBody(req, limit = 1 << 20) {
  const chunks = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error('body too large'); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

function serveStatic(req, res, pathname) {
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found'); return; }
    const etag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`;
    const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', ETag: etag, 'Cache-Control': 'no-cache' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}

// Telegram user of a Mini App request, or null.
const tgUser = (req) => TOKEN ? verifyInitData(req.headers['x-telegram-init-data'], TOKEN) : null;

// ------------------------------------------------------------------ API
function staticCatalog() {
  try { return JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'games', 'catalog.json'), 'utf8')).games || []; } catch (e) { return []; }
}

async function handleApi(req, res, pathname) {
  // who is this, and which channels must they still join?
  if (pathname === '/api/me' && req.method === 'POST') {
    if (!ready) return sendJson(res, 200, { server: false });
    const u = tgUser(req);
    if (!u) return sendJson(res, 200, { server: true, user: null });
    await bot.registerUser(u).catch(e => console.warn('register:', e.message));
    if (new URL(req.url, 'http://x').searchParams.has('fresh')) forgetSubscription(u.id); // «Tekshirish» button
    const missing = await missingChannels(api, u.id, ADMINS);
    if (!missing.length) await bot.confirmReferral(u).catch(e => console.warn('referral:', e.message));
    return sendJson(res, 200, {
      server: true, user: { id: u.id, first_name: u.first_name }, admin: ADMINS.has(u.id),
      bot: bot.me && bot.me.username,
      missing: missing.map(c => ({ title: c.title, url: channelUrl(c) })),
    });
  }

  if (ready && ['/api/play', '/api/report', '/api/top', '/api/profile'].includes(pathname)) {
    const u = tgUser(req);
    if (!u) return sendJson(res, 401, { error: 'telegram', message: 'Telegram ichida oching' });
    return handlePlayer(req, res, pathname, u);
  }

  if (pathname === '/api/catalog') {
    const list = staticCatalog().map(g => ({ ...g, url: `games/${encodeURIComponent(g.file)}?v=${encodeURIComponent(g.v || '')}`,
      jadUrl: g.jad ? `games/${encodeURIComponent(g.jad)}?v=${encodeURIComponent(g.v || '')}` : null, icon: g.icon ? `games/${g.icon}` : null }));
    if (ready) {
      for (const g of await db.listGames(false)) {
        list.unshift({ id: 'db-' + g.id, name: g.name, vendor: g.vendor, version: g.version, width: g.width, height: g.height, size: g.size,
          v: g.file_unique_id, url: `api/games/${g.id}/file?v=${encodeURIComponent(g.file_unique_id || '')}`, jadUrl: g.has_jad ? `api/games/${g.id}/jad?v=${encodeURIComponent(g.file_unique_id || '')}` : null,
          icon: g.has_icon ? `api/games/${g.id}/icon?v=${encodeURIComponent(g.file_unique_id || '')}` : null, protected: true });
      }
    }
    return sendJson(res, 200, { games: list });
  }

  const m = pathname.match(/^\/api\/games\/(\d+)\/(file|jad|icon)$/);
  if (m && ready) {
    const g = await db.gameById(+m[1]);
    if (!g || g.hidden) return sendJson(res, 404, { error: 'not found' });
    if (m[2] === 'icon') {
      if (!g.icon) return sendJson(res, 404, { error: 'no icon' });
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      return res.end(g.icon);
    }
    // game files: only for Telegram users who joined the mandatory channels
    const u = tgUser(req);
    if (!u) return sendJson(res, 401, { error: 'telegram', message: 'O\'yinni Telegram ichida oching' });
    if ((await missingChannels(api, u.id, ADMINS)).length) return sendJson(res, 403, { error: 'subscribe', message: 'Avval kanallarga obuna bo\'ling' });
    if (m[2] === 'jad') {
      if (!g.jad_file_id) return sendJson(res, 404, { error: 'no jad' });
      const b = await files.get(g.jad_file_id, () => api.download(g.jad_file_id));
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=3600' });
      return res.end(Buffer.from(b));
    }
    const b = await files.get(g.file_id, () => api.download(g.file_id));
    res.writeHead(200, { 'Content-Type': 'application/java-archive', 'Content-Length': b.length, 'Cache-Control': 'private, max-age=604800' });
    return res.end(Buffer.from(b));
  }
  return sendJson(res, 404, { error: 'not found' });
}

// ------------------------------------------------------------------ player: playtime, ranking, profile
const lastPing = new Map(); // userId -> time of the last playtime report

// The catalog entry behind a game id sent by the app, or null.
async function knownGame(id) {
  const m = /^db-(\d{1,9})$/.exec(id);
  if (m) return db.gameById(+m[1]);
  return staticCatalog().find(g => g.id === id) || null;
}

async function handlePlayer(req, res, pathname, u) {
  if (pathname === '/api/top') {
    const week = new URL(req.url, 'http://x').searchParams.get('period') !== 'all';
    const [top, me] = await Promise.all([db.topPlayers(week), db.playerRank(u.id, week)]);
    const row = (p) => ({ rank: p.rank, name: p.first_name || 'O\'yinchi', points: p.points, minutes: Math.floor(p.seconds / 60), friends: p.friends, me: p.id === u.id });
    return sendJson(res, 200, { top: top.map(row), me: me ? row(me) : null });
  }
  if (pathname === '/api/profile') {
    const [user, rank, totals, friends, fav] = await Promise.all([
      db.userById(u.id), db.playerRank(u.id, false), db.playerTotals(u.id), db.referralCount(u.id), db.favouriteGames(u.id)]);
    return sendJson(res, 200, {
      name: [u.first_name, u.last_name].filter(Boolean).join(' '), username: u.username || null, joined: user && user.joined_at,
      rank: rank ? rank.rank : null, points: rank ? rank.points : 0, seconds: totals.seconds, games: totals.games, friends,
      favourites: fav, link: bot.refLink(u.id), perFriend: db.POINTS_PER_FRIEND, perMinute: db.POINTS_PER_MINUTE,
    });
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' });
  let body;
  try { body = JSON.parse(await readBody(req, 8192)); } catch (e) { return sendJson(res, 400, { error: 'bad request' }); }
  const game = await knownGame(String(body && body.game || '').slice(0, 64));
  if (!game) return sendJson(res, 404, { error: 'not found' });
  const id = String(body.game);

  if (pathname === '/api/report') {
    const error = String(body.error || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (error) await db.addGameError(id, error);
    return sendJson(res, 200, { ok: true });
  }

  // /api/play: { start: true } when a game opens, then { seconds } while it is played.
  // Never credit more than the time that really passed since this player's last report.
  const now = Date.now(), last = lastPing.get(u.id);
  lastPing.set(u.id, now);
  if (lastPing.size > 50000) lastPing.clear();
  if (body.start === true) {
    if (/^db-/.test(id)) await db.countPlay(+id.slice(3));
    return sendJson(res, 200, { ok: true });
  }
  const passed = last ? (now - last) / 1000 + 2 : 120; // no entry: the server restarted meanwhile
  const seconds = Math.floor(Math.min(Number(body.seconds) || 0, passed, 180));
  if (seconds > 0) await db.addPlaytime(u.id, id, seconds);
  return sendJson(res, 200, { ok: true, seconds: Math.max(0, seconds) });
}

// ------------------------------------------------------------------ server
const server = http.createServer(async (req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400).end(); return; }
  try {
    if (pathname === '/health') {
      if (api && ready && new URL(req.url, 'http://x').searchParams.has('tg')) {
        const w = await api.getWebhookInfo().catch(e => ({ error: clean(e.message) }));
        status.webhook = { set: !!w.url, pointsHere: !!(w.url && w.url === PUBLIC_URL + hookPath), pending: w.pending_update_count,
          lastError: w.last_error_message || null, lastErrorAt: w.last_error_date ? new Date(w.last_error_date * 1000).toISOString() : null, error: w.error };
      }
      return sendJson(res, 200, { ok: true, ...status, bot_username: bot && bot.me ? '@' + bot.me.username : null,
        config: { BOT_TOKEN: !!TOKEN, DATABASE_URL: !!DB_URL, ADMIN_IDS: OWNERS.size, admins: ADMINS.size, PUBLIC_URL: PUBLIC_URL || null } });
    }
    if (hookPath && pathname === hookPath && req.method === 'POST') {
      if (req.headers['x-telegram-bot-api-secret-token'] !== hookSecret) { res.writeHead(403).end(); return; }
      const update = JSON.parse(await readBody(req));
      res.writeHead(200).end('ok'); // answer Telegram at once; handle the update after
      status.updates++; status.lastUpdate = new Date().toISOString();
      if (bot) bot.handleUpdate(update);
      return;
    }
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    serveStatic(req, res, pathname);
  } catch (e) {
    console.error('request failed:', pathname, e.message);
    if (!res.headersSent) sendJson(res, 500, { error: 'server error' });
    else res.end();
  }
});

async function start() {
  server.listen(PORT, () => console.log(`HTTP: port ${PORT}`));
  if (!TOKEN || !DB_URL) {
    status.bot = 'off';
    status.error = (!TOKEN ? 'BOT_TOKEN ' : '') + (!DB_URL ? 'DATABASE_URL ' : '') + 'berilmagan';
    console.warn(status.error + ': faqat sayt ishlaydi (bot, majburiy obuna va bot orqali qo\'shilgan o\'yinlarsiz).');
    return;
  }
  if (!OWNERS.size) console.warn('ADMIN_IDS berilmagan: admin panel hech kimga ochilmaydi. Botga /id yuborib ID ingizni bilib oling.');
  // a wrong token or an unreachable database must not kill the site: report it and keep retrying
  for (let attempt = 1; ; attempt++) {
    try { await startBot(); return; }
    catch (e) {
      status.bot = 'error';
      status.error = clean(e.description ? `Telegram: ${e.description}` : e.message);
      console.error(`Bot ishga tushmadi (${attempt}-urinish): ${status.error}`);
      await sleep(Math.min(60000, 5000 * attempt));
    }
  }
}

async function startBot() {
  if (!db.connected()) {
    try { await db.connect(DB_URL); }
    catch (e) { db.reset(); throw new Error('Bazaga ulanib bo\'lmadi: ' + e.message); }
  }
  api = createApi(TOKEN, env.TELEGRAM_API || undefined);
  const webAppUrl = (PUBLIC_URL || `http://localhost:${PORT}`) + '/';
  bot = createBot({ api, owners: OWNERS, admins: ADMINS, webAppUrl });
  const me = await bot.setup();
  ready = true;
  console.log(`Bot: @${me.username}, adminlar: ${[...ADMINS].join(', ') || '—'}`);
  if (PUBLIC_URL) {
    await api.setWebhook({ url: PUBLIC_URL + hookPath, secret_token: hookSecret, allowed_updates: ['message', 'callback_query', 'my_chat_member'], max_connections: 20 });
    status.bot = 'webhook';
    console.log('Webhook o\'rnatildi: ' + PUBLIC_URL);
    keepAwake();
  } else {
    status.bot = 'polling';
    poll();
  }
  status.error = null;
  bot.resumeBroadcasts().catch(e => console.error('resume broadcasts:', e.message));
  warmGameFiles().catch(e => console.warn('warm cache:', e.message));
}

// After a restart the in-memory file cache is empty, so the first player of each game would wait
// for the download from Telegram. Fetch the most played games ahead of time instead.
async function warmGameFiles() {
  const games = (await db.listGames(false)).sort((a, b) => (b.plays || 0) - (a.plays || 0));
  let total = 0;
  for (const row of games) {
    if (total + (row.size || 0) > files.max * 0.75) break;
    const g = await db.gameById(row.id);
    if (!g || !g.file_id) continue;
    try {
      total += (await files.get(g.file_id, () => api.download(g.file_id))).length;
      if (g.jad_file_id) await files.get(g.jad_file_id, () => api.download(g.jad_file_id));
    } catch (e) { console.warn('warm cache:', g.name, e.message); }
  }
  console.log(`O'yinlar keshi tayyor: ${Math.round(total / 1024)} KB`);
}

// Local development without a public address: long polling.
async function poll() {
  await api.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
  let offset = 0;
  for (;;) {
    try {
      const ups = await api.getUpdates({ offset, timeout: 30, allowed_updates: ['message', 'callback_query', 'my_chat_member'] }, 1);
      for (const u of ups) { offset = u.update_id + 1; status.updates++; status.lastUpdate = new Date().toISOString(); bot.handleUpdate(u); }
    } catch (e) {
      console.warn('polling:', e.message);
      await sleep(3000);
    }
  }
}

// Render's free plan stops a service after 15 minutes without requests; a request to itself
// every 10 minutes keeps the bot answering. Set KEEP_AWAKE=0 to turn this off.
function keepAwake() {
  if (env.KEEP_AWAKE === '0') return;
  setInterval(() => { fetch(PUBLIC_URL + '/health').catch(() => {}); }, 10 * 60 * 1000).unref();
}

process.on('unhandledRejection', (e) => console.error('unhandled:', e && (e.stack || e.message)));
start().catch((e) => { console.error('start failed:', e.stack || e.message); process.exit(1); });
