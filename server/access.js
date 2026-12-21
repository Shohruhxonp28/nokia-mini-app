// Mini App login check (Telegram initData signature) and the mandatory channel subscription check.
import crypto from 'node:crypto';
import * as db from './db.js';

// Returns the Telegram user from a valid initData string, or null.
export function verifyInitData(initData, botToken, maxAgeSec = 7 * 24 * 3600) {
  if (!initData || typeof initData !== 'string') return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = crypto.createHmac('sha256', secret).update(check).digest('hex');
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  const authDate = +params.get('auth_date') || 0;
  if (maxAgeSec && Date.now() / 1000 - authDate > maxAgeSec) return null;
  try { return JSON.parse(params.get('user') || 'null'); } catch (e) { return null; }
}

const OK_STATUSES = new Set(['creator', 'administrator', 'member']);
const cache = new Map(); // userId -> { until, missing }

export function channelUrl(c) {
  if (c.username) return 'https://t.me/' + c.username;
  return c.invite_link || null;
}

// Returns the channels the user still has to join ([] = all done). Admins are never asked.
export async function missingChannels(api, userId, admins) {
  if (admins.has(userId)) return [];
  const hit = cache.get(userId);
  if (hit && hit.until > Date.now()) return hit.missing;
  const channels = await db.listChannels();
  // all channels are checked at once
  const results = await Promise.all(channels.map(async (c) => {
    try {
      const m = await api.getChatMember({ chat_id: c.chat_id, user_id: userId });
      return OK_STATUSES.has(m.status) || (m.status === 'restricted' && m.is_member);
    } catch (e) {
      // the bot lost access to this channel: do not lock users out because of it
      console.warn('subscription check failed for', c.chat_id, e.message);
      return true;
    }
  }));
  const missing = channels.filter((c, i) => !results[i]);
  cache.set(userId, { until: Date.now() + (missing.length ? 5000 : 120000), missing });
  if (cache.size > 50000) cache.clear();
  return missing;
}
export const forgetSubscription = (userId) => cache.delete(userId);
export const clearSubscriptionCache = () => cache.clear();
