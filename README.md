# J2ME O'yinlar — Telegram Mini App

Eski Nokia telefonlarining Java o'yinlarini (`.jar` / `.jad`) to'g'ridan-to'g'ri Telegram ichida, telefonda o'ynash uchun ilova.
Emulyator butunlay brauzerda ishlaydi. Kichik Node.js server Mini App'ni beradi va Telegram botini yuritadi.
O'yinlarni faqat admin qo'shadi: `.jar` faylni botga yuboradi, o'yin darhol hammaga ko'rinadi.
Bot yangi a'zolar haqida xabar beradi, hammaga reklama yuboradi va majburiy kanal obunasini tekshiradi. Ma'lumotlar Postgres'da (Neon) saqlanadi.
O'yin natijalari (RMS) qurilmada va foydalanuvchining Telegram hisobida (CloudStorage) saqlanadi.

## Imkoniyatlar

- **O'z JVM'imiz.** JavaScript'da yozilgan Java virtual mashinasi (CLDC 1.1) bor: barcha bytecode'lar, `long` (BigInt), istisnolar, oqimlar (threads), `synchronized`/`wait`/`notify`.
- **MIDP 2.0:**
  - `Canvas` va `GameCanvas`;
  - `Sprite`, `TiledLayer` va `LayerManager`;
  - `List`, `Form`, `Alert` va `TextBox`;
  - `Command` va soft-tugmalar;
  - RMS (`RecordStore`).
- **Nokia API:** `FullCanvas`, `DirectGraphics` (4444/565 piksel formatlari), `DeviceControl` (tebranish) va `Sound`.
- **Ovoz (MMAPI):** MIDI sintezatori, WAV/MP3, tone-sequence va Nokia ringtone (OTT).
- **Boshqaruv:**
  - ekrandagi telefon klaviaturasi (multi-touch);
  - sensorli ekran: o'yin teginishni tushunsa, teginish to'g'ridan-to'g'ri o'yinga boradi. Tushunmasa, surish strelka, bosish OK, pastki burchaklar soft-tugma bo'ladi. Ilova buni o'yin javobiga qarab o'zi aniqlaydi (⋮ → «Ekranga teginish» orqali qo'lda ham tanlash mumkin);
  - telefonni qiyalatish (akselerometr, JSR-256) — uni so'raydigan poyga o'yinlarida. Sensor bo'lmasa, uning o'rnini strelkalar bosadi;
  - kompyuter klaviaturasi.
- **Ekranni burish (⟳):** yonbosh chizilgan o'yinlar (masalan, Plants vs Zombies) uchun. Teginish va strelkalar ham birga buriladi, tanlov har bir o'yin uchun saqlanadi.
- **Telegram bilan integratsiya:** Orqaga tugmasi, tebranish (HapticFeedback), xavfsiz hudud (safe area) va mavzu ranglari.
- **O'yin sozlamalari:** har bir o'yin uchun ekran o'lchamini tanlash mumkin (128×128 … 360×640). Tanlov shu qurilmada eslab qolinadi.
- **Klaviatura rejimlari:** to'liq, ixcham, faqat strelkalar (eng katta ekran) va yashirin (faqat ekranga teginish).
- **Reyting va profil:** 1 daqiqa o'yin = 1 ball, taklif qilingan har bir yangi do'st = 20 ball. Haftalik va umumiy reyting. Botda: `/taklif`, `/reyting`.
- **Ochilmagan o'yinlar:** ilova xatoni serverga yuboradi, admin uni «Statistika» → «Ochilmagan o'yinlar» da ko'radi.
- **3D o'yinlar:** M3G (JSR-184) o'yinlari WebGL orqali ishlaydi.
- **Demo o'yin:** "Ilon" ilova bilan birga keladi (`demo/src`, `public/games/ilon.jar`).

## Admin panel (bot)

`ADMIN_IDS` da ko'rsatilgan foydalanuvchi botda `/admin` yoki `/start` bosganda pastda admin menyusi chiqadi:

