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

| Login | Dashboard |
| --- | --- |
| ![Login panel](docs/panel/login.png) | ![Dashboard](docs/panel/dashboard.png) |
| **File Browser** | **Terminal** |
| ![File Browser](docs/panel/files.png) | ![Terminal](docs/panel/terminal.png) |
| **Log Command** | **Kirim Pesan** |
| ![Log Command](docs/panel/logs.png) | ![Kirim Pesan](docs/panel/message.png) |
| **Sub-user** | **Advanced Settings** |
| ![Sub-user](docs/panel/users.png) | ![Advanced Settings](docs/panel/settings-advanced.png) |
| **Database panel** | |
| ![Database panel](docs/panel/settings-database.png) | |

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
    sticker.sticker.ts  ← .sticker / .s / .stc (gambar/GIF/WebP/video → stiker)
    tema.group.ts       ← .tema / .temagrup / .theme / .grouptheme (tema & wallpaper grup, khusus owner & bot admin)
    tourl.tools.ts      ← .tourl (upload media ke CDN → link)
    tts.tools.ts        ← .tts / .texttospeech / .ttsai (teks → audio Deepgram, pilih model)
    upsw.group.ts       ← .upsw / .gs (unggah Group Status: teks, media, atau keduanya)
    yhlink.utilities.ts ← .yhlink (pemendek URL via API YhLink)
data/                   ← yhmd.db + auth.db (otomatis dibuat, jangan di-commit)
```

## Kategori berbasis nama file

| File | Kategori | Menu |
|---|---|---|
| `basic.ts` | Basic | `.menu` `.menulist` `.ping` ... |
| `rvo.tools.ts` | Tools | `.rvo` |
| `ytdl.downloader.ts` | Downloader | `.ytdl` |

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

