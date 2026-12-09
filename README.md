# J2ME O'yinlar — Telegram Mini App

Eski Nokia telefonlarining Java o'yinlarini (`.jar` / `.jad`) to'g'ridan-to'g'ri Telegram ichida, telefonda o'ynash uchun ilova.
Hech qanday server kerak emas: emulyator butunlay brauzerda ishlaydi, o'yinlar va saqlanishlar foydalanuvchining qurilmasida (IndexedDB) qoladi.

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
  - sensorli ekran (pointer hodisalari);
  - kompyuter klaviaturasi.
- **Telegram bilan integratsiya:** Orqaga tugmasi, tebranish (HapticFeedback), xavfsiz hudud (safe area) va mavzu ranglari.
- **O'yin sozlamalari:** har bir o'yin uchun ekran o'lchamini tanlash mumkin (128×128 … 360×640).
- **Demo o'yin:** "Ilon" ilova bilan birga keladi (`demo/src`).

## Ishga tushirish (lokal)

Talablar: Node.js 18+, JDK 11+ (`javac`, `jar`). JDK faqat runtime kutubxonasini yig'ish uchun kerak.

Avval runtime (`rt.jar`) va demo o'yinni (`demo.jar`) yig'ing:

```bash
npm run build
```

So'ng serverni ishga tushiring:

```bash
npm run serve
```

Ilova http://localhost:8080/ manzilida ochiladi.

`public/` papkasidagi `rt.jar` va `demo.jar` allaqachon yig'ilgan. Faqat `rt/src` yoki `demo/src` o'zgarsa, qayta yig'ish kerak.

## Telegram'ga ulash

1. **Hosting.** `public/` papkasini istalgan HTTPS hostingga joylang, masalan GitHub Pages, Netlify, Vercel yoki Cloudflare Pages. Faqat statik fayllar kerak.
   GitHub Pages uchun tayyor sozlama bor (`.github/workflows/pages.yml`): repozitoriyda *Settings → Pages → Source: GitHub Actions* ni tanlang. Shundan keyin `main` ga har bir push saytni `https://<login>.github.io/<repo>/` manzilida yangilaydi.
2. **Bot.** [@BotFather](https://t.me/BotFather) orqali bot yarating: `/newbot`.
3. **Mini App.** BotFather'da `/newapp` (yoki *Bot Settings → Configure Mini App*) bo'limiga hosting manzilini kiriting.
4. **(Ixtiyoriy) Bot skripti.** Bu skript `/start` ga tugma bilan javob beradi va menyu tugmasini o'rnatadi. Uni ishga tushirish:

   ```bash
   BOT_TOKEN=123456:ABC... WEBAPP_URL=https://sizning-sayt.uz/ npm run bot
   ```

## Qanday foydalaniladi

1. Botda **O'yinlarni ochish** tugmasini bosing.
2. **O'yin qo'shish** → telefoningizdan `.jar` faylni tanlang. Agar `.jad` fayl ham bo'lsa, ikkalasini birga tanlang.
3. O'yin kartasini bosing. Ekran ostidagi tugmalar Nokia klaviaturasi kabi ishlaydi:
   - chap/o'ng soft-tugmalar;
   - yo'nalishlar va markaziy (FIRE) tugma;
   - `0–9`, `*` va `#`.
4. **⋮** menyusida quyidagilar bor:
   - qayta boshlash;
   - ekran o'lchami;
   - ovoz;
   - klaviatura ko'rinishi (to'liq / ixcham / yashirin);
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
| `public/js/audio.js` | WebAudio: MIDI sintez, tone, OTT |
| `public/js/storage.js` | IndexedDB: o'yinlar va saqlanishlar |
| `rt/src` | Java'da yozilgan CLDC/MIDP/Nokia klasslari (`public/rt.jar` ga yig'iladi) |
| `demo/src` | "Ilon" demo o'yini |
| `tests/` | JVM testlari (`npm test`) va MIDP muvofiqlik MIDlet'i (`tests/midlet`) |
| `bot/bot.js` | Telegram bot (ixtiyoriy) |

## Cheklovlar

- **Qo'llab-quvvatlanmaydigan API'lar.** Tarmoq (`Connector` — HTTP/SMS), Bluetooth, M3G/JSR-184 (3D), JSR-75 (fayl tizimi) va kamera hozircha yo'q. Bularni ishlatadigan o'yinlar xato berishi yoki shu qismlarni o'tkazib yuborishi mumkin.
- **Ishlab chiqaruvchi API'lari.** Samsung, Sony Ericsson, Siemens va Motorola'ga xos API'lar yo'q. Faqat Nokia API'lari mavjud.
- **Tezlik.** JVM interpretator rejimida ishlaydi. Oddiy 2D o'yinlar zamonaviy telefonda bemalol ishlaydi, juda og'ir o'yinlar sekinlashishi mumkin.
- **Mualliflik huquqi.** Faqat o'zingizga tegishli yoki tarqatish ruxsat etilgan o'yin fayllaridan foydalaning. Ilova bilan hech qanday tijoriy o'yin birga kelmaydi.