| Tugma | Vazifasi |
| --- | --- |
| 🎮 O'yinlar | `.jar` faylni shu chatga yuborsangiz (yoki forward qilsangiz), o'yin qo'shiladi. Izohga nom yozsangiz, o'sha nom qo'yiladi. `.jad` bo'lsa, uni ham yuboring. Ro'yxatda har bir o'yinning nomini, standart ekran o'lchamini o'zgartirish, yashirish va o'chirish mumkin. Fayl 20 MB dan oshmasin (Telegram bot cheklovi). |
| 📢 Reklama | Istalgan xabar (matn, rasm, video, GIF, fayl) → ko'rinishini tekshirish → istasangiz havola tugmasi qo'shish → «Hammaga yuborish». Yuborish vaqtida jarayon ko'rinib turadi va uni to'xtatish mumkin. Botni bloklaganlar avtomatik belgilanadi. Server qayta ishga tushsa, yuborish davom etadi. |
| 📊 Statistika | Jami a'zolar, faollar, botni bloklaganlar, bugun va 7 kunda qo'shilganlar, eng ko'p o'ynalgan o'yinlar. |
| 📌 Majburiy kanallar | Botni kanalga **admin** qiling, so'ng «Kanal qo'shish» → kanaldan postni forward qiling yoki `@username` yozing. Obuna bo'lmagan foydalanuvchi botda ham, Mini App'da ham avval kanallar ro'yxatini ko'radi. Yopiq kanal uchun botga «Foydalanuvchi qo'shish» huquqini bering. |
| ⚙️ Sozlamalar | Yangi a'zo haqida xabarni yoqish/o'chirish, `/start` salomlashish matni. |
| 👮 Adminlar | Faqat asosiy adminlarda (`ADMIN_IDS`). «Admin qo'shish» → «Foydalanuvchini tanlash» tugmasi bilan odamni tanlang, yoki uning xabarini forward qiling, ID yoki @username yozing. Qo'shilgan admin o'yin, reklama, kanal va sozlamalarni boshqaradi, lekin boshqa adminlarni qo'sha olmaydi. 🗑 tugmasi adminlikdan oladi. Adminlar bazada saqlanadi, server qayta ishga tushsa ham yo'qolmaydi. |

Har bir yangi a'zo kelganda adminlarga ismi, username'i, ID'si va jami a'zolar soni yuboriladi.
`/id` — o'z Telegram ID'ingizni bilish, `/cancel` — boshlangan amalni bekor qilish.

O'yin fayllarining o'zi Telegram serverlarida saqlanadi. Bazada faqat ularning `file_id`'si bor. Fayllarni faqat Telegram ichida ochilgan va kanallarga obuna bo'lgan foydalanuvchi yuklab oladi. Buning uchun Telegram `initData` imzosi tekshiriladi.

Repozitoriydagi `public/games/` papkasiga qo'yilgan o'yinlar ham ro'yxatda turadi (masalan "Ilon" demo). Ularning sozlamalari `public/games/config.json` da:

```json
{
  "snake.jar": { "name": "Ilon 2", "width": 240, "height": 320, "order": 1 },
  "eski.jar": { "hidden": true }
}
```

Faqat tarqatish huquqi bor o'yinlarni qo'shing: eski o'yinlarning ko'pchiligi hali ham mualliflik huquqi bilan himoyalangan.

## Ishga tushirish (lokal)

Talablar: Node.js 20.12+, JDK 11+ (`javac`, `jar`). JDK faqat runtime kutubxonasini yig'ish uchun kerak.

Avval runtime (`rt.jar`), demo o'yin va o'yinlar ro'yxatini yig'ing:

```bash
npm run build:all
```

So'ng serverni ishga tushiring:

```bash
npm run serve
```

Ilova http://localhost:8080/ manzilida ochiladi (faqat sayt, botsiz).

Bot bilan to'liq server:

