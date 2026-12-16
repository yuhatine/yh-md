import { defineConfig } from './src/core/define-config.js'

/**
 * Yh-MD — konfigurasi utama.
 * Dikelola dari panel web (Advanced Settings) atau diedit manual di sini.
 * Nomor ditulis format internasional tanpa "+" (contoh: 6281234567890).
 */
export default defineConfig({
  bot: {
    name: 'Yh-MD',
    /** Nomor WhatsApp yang dijadikan bot (dipakai untuk pairing code) */
    number: '2250170140168'
  },

  pairing: {
    /** 'qr'   → scan QR di terminal
     *  'code' → pairing code via nomor bot (bot.number) */
    type: 'code',
    /** Opsional: pairing code custom, tepat 8 karakter A-Z / 0-9 */
    customCode: undefined
  },

  /** Daftar owner. Pesan dari akun bot sendiri (fromMe) selalu dianggap owner. */
  owners: [
    { name: 'yhtn', number: '6282250423696' }
  ],

  /** Prefix command. Boleh lebih dari satu, mis. ['.', '!', '/'] */
  prefixes: ['.'],

  /** 'public' → semua orang bisa pakai | 'self' → hanya owner.
   *  Bisa diubah saat runtime lewat command .self (tersimpan di SQLite). */
  mode: 'public',

  /** Cooldown default per user per command (ms). Owner tidak kena cooldown. */
  cooldownMs: 3000,
  timezone: 'Asia/Jakarta',

  autoRead: false,
  alwaysOnline: false,
  notifyOwnerOnStart: true,

  /** Pesan otomatis saat anggota masuk/keluar grup. false = matikan. */
  welcome: false,
  goodbye: false,

  /** Reload plugin otomatis saat file di src/plugins berubah */
  hotReload: true,

  /** Browser yang tampil di Perangkat Tertaut */
  browser: { platform: 'ubuntu', name: 'Chrome' },

  /** null = ambil versi WA Web terbaru otomatis. Contoh manual: [2, 3000, 1027934701] */
  waVersion: null,

  logLevel: 'info',
  /** Log internal Baileys. 'silent' disarankan kecuali debugging */
  baileysLogLevel: 'silent',

  paths: {
    database: 'data/yhmd.db',
    auth: 'data/auth.db'
  },

  /** Kunci API eksternal (disimpan di .env, jangan ditulis langsung di sini) */
  api: {
    jakyKey: process.env.JAKY_API_KEY ?? ''
  },

  messages: {
    ownerOnly: '⚠️ Command ini khusus owner.',
    groupOnly: '⚠️ Command ini hanya bisa dipakai di grup.',
    privateOnly: '⚠️ Command ini hanya bisa dipakai di chat pribadi.',
    adminOnly: '⚠️ Command ini khusus admin grup.',
    botAdminOnly: '⚠️ Jadikan bot sebagai admin grup dulu.',
    cooldown: '⏳ Tunggu {s} detik lagi sebelum memakai command ini.',
    limit: '⏳ Kuota command habis ({limit} per 10 menit). Coba lagi dalam {s} detik.',
    error: '❌ Terjadi kesalahan saat menjalankan command.',
    banned: '🚫 Kamu dibanned dari bot ini.'
  }
})
