// Minimal Telegram Bot API client. Waits and retries when Telegram answers 429 (too many requests).
export class TelegramError extends Error {
  constructor(method, j) {
    super(`${method}: ${j.description || 'error'}`);
    this.code = j.error_code;
    this.description = j.description || '';
    this.retryAfter = j.parameters && j.parameters.retry_after;
  }
}

export function createApi(token, base = 'https://api.telegram.org') {
  async function call(method, body = {}, tries = 3) {
    for (let i = 0; ; i++) {
      let j;
      try {
        const r = await fetch(`${base}/bot${token}/${method}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(30000),
        });
        j = await r.json();
      } catch (e) {
        if (i + 1 >= tries) throw e;
        await sleep(1000 * (i + 1));
        continue;
      }
      if (j.ok) return j.result;
      const err = new TelegramError(method, j);
      if (err.code === 429 && i + 1 < tries) { await sleep((err.retryAfter || 1) * 1000 + 100); continue; }
      throw err;
    }
  }
  const api = new Proxy({ call }, {
    get: (t, method) => method in t ? t[method] : typeof method !== 'string' || method === 'then' ? undefined : (body, tries) => call(method, body, tries),
  });
  // Downloads a file the bot can see (Bot API limit: 20 MB).
  api.download = async (fileId) => {
    const f = await call('getFile', { file_id: fileId });
    const r = await fetch(`${base}/file/bot${token}/${f.file_path}`, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('download failed: HTTP ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  };
  return api;
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// HTML-escape text that goes into a parse_mode: 'HTML' message.
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
