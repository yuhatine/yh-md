# Yh-MD Web Panel

Panel web untuk mengatur bot Yh-MD: dashboard status, kontrol proses (start / restart / stop / kill PID), file browser dengan editor Monaco, terminal xterm yang terhubung ke pane tmux bot, dan pengaturan akun.

Stack: Next.js 16 (App Router), TypeScript, shadcn/ui, xterm.js, Monaco editor. Listen di port **7710**.

## Menjalankan

```bash
cd web
npm install      # juga menyalin Monaco ke public/monaco lewat postinstall
npm run dev      # http://localhost:7710
# atau production:
npm run build && npm run start
```

Saat pertama kali dibuka, panel menampilkan halaman login.

- Username default: `yh-md` (`YHMD_USERNAME`)
- Password default: `123456`, bisa diganti lewat halaman **Pengaturan** atau env `YHMD_INITIAL_PASS` saat pertama kali dijalankan

Password dan sub-user disimpan sebagai hash scrypt di database SQLite `web/.data/panel.db` (tidak masuk git). File ini bisa diekspor/diimpor kapan saja lewat **Pengaturan → Database**. Kalau file itu dihapus, panel kembali ke kredensial awal dari ENV.

## ENV

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `YHMD_INITIAL_PASS` | `123456` | Password awal saat database panel belum punya akun owner |
| `YHMD_USERNAME` | `yh-md` | Username login |
| `YHMD_TMUX_SESSION` | `yhmd` | Sesi tmux tempat bot berjalan |
| `YHMD_PROJECT_ROOT` | folder induk `web/` | Root proyek bot (batas file browser) |
| `PORT` | `7710` | Port panel |

Contoh: `YHMD_INITIAL_PASS=rahasia npm run start`

## Fitur

- **Dashboard** — status bot, PID pane tmux, uptime, pohon proses, tombol start / restart / stop, kill PID (dengan konfirmasi), info git (branch, perubahan, log terakhir).
- **File Browser** — jelajah folder proyek; editor Monaco multi tab (buka beberapa file sekaligus), penanda belum disimpan, peringatan saat menutup tab kotor, swap yang bisa dipulihkan setelah reload (mirip Neovim), buat file/folder. Semua path dibatasi di dalam root proyek.
- **Terminal** — xterm.js yang membaca snapshot pane tmux dan mengirim input (Enter, Ctrl+C, panah, teks) ke sesi bot.
- **Log Command** — riwayat pemakaian command/plugin dari tabel `command_log` di database bot, plus statistik all-time.
- **Kirim Pesan** — kirim pengumuman/peringatan/pesan apa pun sebagai bot lewat antrean `outbox` (diproses bot tiap 2 detik selama bot berjalan). Target dipilih lewat dropdown kustom inline (bukan `<select>` bawaan browser): pencarian nama/ID, chip filter grup/channel/nomor, navigasi keyboard (↑↓, Enter, Esc), dan menutup saat klik di luar.
- **Admin Control** — daftar grup & anggota, kick / tambah / promote / demote lewat antrean `admin_jobs`; atur mode bot, limit default, dan ban/unban user langsung dari panel.
- **Sub-user** — akun panel tambahan dengan scope per fitur (dashboard, files, terminal, logs, message, admin, users, settings). Scope dipilih saat membuat akun dan bisa diedit kapan saja; sub-user nonaktif tidak bisa login.
- **Pengaturan** — akun panel (ganti password sendiri), ENV yang didukung, **Advanced Settings**: form UI untuk seluruh opsi `yhmd.config.ts` (validasi TypeScript saat simpan, backup `.bak`, restore), pengaturan runtime (mode bot, limit default), serta daftar seluruh isi tabel `settings` yang bisa dihapus; dan tab **Database** (khusus owner): info `panel.db`, ekspor `.db` kapan saja, impor dengan validasi, backup otomatis `.pre-import`.
- **Multi-bahasa** — seluruh UI tersedia dalam 5 bahasa (Indonesia, Melayu, Inggris, Jepang, Mandarin). Pemilih bahasa ada di sidebar dan halaman login; pilihan disimpan di cookie `yh_locale`. Kamusnya satu file: `lib/i18n.ts` (`translate(locale, key, vars)` dengan placeholder `{var}`).

## Catatan keamanan

- Semua API butuh sesi login (cookie HttpOnly, ditandatangani HMAC).
- Password owner (termasuk password awal dari ENV) dan sub-user disimpan sebagai hash **scrypt** dengan salt acak 32 byte per akun. Parameter scrypt ikut tersimpan di hash (`scrypt$N$r$p$...`), dan hash format lama otomatis di-upgrade saat login berikutnya.
- Login dibatasi: 5 percobaan gagal memblokir sementara (30 detik, berlipat ganda sampai 15 menit). Password baru minimal 8 karakter.
- Ekspor/impor database panel hanya untuk owner (berisi hash password & secret sesi).
- Kill PID hanya diizinkan untuk proses turunan pane tmux bot, bukan proses sembarang.
- File browser tidak bisa keluar dari `YHMD_PROJECT_ROOT`.
- Panel dirancang untuk localhost; jangan expose ke internet tanpa tambahan lapisan keamanan.