```bash
npm install
cp .env.example .env   # BOT_TOKEN, DATABASE_URL, ADMIN_IDS ni to'ldiring
npm start
```

`PUBLIC_URL` bo'sh bo'lsa, bot long-polling bilan ishlaydi (lokal sinov uchun qulay). `.env` gitga yuklanmaydi.

`public/rt.jar` va `public/games/ilon.jar` allaqachon yig'ilgan. Faqat `rt/src` yoki `demo/src` o'zgarsa, qayta yig'ish kerak. Yangi o'yin qo'shilganda ro'yxatni yangilash uchun `npm run catalog` yetarli.

## Telegram'ga ulash (Render + Neon)

1. **Bot.** [@BotFather](https://t.me/BotFather) da `/newbot` bilan bot yarating va tokenni oling.
2. **Baza.** [Neon](https://neon.com) da bepul Postgres loyiha oching va **pooled** connection string'ni nusxalang. Jadvallar server birinchi marta ishga tushganda o'zi yaratiladi.
3. **Render.** *New → Web Service* → shu repozitoriy:
   - **Build Command:** `npm install && node tools/build-catalog.js`
   - **Start Command:** `node server/index.js`
   - **Environment Variables:**

     | Nomi | Qiymati |
     | --- | --- |
     | `BOT_TOKEN` | BotFather bergan token |
     | `DATABASE_URL` | Neon connection string |
     | `ADMIN_IDS` | Admin(lar)ning Telegram ID'si, vergul bilan. ID'ni bilish uchun botga `/id` yuboring. |

   `PUBLIC_URL` shart emas: Render `RENDER_EXTERNAL_URL` ni o'zi beradi va server webhook'ni o'zi o'rnatadi.
   Bepul tarifda server 15 daqiqa so'rovsiz qolsa uxlaydi. Shuning uchun u o'ziga har 10 daqiqada so'rov yuboradi. Buni o'chirish uchun `KEEP_AWAKE=0` qo'ying.
   Tekshirish: `https://<servis>.onrender.com/health?tg` ochilsa, `"bot": "webhook"` va `"error": null` bo'lishi kerak. Aks holda `error` da sababi yoziladi (token noto'g'ri, bazaga ulanib bo'lmadi va h.k.), `webhook.lastError` da esa Telegram serverga yetib bora olmagani sababi.
4. **Mini App.** BotFather'da *Bot Settings → Configure Mini App* (yoki `/newapp`) ga servis manzilini kiriting, masalan `https://nokia-mini-app.onrender.com/`. Bot menyu tugmasini o'zi o'rnatadi.

`public/` papkasini statik hostingga (GitHub Pages, `.github/workflows/pages.yml`) ham qo'yish mumkin. Lekin u holda bot, majburiy obuna va bot orqali qo'shilgan o'yinlar bo'lmaydi, faqat `public/games/` dagi o'yinlar ko'rinadi.

## Qanday foydalaniladi

1. Botda **O'yinlarni ochish** tugmasini bosing.
2. Ro'yxatdan o'yinni tanlang.
3. O'yin kartasini bosing. Ekran ostidagi tugmalar Nokia klaviaturasi kabi ishlaydi:
   - chap/o'ng soft-tugmalar;
   - yo'nalishlar va markaziy (FIRE) tugma;
   - `0–9`, `*` va `#`.
4. **⋮** menyusida quyidagilar bor:
   - qayta boshlash;
   - ekran o'lchami;
   - ovoz;
   - klaviatura ko'rinishi (to'liq / ixcham / faqat strelkalar / yashirin);
   - jurnal (log).

Agar o'yin noto'g'ri ko'rinsa yoki boshlanmasa, avval **ekran o'lchamini** o'zgartirib ko'ring. Ko'p Nokia o'yinlari quyidagi o'lchamlar uchun chiqarilgan:

| O'lcham | Telefonlar |
| --- | --- |
| 128×128 | Series 40 |
| 128×160 | Series 40 |
| 176×208 | Series 60 |
| 240×320 | Series 40 v3+ / S60 v3 |

