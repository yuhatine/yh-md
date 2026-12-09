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

Password disimpan sebagai hash scrypt di `web/.data/auth.json` (tidak masuk git). Kalau file itu dihapus, panel kembali ke kredensial awal dari ENV.

## ENV

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `YHMD_INITIAL_PASS` | `123456` | Password awal saat `.data/auth.json` belum ada |
| `YHMD_USERNAME` | `yh-md` | Username login |
| `YHMD_TMUX_SESSION` | `yhmd` | Sesi tmux tempat bot berjalan |
| `YHMD_PROJECT_ROOT` | folder induk `web/` | Root proyek bot (batas file browser) |
| `PORT` | `7710` | Port panel |

Contoh: `YHMD_INITIAL_PASS=rahasia npm run start`

## Fitur

- **Dashboard** — status bot, PID pane tmux, uptime, pohon proses, tombol start / restart / stop, kill PID (dengan konfirmasi), info git (branch, perubahan, log terakhir).
- **File Browser** — jelajah folder proyek, buka/edit file di Monaco, simpan, buat file/folder, rename, hapus. Semua path dibatasi di dalam root proyek.
- **Terminal** — xterm.js yang membaca snapshot pane tmux dan mengirim input (Enter, Ctrl+C, panah, teks) ke sesi bot.
- **Pengaturan** — ganti password dan daftar ENV yang didukung.

## Catatan keamanan

- Semua API butuh sesi login (cookie HttpOnly, ditandatangani HMAC).
- Kill PID hanya diizinkan untuk proses turunan pane tmux bot, bukan proses sembarang.
- File browser tidak bisa keluar dari `YHMD_PROJECT_ROOT`.
- Panel dirancang untuk localhost; jangan expose ke internet tanpa tambahan lapisan keamanan.
