// Telegram bot: welcome + mandatory subscription for users; admin panel for games, ads, channels, stats and settings.
import * as db from './db.js';
import { esc, sleep } from './telegram.js';
import { inspectJar, inspectJad } from './games.js';
import { missingChannels, channelUrl, clearSubscriptionCache, forgetSubscription } from './access.js';

const MAX_FILE = 20 * 1024 * 1024; // Bot API download limit
const PAGE = 8;
const SIZES = ['128x128', '128x160', '176x208', '176x220', '240x320', '320x240', '360x640'];
const DEFAULT_WELCOME = 'Salom! 👋\n\nBu yerda eski Nokia telefonlarining o\'yinlarini to\'g\'ridan-to\'g\'ri Telegram\'da o\'ynashingiz mumkin.\n\nPastdagi tugmani bosing va o\'yinni tanlang.';

const B = {
  games: '🎮 O\'yinlar', ad: '📢 Reklama', stats: '📊 Statistika',
  channels: '📌 Majburiy kanallar', settings: '⚙️ Sozlamalar', help: '❓ Yordam', admins: '👮 Adminlar',
};
const PICK_USER = '👤 Foydalanuvchini tanlash', CANCEL = 'Bekor qilish';
const USER_COMMANDS = [{ command: 'start', description: 'Boshlash' }, { command: 'taklif', description: 'Do\'stlarni taklif qilish' }, { command: 'reyting', description: 'Eng faol o\'yinchilar' }];
const ADMIN_COMMANDS = [...USER_COMMANDS, { command: 'admin', description: 'Admin panel' }, { command: 'id', description: 'Telegram ID' }];

