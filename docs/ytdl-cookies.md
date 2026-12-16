# Memperbaiki `.ytdl` / `.yts` / `.ytv` — YouTube bot check

Pesan error:
```
YouTube meminta login dari IP server ini (bot check).
```

## Penyebab

Server bot ini berada di datacenter (IP `43.153.230.246`). YouTube menolak hampir semua request dari IP datacenter dengan `LOGIN_REQUIRED` / "Sign in to confirm you're not a bot".

Sudah dicoba dan **tidak berhasil**:
- Semua proxy di `proxies.txt` — juga IP datacenter, diblokir YouTube.
- Semua extractor client yt-dlp (`android`, `ios`, `tv`, `web_embedded`, `android_vr`, dll).
- Lewat proxy + client alternatif.

Yang **berhasil**: cookies akun YouTube yang valid. Ini satu-satunya solusi andal.

## Cara ekspor cookies

### Dari browser (paling mudah)

1. Di browser desktop (Chrome/Firefox/Edge), buka `youtube.com` dan **login** ke akun Google.
2. Install ekstensi **"Get cookies.txt LOCALLY"** (Chrome/Firefox):
   - Chrome: https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc
   - Firefox: https://addons.mozilla.org/en-US/firefox/addon/cookies-txt/
3. Buka tab `youtube.com`, klik ikon ekstensi → **Export**. Simpan sebagai `cookies.txt`.
4. Upload `cookies.txt` ke server, misalnya ke `/root/yh-md/data/youtube-cookies.txt`.
5. Edit `.env`:
   ```
   YTDLP_COOKIES=/root/yh-md/data/youtube-cookies.txt
   ```
6. Restart bot.

### Dari yt-dlp di komputer lokal

```bash
# Di komputer yang sudah login YouTube di browser:
yt-dlp --cookies-from-browser chrome --cookies cookies.txt --skip-download "https://www.youtube.com/watch?v=jNQXAC9IVRw"
# Upload cookies.txt ke server
```

## Catatan penting

- Cookies akun YouTube **kedaluwarsa** (biasanya beberapa minggu). Kalau mulai error lagi, ekspor ulang.
- Gunakan akun **burner/secondary**, bukan akun utama — YouTube bisa memblokir akun yang dipakai dari IP datacenter.
- File cookies berisi kredensial sensitif. Jangan di-commit ke git. Pastikan ada di `.gitignore`.
- Setelah cookies dipasang, proxy tidak lagi diperlukan untuk YouTube (tapi tidak masalah kalau tetap aktif).

## Verifikasi

```bash
# Test langsung di server:
yt-dlp --cookies /root/yh-md/data/youtube-cookies.txt --no-playlist -J "https://www.youtube.com/watch?v=jNQXAC9IVRw" | head -c 200
# Kalau muncul JSON dengan "title", cookies valid.
```
