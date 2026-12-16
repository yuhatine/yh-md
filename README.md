# Yh-MD

Bot WhatsApp **multi-device** berbasis [Baileys](https://github.com/WhiskeySockets/Baileys) 7.x —
**plugin-based**, **ESM + TypeScript**, database **SQLite**.

[![Architecture diagram of yuhatine/yh-md](https://gitdiagram.com/yuhatine/yh-md/diagram.png)](https://gitdiagram.com/yuhatine/yh-md?utm_source=readme&utm_medium=picture)

## Mulai cepat

```bash
npm install
# edit yhmd.config.ts (pairing, nomor bot, owner)
npm start          # development / langsung jalan (tsx)
# produksi:
npm run build && npm run start:prod
```

Butuh **Node.js ≥ 20** (disarankan 22+). `better-sqlite3` memakai binary native; di Termux/Alpine
mungkin perlu `python3 make g++`.

Downloader YouTube (`.ytdl` `.yts` `.ytv`) memakai **yt-dlp + FFmpeg** di `PATH` (override lewat environment
`YTDLP_PATH` / `FFMPEG_PATH`; `YTDLP_JS_RUNTIME` opsional bila yt-dlp menuntut runtime JS seperti `node`). Kalau IP
server kena bot check YouTube ("Sign in to confirm you're not a bot"), ekspor cookies akun YouTube ke file Netscape
dan arahkan environment `YTDLP_COOKIES` ke file itu.

Screenshot web (`.ssweb`) merender halaman dengan **Google Chrome** (stabil) yang ada di server lewat
`playwright-core`; lokasi Chrome bisa dioverride lewat environment `CHROME_PATH`.

## Konfigurasi — `yhmd.config.ts`

Semua pengaturan ada di satu file: tipe pairing (`'qr'` / `'code'`), nomor bot, owner, prefix,
mode (`public`/`self`), cooldown, hot reload, versi WA, path database, pesan sistem, dst.

- `pairing.type: 'qr'` → QR tampil di terminal.
- `pairing.type: 'code'` → pairing code untuk `bot.number` tampil di terminal.
- `welcome: false` / `goodbye: false` → matikan pesan otomatis saat anggota masuk/keluar grup.

Kredensial tambahan (mis. `DEEPGRAM_API_KEY`) dibaca dari file `.env` di root proyek
(dimuat otomatis saat start, dan `.env` sudah masuk `.gitignore`).

## Web panel

Panel web (**Next.js 16**) untuk mengatur bot dari browser: file browser multi tab, terminal tmux,
log command, kirim pesan sebagai bot, admin control, sub-user dengan scope, dan pengaturan lengkap
(termasuk `yhmd.config.ts` dan ekspor/impor database panel). Kodenya ada di `web/` — lihat
[`web/README.md`](web/README.md). Default berjalan di `http://localhost:7710`.

### Screenshot

<details open>
<summary><b>🖥️ Desktop (1440 px)</b></summary>

| **Login** | **Dashboard** |
| --- | --- |
| ![Login panel](docs/panel/desktop/login.png) | ![Dashboard](docs/panel/desktop/dashboard.png) |
| **File Browser** | **Terminal** |
| ![File Browser](docs/panel/desktop/files.png) | ![Terminal](docs/panel/desktop/terminal.png) |
| **Log Command** | **Kirim Pesan** |
| ![Log Command](docs/panel/desktop/logs.png) | ![Kirim Pesan](docs/panel/desktop/message.png) |
| **Sub-user** | **Advanced Settings** |
| ![Sub-user](docs/panel/desktop/users.png) | ![Advanced Settings](docs/panel/desktop/settings-advanced.png) |
| **Database panel** | |
| ![Database panel](docs/panel/desktop/settings-database.png) | |

</details>

<details>
<summary><b>💻 Tablet (768 px)</b></summary>

| **Login** | **Dashboard** |
| --- | --- |
| <img src="docs/panel/tablet/login.png" width="360" alt="Login panel tablet"> | <img src="docs/panel/tablet/dashboard.png" width="360" alt="Dashboard tablet"> |
| **File Browser** | **Terminal** |
| <img src="docs/panel/tablet/files.png" width="360" alt="File Browser tablet"> | <img src="docs/panel/tablet/terminal.png" width="360" alt="Terminal tablet"> |
| **Log Command** | **Kirim Pesan** |
| <img src="docs/panel/tablet/logs.png" width="360" alt="Log Command tablet"> | <img src="docs/panel/tablet/message.png" width="360" alt="Kirim Pesan tablet"> |
| **Sub-user** | **Advanced Settings** |
| <img src="docs/panel/tablet/users.png" width="360" alt="Sub-user tablet"> | <img src="docs/panel/tablet/settings-advanced.png" width="360" alt="Advanced Settings tablet"> |
| **Database panel** | |
| <img src="docs/panel/tablet/settings-database.png" width="360" alt="Database panel tablet"> | |

</details>

<details>
<summary><b>📱 HP (390 px)</b></summary>

| **Login** | **Dashboard** | **File Browser** |
| --- | --- | --- |
| <img src="docs/panel/mobile/login.png" width="200" alt="Login panel HP"> | <img src="docs/panel/mobile/dashboard.png" width="200" alt="Dashboard HP"> | <img src="docs/panel/mobile/files.png" width="200" alt="File Browser HP"> |
| **Terminal** | **Log Command** | **Kirim Pesan** |
| <img src="docs/panel/mobile/terminal.png" width="200" alt="Terminal HP"> | <img src="docs/panel/mobile/logs.png" width="200" alt="Log Command HP"> | <img src="docs/panel/mobile/message.png" width="200" alt="Kirim Pesan HP"> |
| **Sub-user** | **Advanced Settings** | **Database panel** |
| <img src="docs/panel/mobile/users.png" width="200" alt="Sub-user HP"> | <img src="docs/panel/mobile/settings-advanced.png" width="200" alt="Advanced Settings HP"> | <img src="docs/panel/mobile/settings-database.png" width="200" alt="Database panel HP"> |

</details>

### Bahasa

UI panel tersedia dalam 5 bahasa: **Indonesia** (`id-ID`, default), **Melayu** (`ms-MY`), **Inggris**
(`en-US`), **Jepang** (`ja-JP`), dan **Mandarin** (`zh-CN`). Ganti lewat pemilih bahasa di sidebar
(bisa juga di halaman login) — pilihan disimpan di cookie `yh_locale` dan langsung berlaku tanpa
restart. Kode `my-MY` diterima sebagai alias `ms-MY`. Semua teks UI ada di satu kamus:
[`web/lib/i18n.ts`](web/lib/i18n.ts).

## Struktur

```
yhmd.config.ts          ← semua config
src/
  index.ts              ← bootstrap
  core/
    connection.ts       ← socket Baileys, pairing, reconnect
    handler.ts          ← routing command, permission, cooldown
    registry.ts         ← loader plugin (file-based) + hot reload
    serialize.ts        ← normalisasi pesan (LID/PN, quoted, reply/react)
    auth-store.ts       ← auth state Baileys di SQLite
    database.ts         ← settings, user, statistik (SQLite)
    plugin.ts           ← tipe Command / Plugin / Ctx
  plugins/
    _welcome.ts         ← stealth: welcome/goodbye otomatis saat anggota masuk/keluar (tanpa command)
    moderasi.group.ts   ← .kick .add .ban .unban (moderasi: owner/admin grup)
    afk.utilities.ts    ← .afk (auto berhenti saat kirim pesan, info alasan & durasi)
    audiosticker.sticker.ts ← .audiosticker (stiker bersuara, audio dari video/CDN/audio reply)
    basic.ts            ← .menu .menulist .ping .status .server .self .help .info
    brat.sticker.ts     ← .brat .bratvid (stiker teks brat statis/animasi)
    cursor.maker.ts     ← .cursor .kursor .web2animation (situs web → animasi cursor rebuild)
    exec.owner.ts       ← $ terminal, > / => exec Baileys (khusus owner)
    getpp.tools.ts      ← .getpp (foto profil via reply/mention/nomor)
    igreply.maker.ts    ← .igreply / .balasaninstagram (balasan story IG dari foto)
    imgconv.tools.ts    ← .imgconv / .toimg (konversi gambar ke format lain via ImageMagick, reply gambar atau URL)
    limit.owner.ts      ← .setlimit (limit command global / per user via reply/mention)
    mcstatus.tools.ts   ← .mcstatus (status server Minecraft Java/Bedrock)
    plugin.owner.ts     ← .getplugin .delplugin .addplugin .checkplugin (kelola file plugin, owner)
    rvo.tools.ts        ← .rvo (alias .readviewonce)
    ssweb.tools.ts      ← .ssweb / .ssw / .captureawebsite (screenshot halaman web: template desktop/tablet/handphone atau ukuran bebas)
    sticker.sticker.ts  ← .sticker / .s / .stc (gambar/GIF/WebP/video → stiker)
    tema.group.ts       ← .tema / .temagrup / .theme / .grouptheme (tema & wallpaper grup, khusus owner & bot admin)
    tourl.tools.ts      ← .tourl (upload media ke CDN → link)
    tts.tools.ts        ← .tts / .texttospeech / .ttsai (teks → audio Deepgram, pilih model)
    upsw.group.ts       ← .upsw / .gs (unggah Group Status: teks, media, atau keduanya)
    yhlink.utilities.ts ← .yhlink (pemendek URL via API YhLink)
    ytdl.downloader.ts  ← .ytdl (video + suara) .yts (suara saja, pilih format/kualitas) .ytv (video tanpa suara)
data/                   ← yhmd.db + auth.db (otomatis dibuat, jangan di-commit)
```

## Kategori berbasis nama file

| File | Kategori | Menu |
|---|---|---|
| `basic.ts` | Basic | `.menu` `.menulist` `.ping` ... |
| `rvo.tools.ts` | Tools | `.rvo` |
|| `ytdl.downloader.ts` | Downloader | `.ytdl` `.yts` `.ytv` |

Format: `<nama>.<kategori>.ts`. Tanpa kategori → nama file jadi kategori. File berawalan `_` adalah plugin **stealth**: tetap dimuat dan `setup()`-nya berjalan, tetapi command-nya tidak didaftarkan dan tidak muncul di menu.

## Membuat plugin

```ts
// src/plugins/hello.fun.ts  → kategori "Fun"
import { definePlugin } from '../core/plugin.js'

export default definePlugin({
  commands: [
    {
      name: 'hello',
      aliases: ['halo'],
      description: 'Menyapa',
      usage: 'hello [nama]',
      // owner, group, private, admin, botAdmin, cooldown, hidden, details — opsional
      async run({ m, text }) {
        await m.reply(`Halo ${text || m.pushName || 'kak'}!`)
      }
    }
  ]
})
```

Simpan file → otomatis ter-reload (jika `hotReload: true`). `ctx` berisi `sock`, `rt` (config, db,
registry), `m` (pesan), `args`, `text`, `prefix`, `isOwner`, `group`.

## Catatan

- Baileys 7 memakai **LID**; `serialize.ts` memetakan ke nomor (PN) bila memungkinkan, dan pengecekan
  owner/admin membandingkan semua id yang diketahui.
- Session tersimpan di `data/auth.db`. Hapus file itu untuk pairing ulang.
- Tidak ada message store, jadi retry untuk pesan gagal-dekripsi terbatas. Tambahkan store sendiri
  lewat opsi `getMessage` di `connection.ts` bila perlu.
- Bot WhatsApp tidak resmi: pakai nomor cadangan, risiko banned ditanggung sendiri.

## Lisensi

[MIT](LICENSE) © 2026 yuhatine