// owners: main admins from ADMIN_IDS (they manage the other admins); admins: owners + admins added in the bot (shared, updated here)
export function createBot({ api, owners, admins, webAppUrl, log = console }) {
  owners = owners || new Set(admins);
  const state = new Map(); // adminId -> pending step
  let me = null;
  let broadcastRunning = false;
  const stopRequested = new Set();

  const isAdmin = (id) => admins.has(id);
  const isOwner = (id) => owners.has(id);
  const adminKb = (id) => ({ keyboard: [[{ text: B.games }, { text: B.ad }], [{ text: B.stats }, { text: B.channels }], [{ text: B.settings }, { text: B.help }],
    ...(isOwner(id) ? [[{ text: B.admins }]] : [])], resize_keyboard: true, is_persistent: true });
  const send = (chat_id, text, extra = {}) => api.sendMessage({ chat_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });
  const edit = async (chat_id, message_id, text, extra = {}) => {
    try { await api.editMessageText({ chat_id, message_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }); }
    catch (e) { if (!/not modified/.test(e.description || '')) throw e; }
  };
  const userLink = (u) => `<a href="tg://user?id=${u.id}">${esc([u.first_name, u.last_name].filter(Boolean).join(' ') || 'Foydalanuvchi')}</a>`;
  const openButton = () => ({ inline_keyboard: [
    [{ text: '🎮 O\'yinlarni ochish', web_app: { url: webAppUrl } }],
    [{ text: '👥 Do\'stlarni taklif qilish', callback_data: 'ref' }, { text: '🏆 Reyting', callback_data: 'top' }],
  ] });
  const refLink = (id) => `https://t.me/${me.username}?start=ref_${id}`;

  async function setup() {
    me = await api.getMe();
    try { await api.setChatMenuButton({ menu_button: { type: 'web_app', text: 'O\'yinlar', web_app: { url: webAppUrl } } }); } catch (e) { log.warn('menu button:', e.message); }
    try { await api.setMyCommands({ commands: USER_COMMANDS }); } catch (e) { /* ignore */ }
    for (const a of await db.listAdmins()) admins.add(a.id);
    for (const id of admins) await adminCommands(id, true);
    return me;
  }

  async function adminCommands(id, on) {
    try {
      if (on) await api.setMyCommands({ scope: { type: 'chat', chat_id: id }, commands: ADMIN_COMMANDS });
      else await api.deleteMyCommands({ scope: { type: 'chat', chat_id: id } });
    } catch (e) { /* the user has not started the bot yet */ }
  }

  // ------------------------------------------------------------ users
  // Registers the user; tells the admins about new members.
  async function registerUser(u, refBy) {
    if (!u || u.is_bot) return;
    const isNew = await db.touchUser(u);
    // an invitation only works for someone who was not in the bot before
    if (isNew && refBy && refBy !== u.id && await db.userById(refBy)) await db.setReferrer(u.id, refBy);
    if (isNew && !isAdmin(u.id) && (await db.getSetting('notify_join', '1')) === '1') {
      const total = await db.userCount();
      const text = `🆕 <b>Yangi a'zo</b>\n${userLink(u)}${u.username ? ' @' + esc(u.username) : ''}\nID: <code>${u.id}</code>\nJami a'zolar: <b>${total}</b>`;
      for (const a of admins) send(a, text).catch(() => {});
    }
  }

  // Called when the user is in every mandatory channel: credits whoever invited them.
  async function confirmReferral(u) {
    const refBy = await db.confirmReferral(u.id);
    if (!refBy) return;
    const n = await db.referralCount(refBy);
    send(refBy, `🎉 Do'stingiz ${esc(u.first_name || '')} qo'shildi: <b>+${db.POINTS_PER_FRIEND} ball</b>\nTaklif qilgan do'stlaringiz: <b>${n}</b>`).catch(() => {});
  }

  async function showReferral(chatId, userId) {
    const link = refLink(userId), n = await db.referralCount(userId);
    const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('🎮 Eski Nokia o\'yinlarini Telegram\'da o\'ynaymiz!')}`;
    return send(chatId, `👥 <b>Do'stlarni taklif qiling</b>\n\nHar bir yangi do'st uchun <b>${db.POINTS_PER_FRIEND} ball</b> olasiz. Do'stingiz havola orqali kirib, o'yinlar ro'yxatini ochganda hisoblanadi.\n\n` +
      `Sizning havolangiz:\n${link}\n\nTaklif qilganlaringiz: <b>${n}</b>`,
      { reply_markup: { inline_keyboard: [[{ text: '📤 Do\'stlarga yuborish', url: share }]] } });
  }

  async function showTop(chatId, userId) {
    const [top, mine] = await Promise.all([db.topPlayers(true, 10), db.playerRank(userId, true)]);
    const medal = (r) => ['🥇', '🥈', '🥉'][r - 1] || `${r}.`;
    const text = '🏆 <b>Haftalik reyting</b>\n\n' +
      (top.length ? top.map(p => `${medal(p.rank)} ${esc(p.first_name || 'O\'yinchi')} — <b>${p.points}</b> ball`).join('\n') : 'Hali hech kim ball to\'plamadi. Birinchi bo\'ling!') +
      `\n\nSiz: ${mine ? `<b>${mine.rank}-o'rin</b>, ${mine.points} ball` : 'hali ball yo\'q'}\n\n` +
      `<i>1 daqiqa o'yin = ${db.POINTS_PER_MINUTE} ball, 1 do'st = ${db.POINTS_PER_FRIEND} ball.</i>`;
    return send(chatId, text, { reply_markup: { inline_keyboard: [[{ text: '🎮 O\'ynash', web_app: { url: webAppUrl } }]] } });
  }

  async function gateMessage(missing) {
    const rows = missing.map(c => [{ text: '➕ ' + (c.title || 'Kanal'), url: channelUrl(c) }]).filter(r => r[0].url);
    rows.push([{ text: '✅ Obuna bo\'ldim', callback_data: 'check' }]);
    return { text: '📌 Botdan foydalanish uchun quyidagi kanallarga obuna bo\'ling, so\'ng <b>«Obuna bo\'ldim»</b> tugmasini bosing:', reply_markup: { inline_keyboard: rows } };
  }

  async function welcome(chatId, userId) {
    const missing = await missingChannels(api, userId, admins);
    if (missing.length) { const g = await gateMessage(missing); return send(chatId, g.text, { reply_markup: g.reply_markup }); }
    const text = await db.getSetting('welcome', DEFAULT_WELCOME);
    return api.sendMessage({ chat_id: chatId, text, reply_markup: openButton() });
  }

  // ------------------------------------------------------------ updates
  async function handleUpdate(up) {
    try {
      if (up.message) await onMessage(up.message);
      else if (up.callback_query) await onCallback(up.callback_query);
      else if (up.my_chat_member) await onMyChatMember(up.my_chat_member);
    } catch (e) {
      log.error('update failed:', e.stack || e.message);
    }
  }

  async function onMyChatMember(m) {
    if (m.chat.type !== 'private') return;
    const st = m.new_chat_member.status;
    if (st === 'kicked') await db.setBlocked(m.from.id, true);
    else if (st === 'member') await db.setBlocked(m.from.id, false);
  }

  async function onMessage(msg) {
    if (msg.chat.type !== 'private' || !msg.from) return;
    const u = msg.from;
    const text = msg.text || '';
    const ref = /^\/start ref_(\d{1,15})$/.exec(text);
    await registerUser(u, ref ? +ref[1] : null);
    if (text === '/taklif') return showReferral(msg.chat.id, u.id);
    if (text === '/reyting') return showTop(msg.chat.id, u.id);
    if (text === '/id') return send(msg.chat.id, `Sizning Telegram ID: <code>${u.id}</code>`);
    if (isAdmin(u.id)) { const handled = await onAdminMessage(msg); if (handled) return; }
    return welcome(msg.chat.id, u.id);
  }

  async function onCallback(cq) {
    const data = cq.data || '';
    const chatId = cq.message && cq.message.chat.id, msgId = cq.message && cq.message.message_id;
    const answer = (text, alert) => api.answerCallbackQuery({ callback_query_id: cq.id, text, show_alert: !!alert }).catch(() => {});
    if (data === 'check') {
      forgetSubscription(cq.from.id);
      const missing = await missingChannels(api, cq.from.id, admins);
      if (missing.length) {
        await answer('Hali hamma kanallarga obuna bo\'lmadingiz', true);
        const g = await gateMessage(missing);
        if (chatId) await edit(chatId, msgId, g.text, { reply_markup: g.reply_markup });
        return;
      }
      await answer('Rahmat! ✅');
      if (chatId) { await api.deleteMessage({ chat_id: chatId, message_id: msgId }).catch(() => {}); await welcome(chatId, cq.from.id); }
      return;
    }
    if (data === 'ref') { await answer(); return chatId && showReferral(chatId, cq.from.id); }
    if (data === 'top') { await answer(); return chatId && showTop(chatId, cq.from.id); }
    if (!isAdmin(cq.from.id)) return answer();
    await onAdminCallback(cq, data, chatId, msgId, answer);
  }

  // ------------------------------------------------------------ admin: messages
  async function onAdminMessage(msg) {
    const id = msg.from.id, chat = msg.chat.id, text = msg.text || '';
    const st = state.get(id);

    if (text === '/admin' || text === '/start') {
      state.delete(id);
      if (text === '/start') await welcome(chat, id);
      await send(chat, '🛠 <b>Admin panel</b>\nO\'yin qo\'shish uchun <b>.jar</b> faylni shu chatga yuboring.', { reply_markup: adminKb(id) });
      return true;
    }
    if (text === '/cancel' || text === CANCEL) { state.delete(id); await send(chat, 'Bekor qilindi.', { reply_markup: adminKb(id) }); return true; }

    // menu buttons always work, whatever step was pending
    if (Object.values(B).includes(text)) { state.delete(id); return onMenu(msg); }

    // documents: .jar adds a game, .jad completes one
    if (msg.document && (!st || st.mode !== 'broadcast')) {
      const name = (msg.document.file_name || '').toLowerCase();
      if (name.endsWith('.jar') || msg.document.mime_type === 'application/java-archive') { await addGameFromDoc(msg); return true; }
      if (name.endsWith('.jad')) { await attachJad(msg); return true; }
    }

    if (st) {
      if (st.mode === 'rename' && text) {
        state.delete(id);
        await db.updateGame(st.gameId, { name: text.slice(0, 80) });
        await send(chat, '✅ Nomi o\'zgartirildi.');
        await showGame(chat, null, st.gameId);
        return true;
      }
      if (st.mode === 'broadcast') {
        state.set(id, { mode: 'broadcast_ready', draft: { from_chat_id: chat, message_id: msg.message_id, reply_markup: null } });
        await previewBroadcast(chat, state.get(id).draft);
        return true;
      }
      if (st.mode === 'broadcast_button' && text) {
        const m = text.match(/^(.+?)\s*[-|–—]\s*(https?:\/\/\S+|t\.me\/\S+)\s*$/);
        if (!m) { await send(chat, 'Format: <code>Tugma matni - https://havola</code>'); return true; }
        const url = m[2].startsWith('http') ? m[2] : 'https://' + m[2];
        const kb = st.draft.reply_markup || { inline_keyboard: [] };
        kb.inline_keyboard.push([{ text: m[1].slice(0, 60), url }]);
        st.draft.reply_markup = kb;
        st.mode = 'broadcast_ready';
        await previewBroadcast(chat, st.draft);
        return true;
      }
      if (st.mode === 'channel') { await addChannelFrom(msg); return true; }
      if (st.mode === 'admin_add') { await addAdminFrom(msg); return true; }
      if (st.mode === 'welcome' && text) {
        state.delete(id);
        await db.setSetting('welcome', text.slice(0, 3500));
        await send(chat, '✅ Salomlashish matni saqlandi. Ko\'rinishi:');
        await welcome(chat, id);
        return true;
      }
    }

    return false;
  }

  async function onMenu(msg) {
    const id = msg.from.id, chat = msg.chat.id;
    switch (msg.text) {
      case B.games: await showGames(chat, null, 0); return true;
      case B.ad:
        state.set(id, { mode: 'broadcast' });
        await send(chat, '📢 Hammaga yuboriladigan xabarni yuboring: matn, rasm, video, GIF yoki fayl (izohi bilan).\n\nBekor qilish: /cancel');
        return true;
      case B.stats: await showStats(chat); return true;
      case B.channels: await showChannels(chat, null); return true;
      case B.settings: await showSettings(chat, null); return true;
      case B.help: await send(chat, HELP); return true;
      case B.admins:
        if (!isOwner(id)) { await send(chat, 'Adminlarni faqat asosiy admin boshqaradi.'); return true; }
        await showAdmins(chat, null); return true;
    }
    return false;
  }

  // ------------------------------------------------------------ admin: callbacks
  async function onAdminCallback(cq, data, chat, msgId, answer) {
    const [k, a, b] = data.split(':');
    const id = cq.from.id;
    switch (k) {
      case 'gl': await answer(); return showGames(chat, msgId, +a || 0);
      case 'g': await answer(); return showGame(chat, msgId, +a);
      case 'gr': state.set(id, { mode: 'rename', gameId: +a }); await answer(); return send(chat, '✏️ Yangi nomni yozing (bekor qilish: /cancel):');
      case 'gs': {
        await answer();
        const rows = [];
        for (let i = 0; i < SIZES.length; i += 3) rows.push(SIZES.slice(i, i + 3).map(s => ({ text: s.replace('x', '×'), callback_data: `gz:${a}:${s}` })));
        rows.push([{ text: '⬅️ Orqaga', callback_data: `g:${a}` }]);
        return edit(chat, msgId, '📐 Standart ekran o\'lchamini tanlang (o\'yinchilar ilovada o\'zlari ham o\'zgartira oladi):', { reply_markup: { inline_keyboard: rows } });
      }
      case 'gz': { const [w, h] = b.split('x').map(Number); await db.updateGame(+a, { width: w, height: h }); await answer('✅ ' + w + '×' + h); return showGame(chat, msgId, +a); }
      case 'gh': { const g = await db.gameById(+a); if (!g) return answer('Topilmadi'); await db.updateGame(g.id, { hidden: !g.hidden }); await answer(g.hidden ? 'Ko\'rsatilmoqda' : 'Yashirildi'); return showGame(chat, msgId, g.id); }
      case 'gd': await answer(); return edit(chat, msgId, '🗑 Bu o\'yin o\'chirilsinmi?', { reply_markup: { inline_keyboard: [[{ text: 'Ha, o\'chirish', callback_data: `gx:${a}` }, { text: 'Yo\'q', callback_data: `g:${a}` }]] } });
      case 'gx': await db.deleteGame(+a); await answer('O\'chirildi'); return showGames(chat, msgId, 0);

      case 'chd': await db.deleteChannel(+a); clearSubscriptionCache(); await answer('O\'chirildi'); return showChannels(chat, msgId);
      case 'cha':
        state.set(id, { mode: 'channel' });
        await answer();
        return send(chat, '➕ <b>Kanal qo\'shish</b>\n\n1. Botni kanalga <b>admin</b> qilib qo\'shing (yopiq kanal uchun «Foydalanuvchi qo\'shish» huquqi bilan).\n2. Kanaldan istalgan postni shu yerga <b>forward</b> qiling yoki ochiq kanal <b>@username</b> ini yozing.\n\nBekor qilish: /cancel');

      case 'bcb': { const st = state.get(id); if (!st || !st.draft) return answer('Xabar topilmadi', true); st.mode = 'broadcast_button'; await answer(); return send(chat, '🔗 Tugmani shunday yozing:\n<code>Kanalga o\'tish - https://t.me/kanal</code>'); }
      case 'bcy': {
        const st = state.get(id);
        if (!st || !st.draft) return answer('Xabar topilmadi', true);
        if (broadcastRunning) return answer('Boshqa reklama yuborilmoqda, tugashini kuting', true);
        state.delete(id);
        await answer('Yuborish boshlandi');
        await api.editMessageReplyMarkup({ chat_id: chat, message_id: msgId, reply_markup: { inline_keyboard: [] } }).catch(() => {});
        return startBroadcast(id, chat, st.draft);
      }
      case 'bcn': state.delete(id); await answer('Bekor qilindi'); return edit(chat, msgId, '❌ Reklama bekor qilindi.');
      case 'bcs': stopRequested.add(+a); return answer('To\'xtatilmoqda…');

      case 'ada': case 'adr': case 'adx': case 'adl':
        if (!isOwner(id)) return answer('Faqat asosiy admin uchun', true);
        if (k === 'adl') { await answer(); return showAdmins(chat, msgId); }
        if (k === 'ada') {
          state.set(id, { mode: 'admin_add' });
          await answer();
          return send(chat, '👮 <b>Admin qo\'shish</b>\n\nPastdagi <b>«' + PICK_USER + '»</b> tugmasi bilan odamni tanlang. Yoki uning xabarini forward qiling, Telegram ID sini yoki @username ini yozing.\n\n' +
            '<i>U botga kamida bir marta /start bosgan bo\'lishi kerak.</i>',
            { reply_markup: { keyboard: [[{ text: PICK_USER, request_users: { request_id: 1, user_is_bot: false, max_quantity: 1 } }], [{ text: CANCEL }]], resize_keyboard: true, one_time_keyboard: true } });
        }
        if (k === 'adr') {
          const u = await db.userById(+a);
          await answer();
          return edit(chat, msgId, `🗑 ${u ? userLink(u) : '<code>' + esc(a) + '</code>'} adminlikdan olinsinmi?`,
            { reply_markup: { inline_keyboard: [[{ text: 'Ha, olib tashlash', callback_data: `adx:${a}` }, { text: 'Yo\'q', callback_data: 'adl' }]] } });
        }
        if (k === 'adx') {
          const target = +a;
          if (isOwner(target)) return answer('Asosiy adminni bu yerdan olib bo\'lmaydi', true);
          await db.removeAdmin(target);
          admins.delete(target);
          state.delete(target);
          forgetSubscription(target);
          await adminCommands(target, false);
          send(target, 'ℹ️ Siz endi admin emassiz.', { reply_markup: { remove_keyboard: true } }).catch(() => {});
          await answer('Olib tashlandi');
          return showAdmins(chat, msgId);
        }
        return answer();

      case 'sn': { const on = (await db.getSetting('notify_join', '1')) === '1'; await db.setSetting('notify_join', on ? '0' : '1'); await answer(); return showSettings(chat, msgId); }
      case 'sw': state.set(id, { mode: 'welcome' }); await answer(); return send(chat, '✏️ /start bosilganda chiqadigan yangi matnni yozing (bekor qilish: /cancel):');
      case 'er': await answer(); return showGameErrors(chat);
      case 'ex': await db.clearGameErrors(); await answer('Tozalandi'); return edit(chat, msgId, '✅ Xatolar ro\'yxati tozalandi.');
      case 'sr': await db.setSetting('welcome', DEFAULT_WELCOME); await answer('Standart matn tiklandi'); return showSettings(chat, msgId);
    }
    return answer();
  }

  // ------------------------------------------------------------ admin: games
  async function addGameFromDoc(msg) {
    const d = msg.document, chat = msg.chat.id;
    if (d.file_size > MAX_FILE) return send(chat, '❌ Fayl 20 MB dan katta. Telegram botlari bunday faylni yuklab ololmaydi.');
    const wait = await send(chat, '⏳ O\'yin tekshirilmoqda…');
    try {
      const bytes = await api.download(d.file_id);
      const info = await inspectJar(bytes);
      const fallbackName = (d.file_name || 'O\'yin').replace(/\.jar$/i, '');
      const captionName = (msg.caption || '').trim().split('\n')[0].slice(0, 80);
      const g = await db.addGame({
        name: captionName || info.name || fallbackName, vendor: info.vendor, version: info.version,
        file_id: d.file_id, file_unique_id: d.file_unique_id, file_name: d.file_name, size: d.file_size || bytes.length,
        icon: info.icon, width: info.width, height: info.height, added_by: msg.from.id,
      });
      await api.deleteMessage({ chat_id: chat, message_id: wait.message_id }).catch(() => {});
      await send(chat, g.inserted ? `✅ <b>${esc(g.name)}</b> qo'shildi va hammaga ko'rinadi.` : `ℹ️ <b>${esc(g.name)}</b> avval qo'shilgan edi (yana ko'rinadigan qilindi).`);
      return showGame(chat, null, g.id);
    } catch (e) {
      log.warn('add game:', e.message);
      return edit(chat, wait.message_id, '❌ Qo\'shib bo\'lmadi: ' + esc(e.message));
    }
  }

  async function attachJad(msg) {
    const chat = msg.chat.id;
    try {
      const text = new TextDecoder().decode(await api.download(msg.document.file_id));
      const jad = inspectJad(text);
      const games = await db.all('select id, name, file_name from games order by added_at desc limit 50');
      const g = games.find(x => jad.jarUrl && x.file_name && x.file_name.toLowerCase() === jad.jarUrl.toLowerCase())
        || games.find(x => jad.name && x.name === jad.name);
      if (!g) return send(chat, '❌ Bu .jad ga mos o\'yin topilmadi. Avval .jar faylni yuboring.');
      await db.updateGame(g.id, { jad_file_id: msg.document.file_id });
      return send(chat, `✅ .jad fayl <b>${esc(g.name)}</b> o'yiniga biriktirildi.`);
    } catch (e) { return send(chat, '❌ ' + esc(e.message)); }
  }

  async function showGames(chat, msgId, page) {
    const games = await db.listGames(true);
    const pages = Math.max(1, Math.ceil(games.length / PAGE));
    page = Math.min(Math.max(0, page), pages - 1);
    const rows = games.slice(page * PAGE, page * PAGE + PAGE).map(g => [{ text: `${g.hidden ? '🙈' : '🎮'} ${g.name} · ${g.plays}▶`, callback_data: `g:${g.id}` }]);
    if (pages > 1) rows.push([
      { text: '⬅️', callback_data: `gl:${page - 1}` }, { text: `${page + 1}/${pages}`, callback_data: `gl:${page}` }, { text: '➡️', callback_data: `gl:${page + 1}` }]);
    const text = `🎮 <b>O'yinlar: ${games.length} ta</b>\n\nYangi o'yin qo'shish uchun <b>.jar</b> faylni shu chatga yuboring (izohiga nom yozsangiz, o'sha nom qo'yiladi). <b>.jad</b> fayl bo'lsa, uni ham yuboring.`;
    const extra = { reply_markup: { inline_keyboard: rows } };
    return msgId ? edit(chat, msgId, text, extra) : send(chat, text, extra);
  }

  async function showGame(chat, msgId, id) {
    const g = await db.gameById(id);
    if (!g) return msgId ? edit(chat, msgId, 'O\'yin topilmadi.') : send(chat, 'O\'yin topilmadi.');
    const text = [
      `🎮 <b>${esc(g.name)}</b>${g.hidden ? ' (yashirilgan)' : ''}`,
      g.vendor ? `Ishlab chiqaruvchi: ${esc(g.vendor)}` : '',
      `Fayl: ${esc(g.file_name || '')} · ${Math.round((g.size || 0) / 1024)} KB${g.jad_file_id ? ' + .jad' : ''}`,
      `Ekran: ${g.width}×${g.height}`,
      `O'ynalgan: ${g.plays} marta`,
    ].filter(Boolean).join('\n');
    const kb = { inline_keyboard: [
      [{ text: '✏️ Nomi', callback_data: `gr:${g.id}` }, { text: '📐 Ekran', callback_data: `gs:${g.id}` }],
      [{ text: g.hidden ? '👁 Ko\'rsatish' : '🙈 Yashirish', callback_data: `gh:${g.id}` }, { text: '🗑 O\'chirish', callback_data: `gd:${g.id}` }],
      [{ text: '⬅️ Ro\'yxat', callback_data: 'gl:0' }],
    ] };
    return msgId ? edit(chat, msgId, text, { reply_markup: kb }) : send(chat, text, { reply_markup: kb });
  }

  // ------------------------------------------------------------ admin: channels
  async function showChannels(chat, msgId) {
    const list = await db.listChannels();
    const text = list.length
      ? `📌 <b>Majburiy kanallar: ${list.length} ta</b>\nFoydalanuvchilar botdan va ilovadan foydalanishdan oldin shu kanallarga obuna bo'lishi kerak.\n\n` +
        list.map((c, i) => `${i + 1}. ${esc(c.title || '')} ${c.username ? '@' + esc(c.username) : '(yopiq)'}`).join('\n')
      : '📌 <b>Majburiy kanallar yo\'q.</b>\nKanal qo\'shsangiz, foydalanuvchilar avval unga obuna bo\'lishi kerak bo\'ladi.';
    const rows = list.map(c => [{ text: '🗑 ' + (c.title || c.chat_id), callback_data: `chd:${c.chat_id}` }]);
    rows.push([{ text: '➕ Kanal qo\'shish', callback_data: 'cha' }]);
    return msgId ? edit(chat, msgId, text, { reply_markup: { inline_keyboard: rows } }) : send(chat, text, { reply_markup: { inline_keyboard: rows } });
  }

  async function addChannelFrom(msg) {
    const chat = msg.chat.id;
    let target = null;
    const fo = msg.forward_origin;
    if (fo && fo.type === 'channel') target = fo.chat.id;
    else if (msg.forward_from_chat) target = msg.forward_from_chat.id;
    else if (msg.text) {
      const m = msg.text.trim().match(/^(?:https?:\/\/)?(?:t\.me\/|@)([A-Za-z0-9_]{4,})$/);
      if (m) target = '@' + m[1];
      else if (/^-100\d+$/.test(msg.text.trim())) target = +msg.text.trim();
    }
    if (!target) return send(chat, 'Kanaldan postni forward qiling yoki @username yozing. Bekor qilish: /cancel');
    try {
      const c = await api.getChat({ chat_id: target });
      if (c.type !== 'channel' && c.type !== 'supergroup') return send(chat, '❌ Bu kanal yoki guruh emas.');
      const bm = await api.getChatMember({ chat_id: c.id, user_id: me.id }).catch(() => null);
      if (!bm || bm.status !== 'administrator') return send(chat, `❌ Bot «${esc(c.title)}» da admin emas. Avval botni kanalga admin qilib qo'shing, keyin qayta urinib ko'ring.`);
      let invite = null;
      if (!c.username) {
        invite = c.invite_link || null;
        if (!invite) {
          try { invite = (await api.createChatInviteLink({ chat_id: c.id, name: 'Majburiy obuna' })).invite_link; }
          catch (e) { return send(chat, '❌ Yopiq kanal uchun taklif havolasi kerak: botga «Foydalanuvchi qo\'shish (Invite users)» huquqini bering.'); }
        }
      }
      await db.addChannel({ chat_id: c.id, title: c.title, username: c.username, invite_link: invite });
      clearSubscriptionCache();
      state.delete(msg.from.id);
      await send(chat, `✅ «${esc(c.title)}» majburiy kanallarga qo'shildi.`);
      return showChannels(chat, null);
    } catch (e) {
      return send(chat, '❌ Kanal topilmadi: ' + esc(e.description || e.message) + '\nBot kanalga qo\'shilganini tekshiring.');
    }
  }

  // ------------------------------------------------------------ admin: admins (main admins only)
  async function showAdmins(chat, msgId) {
    const added = (await db.listAdmins()).filter(a => !isOwner(a.id));
    const name = (u, id) => u && (u.first_name || u.username) ? userLink({ id, ...u }) + (u.username ? ' @' + esc(u.username) : '') : `<code>${id}</code>`;
    const lines = [];
    for (const id of owners) lines.push(`👑 ${name(await db.userById(id), id)} — asosiy admin`);
    for (const a of added) lines.push(`👮 ${name(a, a.id)}`);
    const text = `👮 <b>Adminlar: ${owners.size + added.length} ta</b>\n\n${lines.join('\n')}\n\n` +
      '<i>Adminlar o\'yin qo\'shadi, reklama yuboradi, kanallar va sozlamalarni boshqaradi. Admin qo\'shish va olib tashlash faqat 👑 asosiy adminda. ' +
      'Asosiy adminlar Render\'dagi ADMIN_IDS da yoziladi.</i>';
    const rows = added.map(a => [{ text: '🗑 ' + ([a.first_name, a.last_name].filter(Boolean).join(' ') || a.username || a.id), callback_data: `adr:${a.id}` }]);
    rows.push([{ text: '➕ Admin qo\'shish', callback_data: 'ada' }]);
    const extra = { reply_markup: { inline_keyboard: rows } };
    return msgId ? edit(chat, msgId, text, extra) : send(chat, text, extra);
  }

  async function addAdminFrom(msg) {
    const chat = msg.chat.id, owner = msg.from.id;
    let id = null, info = null;
    const fo = msg.forward_origin;
    if (msg.users_shared && msg.users_shared.users && msg.users_shared.users[0]) {
      const su = msg.users_shared.users[0];
      id = su.user_id; info = { first_name: su.first_name, last_name: su.last_name, username: su.username };
    } else if (fo && fo.type === 'user') { id = fo.sender_user.id; info = fo.sender_user; }
    else if (fo && fo.type === 'hidden_user') {
      return send(chat, '❌ Bu odam forward qilingan xabarlarda profilini yashirgan. Uning ID sini yozing (u botga /id yuborib bilib oladi) yoki «' + PICK_USER + '» tugmasidan foydalaning.');
    } else if (msg.forward_from) { id = msg.forward_from.id; info = msg.forward_from; }
    else if (msg.text) {
      const t = msg.text.trim();
      if (/^\d{4,15}$/.test(t)) id = +t;
      else {
        const m = t.match(/^(?:https?:\/\/)?(?:t\.me\/|@)([A-Za-z0-9_]{4,32})$/);
        if (m) {
          const u = await db.userByUsername(m[1]);
          if (!u) return send(chat, `❌ @${esc(m[1])} topilmadi. U avval botga /start bosishi kerak. Yoki uning ID sini yozing.`);
          id = +u.id; info = u;
        }
      }
    }
    if (!id) return send(chat, 'Odamni tanlang, xabarini forward qiling, ID yoki @username yozing. Bekor qilish: /cancel');
    if (info && info.is_bot) return send(chat, '❌ Botni admin qilib bo\'lmaydi.');
    state.delete(owner);
    const known = await db.userById(id);
    const who = userLink({ id, ...(known || {}), ...(info && info.first_name ? info : {}) });
    if (isOwner(id)) { await send(chat, `ℹ️ ${who} asosiy admin.`, { reply_markup: adminKb(owner) }); return showAdmins(chat, null); }
    if (admins.has(id)) { await send(chat, `ℹ️ ${who} allaqachon admin.`, { reply_markup: adminKb(owner) }); return showAdmins(chat, null); }
    await db.addAdmin(id, owner);
    admins.add(id);
    forgetSubscription(id);
    await adminCommands(id, true);
    let told = true;
    try {
      await send(id, '🛠 Siz botga <b>admin</b> etib tayinlandingiz.\nO\'yin qo\'shish uchun <b>.jar</b> faylni shu chatga yuboring. Yordam: «' + B.help + '».', { reply_markup: adminKb(id) });
    } catch (e) { told = false; }
    await send(chat, `✅ ${who} admin qilindi.` + (told ? '' : '\n<i>U botni hali ishga tushirmagan: /start bosganda admin panelni ko\'radi.</i>'), { reply_markup: adminKb(owner) });
    return showAdmins(chat, null);
  }

  // ------------------------------------------------------------ admin: stats & settings
  async function showStats(chat) {
    const s = await db.stats();
    const games = await db.all('select name, plays from games where not hidden order by plays desc limit 5');
    const gcount = (await db.one('select count(*) n from games')).n;
    const text = [
      '📊 <b>Statistika</b>',
      `👥 Jami a'zolar: <b>${s.total}</b>`,
      `✅ Faol (botni bloklamagan): ${s.active}`,
      `🚫 Botni bloklagan: ${s.blocked}`,
      `🆕 Bugun qo'shilgan: ${s.new_day} · 7 kunda: ${s.new_week}`,
      `👥 Taklif orqali kelgan: ${s.referred}`,
      `🕐 So'nggi 24 soatda faol: ${s.seen_day}`,
      `🎮 O'yinlar: ${gcount}`,
      games.length ? '\n<b>Eng ko\'p o\'ynalgan:</b>\n' + games.map((g, i) => `${i + 1}. ${esc(g.name)} — ${g.plays}`).join('\n') : '',
    ].filter(Boolean).join('\n');
    return send(chat, text, { reply_markup: { inline_keyboard: [[{ text: '⚠️ Ochilmagan o\'yinlar', callback_data: 'er' }]] } });
  }

  // Games that failed on players' phones, reported by the app.
  async function showGameErrors(chat) {
    const list = await db.listGameErrors();
    if (!list.length) return send(chat, '✅ Ochilmagan o\'yinlar haqida xabar yo\'q.');
    const lines = list.map(e => `• <b>${esc(e.name.slice(0, 60))}</b> (${e.count} marta)\n<code>${esc(e.error.slice(0, 80))}</code>`);
    return send(chat, '⚠️ <b>Ochilmagan o\'yinlar</b>\n\n' + lines.join('\n'), { reply_markup: { inline_keyboard: [[{ text: '🧹 Ro\'yxatni tozalash', callback_data: 'ex' }]] } });
  }

  async function showSettings(chat, msgId) {
    const notify = (await db.getSetting('notify_join', '1')) === '1';
    const text = '⚙️ <b>Sozlamalar</b>\n\nYangi a\'zo haqida xabar: ' + (notify ? '🔔 yoqilgan' : '🔕 o\'chirilgan');
    const kb = { inline_keyboard: [
      [{ text: notify ? '🔕 Yangi a\'zo xabarini o\'chirish' : '🔔 Yangi a\'zo xabarini yoqish', callback_data: 'sn' }],
      [{ text: '✏️ Salomlashish matnini o\'zgartirish', callback_data: 'sw' }],
      [{ text: '↩️ Standart salomlashish matni', callback_data: 'sr' }],
    ] };
    return msgId ? edit(chat, msgId, text, { reply_markup: kb }) : send(chat, text, { reply_markup: kb });
  }

  // ------------------------------------------------------------ admin: broadcast (ads)
  async function previewBroadcast(chat, draft) {
    await send(chat, '👀 <b>Ko\'rinishi:</b>');
    await api.copyMessage({ chat_id: chat, from_chat_id: draft.from_chat_id, message_id: draft.message_id, reply_markup: draft.reply_markup || undefined });
    const n = (await db.one('select count(*) n from users where not blocked')).n;
    return send(chat, `Bu xabar <b>${n}</b> ta a'zoga yuboriladi.`, { reply_markup: { inline_keyboard: [
      [{ text: '➕ Tugma qo\'shish', callback_data: 'bcb' }],
      [{ text: '✅ Hammaga yuborish', callback_data: 'bcy' }, { text: '❌ Bekor qilish', callback_data: 'bcn' }],
    ] } });
  }

  async function startBroadcast(adminId, chat, draft) {
    const total = +(await db.one('select count(*) n from users where not blocked')).n;
    const st = await send(chat, '📢 Reklama yuborilmoqda…');
    const b = await db.one(
      `insert into broadcasts (admin_id, from_chat_id, message_id, reply_markup, total, status_chat_id, status_message_id)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [adminId, draft.from_chat_id, draft.message_id, draft.reply_markup ? JSON.stringify(draft.reply_markup) : null, total, chat, st.message_id]);
    runBroadcast(b).catch(e => log.error('broadcast:', e.stack || e.message));
  }

  const progressText = (b, done) => `📢 Reklama ${done ? (b.status === 'stopped' ? '<b>to\'xtatildi</b>' : '<b>yuborildi</b> ✅') : 'yuborilmoqda…'}\n\n` +
    `✅ Yetkazildi: ${b.sent}\n🚫 Botni bloklaganlar: ${b.blocked}\n❌ Xato: ${b.failed}\nJami: ${b.sent + b.blocked + b.failed} / ${b.total}`;

  async function runBroadcast(b) {
    if (broadcastRunning) return;
    broadcastRunning = true;
    const stopKb = { inline_keyboard: [[{ text: '⛔ To\'xtatish', callback_data: `bcs:${b.id}` }]] };
    let lastUpdate = 0;
    const save = () => db.q('update broadcasts set last_user_id = $2, sent = $3, failed = $4, blocked = $5, status = $6 where id = $1',
      [b.id, b.last_user_id, b.sent, b.failed, b.blocked, b.status]);
    try {
      for (;;) {
        const batch = await db.all('select id from users where not blocked and id > $1 order by id limit 300', [b.last_user_id]);
        if (!batch.length || stopRequested.has(b.id)) break;
        for (const u of batch) {
          if (stopRequested.has(b.id)) break;
          try {
            await api.copyMessage({ chat_id: u.id, from_chat_id: b.from_chat_id, message_id: b.message_id, reply_markup: b.reply_markup || undefined }, 5);
            b.sent++;
          } catch (e) {
            if (e.code === 403 || /blocked|deactivated|chat not found|user not found/i.test(e.description || '')) { b.blocked++; await db.setBlocked(u.id, true); }
            else b.failed++;
          }
          b.last_user_id = +u.id;
          await sleep(40); // ~25 messages per second, under Telegram's limit
          if (Date.now() - lastUpdate > 4000) {
            lastUpdate = Date.now();
            await save();
            if (b.status_chat_id) await edit(b.status_chat_id, b.status_message_id, progressText(b, false), { reply_markup: stopKb }).catch(() => {});
          }
        }
      }
      b.status = stopRequested.has(b.id) ? 'stopped' : 'done';
      stopRequested.delete(b.id);
      await save();
      await db.q('update broadcasts set finished_at = now() where id = $1', [b.id]);
      if (b.status_chat_id) await edit(b.status_chat_id, b.status_message_id, progressText(b, true), { reply_markup: { inline_keyboard: [] } }).catch(() => {});
    } finally {
      broadcastRunning = false;
    }
  }

  // Continues ads that were interrupted by a server restart.
  async function resumeBroadcasts() {
    const list = await db.all('select * from broadcasts where status = \'running\' order by id');
    for (const b of list) {
      if (b.status_chat_id) send(b.status_chat_id, '♻️ Server qayta ishga tushdi, reklama yuborish davom ettirilmoqda.').catch(() => {});
      await runBroadcast(b);
    }
  }

  return { setup, handleUpdate, registerUser, confirmReferral, refLink, resumeBroadcasts, get me() { return me; } };
}

const HELP = `❓ <b>Admin uchun yordam</b>

🎮 <b>O'yin qo'shish:</b> .jar faylni shu chatga yuboring yoki forward qiling. Izohga nom yozsangiz, o'sha nom qo'yiladi. .jad bo'lsa, uni ham yuboring. Fayl 20 MB dan oshmasin.

📢 <b>Reklama:</b> «Reklama» → xabarni yuboring → istasangiz tugma qo'shing → «Hammaga yuborish». Yuborish vaqtida «To'xtatish» mumkin.

📌 <b>Majburiy kanal:</b> botni kanalga admin qiling → «Majburiy kanallar» → «Kanal qo'shish» → kanaldan post forward qiling.

⚙️ <b>Sozlamalar:</b> yangi a'zo haqida xabar va /start matni.

👮 <b>Adminlar</b> (faqat asosiy admin): «Adminlar» → «Admin qo'shish» → odamni tanlang. Olib tashlash uchun ro'yxatdagi 🗑 tugmasini bosing.

/admin — panelni ochish, /cancel — amalni bekor qilish, /id — Telegram ID.`;