### Kompyuter klaviaturasi

| Tugma | Vazifa |
| --- | --- |
| Strelkalar / WASD | yo'nalishlar |
| Enter / Space | FIRE |
| F1 / Q / `[` | chap soft-tugma |
| F2 / E / `]` | o'ng soft-tugma |
| 0–9, *, # | raqamlar |
| Backspace | C (tozalash) |

## Tuzilishi

| Yo'l | Mazmuni |
| --- | --- |
| `public/index.html`, `css/`, `js/app.js` | Mini App interfeysi: kutubxona, o'yin ekrani, klaviatura |
| `public/js/emulator.js` | Emulyator: JAR o'qish, displey, soft-tugmalar, yuqori darajadagi ekranlar |
| `public/js/vm/jvm.js` | JVM interpretatori va oqimlar rejalashtiruvchisi |
| `public/js/vm/natives-*.js` | `java.lang` va MIDP native metodlari (Canvas2D grafika) |
| `public/js/vm/m3g.js`, `m3g-gl.js` | 3D dvigatel: M3G (JSR-184) obyektlari, `.m3g` fayllar va WebGL chizish |
| `public/js/vm/sensor.js`, `js/tilt.js` | Akselerometr (JSR-256) va telefon qiyaligini o'qish |
| `public/js/vm/stubs.js` | Telefonning boshqa API'lari (Bluetooth, SMS, fayllar...): o'yin yuklanadi, xizmat esa "mavjud emas" deb javob beradi |
| `public/js/touch.js` | O'yin nimaga javob berishini aniqlash: teginish, strelkalar yoki faqat raqamli tugmalar |
| `public/js/audio.js` | WebAudio: MIDI sintez, tone, OTT |
| `public/js/storage.js` | Saqlanishlar: IndexedDB + Telegram CloudStorage |
| `public/games/` | O'yinlar (`.jar`/`.jad`), `catalog.json` va ikonkalar |
| `tools/build-catalog.js` | `public/games/` dan o'yinlar ro'yxatini yig'adi |
| `rt/src` | Java'da yozilgan CLDC/MIDP/Nokia klasslari (`public/rt.jar` ga yig'iladi) |
| `demo/src` | "Ilon" demo o'yini |
| `tests/` | JVM testlari (`npm test`), MIDP muvofiqlik MIDlet'i (`tests/midlet`) va tezlik testi (`tests/bench`) |
| `server/index.js` | HTTP server: Mini App fayllari, `/api/*`, bot webhook'i |
| `server/bot.js` | Bot: salomlashish, majburiy obuna, admin panel, reklama |
| `server/db.js` | Postgres (Neon): a'zolar, o'yinlar, kanallar, sozlamalar, reklamalar |
| `server/access.js` | Telegram `initData` imzosini va kanal obunasini tekshirish |

## Cheklovlar

- **Qo'llab-quvvatlanmaydigan API'lar.** Tarmoq (`Connector` — HTTP/SMS), Bluetooth, JSR-75 (fayl tizimi) va kamera yo'q: o'yin ularni so'rasa, "mavjud emas" degan javob oladi. Serverga ulanishni talab qiladigan onlayn o'yinlar shuning uchun boshlanmaydi. Boshqa 3D dvigatellar (Mascot Capsule) qo'llanmaydi.
- **Ishlab chiqaruvchi API'lari.** Samsung, Sony Ericsson, Siemens va Motorola'ga xos API'lar yo'q. Faqat Nokia API'lari mavjud.
- **Tezlik.** JVM interpretator rejimida ishlaydi. Oddiy 2D o'yinlar zamonaviy telefonda bemalol ishlaydi, juda og'ir o'yinlar sekinlashishi mumkin.
- **Mualliflik huquqi.** Faqat o'zingizga tegishli yoki tarqatish ruxsat etilgan o'yin fayllaridan foydalaning. Ilova bilan hech qanday tijoriy o'yin birga kelmaydi.
