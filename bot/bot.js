// Minimal Telegram bot that opens the Mini App. No dependencies (Node 18+).
//   BOT_TOKEN=123:ABC WEBAPP_URL=https://your-host/ node bot/bot.js
const TOKEN = process.env.BOT_TOKEN;
const URL_ = process.env.WEBAPP_URL;
if (!TOKEN || !URL_ || !URL_.startsWith('https://')) {
  console.error('BOT_TOKEN va WEBAPP_URL (https://...) muhit o\'zgaruvchilarini bering');
  process.exit(1);
}
const api = async (method, body) => {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
};

const button = { text: '🎮 O\'yinlarni ochish', web_app: { url: URL_ } };
const welcome = 'Salom! Bu bot orqali eski Nokia (J2ME, .jar) o\'yinlarini telefoningizda o\'ynashingiz mumkin.\n\n' +
  '1. Pastdagi tugmani bosing.\n2. "O\'yin qo\'shish" orqali .jar faylini tanlang.\n3. O\'ynang! Saqlanishlar qurilmangizda qoladi.';

async function main() {
  await api('setChatMenuButton', { menu_button: { type: 'web_app', text: 'O\'yinlar', web_app: { url: URL_ } } });
  await api('setMyCommands', { commands: [{ command: 'start', description: 'O\'yinlarni ochish' }] });
  console.log('Bot ishga tushdi');
  let offset = 0;
  for (;;) {
    let updates = [];
    try {
      updates = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
    } catch (e) {
      console.error(e.message);
      await new Promise(r => setTimeout(r, 3000));
      continue;
    }
    for (const u of updates) {
      offset = u.update_id + 1;
      const m = u.message;
      if (!m || !m.chat) continue;
      let text = welcome;
      if (m.document && /\.(jar|jad)$/i.test(m.document.file_name || '')) {
        text = 'Faylni avval telefoningizga yuklab oling (faylni bosing → Yuklab olish), so\'ng ilovada "O\'yin qo\'shish" orqali tanlang.';
      }
      await api('sendMessage', { chat_id: m.chat.id, text, reply_markup: { inline_keyboard: [[button]] } }).catch(e => console.error(e.message));
    }
  }
}
main();
