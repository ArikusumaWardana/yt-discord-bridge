# YouTube-to-Discord Rich Presence

Proyek minimal, ringan, dan anti-lag untuk menampilkan video YouTube yang sedang ditonton di browser sebagai status Discord Rich Presence (`Watching ...`).

## Arsitektur

- `bridge/` : Server HTTP lokal (`127.0.0.1:41235`) + Discord IPC client menggunakan Node.js 18+ bawaan (tanpa dependency eksternal).
- `extension/` : Ekstensi browser Manifest V3 (Chrome/Edge) untuk membaca state video YouTube berbasis event, multi-tab priority, auto-off di Incognito/Private window, dan toggle 1-klik dari popup.
- `autostart/` : Skrip dan konfigurasi autostart di latar belakang tanpa jendela terminal untuk Windows, macOS, dan Linux.

---

## 1. Membuat Discord Application ID

1. Buka [Discord Developer Portal](https://discord.com/developers/applications) lalu klik **New Application**.
2. Beri nama aplikasi (misalnya `YouTube`) dan simpan.
3. Salin **Application ID** (Client ID) dari halaman **General Information**.
4. (Opsional untuk fallback thumbnail) Buka menu **Rich Presence -> Art Assets**, unggah gambar logo YouTube, dan beri nama key `youtube`.

---

## 2. Konfigurasi & Menjalankan Bridge

Salin `bridge/config.example.json` menjadi `bridge/config.json`:

```json
{
  "discordClientId": "123456789012345678",
  "host": "127.0.0.1",
  "port": 41235,
  "fallbackImageKey": "youtube"
}
```

Atau jalankan langsung dengan environment variable `DISCORD_CLIENT_ID`:

```bash
cd bridge
DISCORD_CLIENT_ID=123456789012345678 node bridge.js
```

Di Windows PowerShell:

```powershell
cd bridge
$env:DISCORD_CLIENT_ID = "123456789012345678"
node bridge.js
```

---

## 3. Memasang Ekstensi Browser (Chrome / Edge)

1. Buka `chrome://extensions` (Chrome) atau `edge://extensions` (Edge).
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked**, lalu pilih folder `extension/` dari proyek ini.
4. Pastikan ekstensi aktif. Klik ikon ekstensi untuk mengatur:
   - **Discord Status (ON/OFF)**
   - **Hide saat pause**
   - **Snooze 30 menit**
   - Status koneksi **Bridge** & **Discord**

Catatan privasi: ekstensi otomatis menonaktifkan status saat jendela **Incognito / InPrivate** sedang aktif atau jika tab YouTube dibuka di jendela Incognito.

---

## 4. Uji Endpoint Bridge dengan `curl`

Pastikan `bridge.js` sedang berjalan dan aplikasi Discord Desktop sudah terbuka.

**Linux / macOS / Git Bash:**

```bash
curl -X POST http://127.0.0.1:41235/presence \
  -H "Content-Type: application/json" \
  -d '{
    "enabled": true,
    "hideWhenPaused": false,
    "videoId": "dQw4w9WgXcQ",
    "title": "Test Video YouTube",
    "currentTime": 15,
    "duration": 212,
    "paused": false,
    "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "thumbnail": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
  }'
```

**Membersihkan status:**

```bash
curl -X POST http://127.0.0.1:41235/presence \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

**Windows PowerShell (`curl.exe`):**

```powershell
curl.exe -X POST http://127.0.0.1:41235/presence -H "Content-Type: application/json" -d "{\"enabled\":true,\"videoId\":\"dQw4w9WgXcQ\",\"title\":\"Test Video YouTube\",\"currentTime\":15,\"duration\":212,\"paused\":false,\"url\":\"https://www.youtube.com/watch?v=dQw4w9WgXcQ\",\"thumbnail\":\"https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg\"}"
```

**Cek health:**

```bash
curl http://127.0.0.1:41235/health
```

---

## 5. Autostart di Latar Belakang (Tanpa Terminal)

### Windows (Task Scheduler + VBScript)

Pastikan `bridge/config.json` sudah diisi `discordClientId`.

```powershell
# Pasang & jalankan sekarang (otomatis jalan saat login tanpa jendela terminal)
powershell -ExecutionPolicy Bypass -File .\autostart\windows\install-task.ps1

# Cek status task, proses, dan HTTP health
powershell -ExecutionPolicy Bypass -File .\autostart\windows\status.ps1

# Hentikan proses bridge
powershell -ExecutionPolicy Bypass -File .\autostart\windows\stop.ps1

# Hentikan proses sekaligus hapus Task Scheduler
powershell -ExecutionPolicy Bypass -File .\autostart\windows\stop.ps1 -Uninstall
```

### macOS (`launchd` LaunchAgent)

1. Edit `autostart/macos/com.local.yt-discord-bridge.plist` dan ganti `/ABSOLUTE/PATH/TO/yt-discord-bridge` serta `YOUR_DISCORD_APPLICATION_ID` (dan path `node` jika memakai Homebrew `/opt/homebrew/bin/node`).
2. Salin dan muat service:

```bash
cp autostart/macos/com.local.yt-discord-bridge.plist ~/Library/LaunchAgents/
launchctl load -w ~/Library/LaunchAgents/com.local.yt-discord-bridge.plist
```

Perintah `status` dan `stop`:

```bash
# Status
launchctl list | grep com.local.yt-discord-bridge
curl -s http://127.0.0.1:41235/health

# Stop & unload
launchctl unload -w ~/Library/LaunchAgents/com.local.yt-discord-bridge.plist
```

### Linux (`systemd --user`)

1. Edit `autostart/linux/yt-discord-bridge.service` dan sesuaikan path `WorkingDirectory`, `ExecStart`, dan `DISCORD_CLIENT_ID`.
2. Pasang dan aktifkan service:

```bash
mkdir -p ~/.config/systemd/user
cp autostart/linux/yt-discord-bridge.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now yt-discord-bridge.service
```

Perintah `status` dan `stop`:

```bash
# Status
systemctl --user status yt-discord-bridge.service

# Stop
systemctl --user stop yt-discord-bridge.service
```

---

## 6. Troubleshooting

- **Bridge: Offline di popup ekstensi**: Pastikan `bridge.js` berjalan dan port `41235` tidak diblokir. Cek dengan `curl http://127.0.0.1:41235/health`.
- **Discord: Disconnected**: Pastikan aplikasi **Discord Desktop** (bukan Discord Web) sedang berjalan di mesin yang sama. Discord IPC menggunakan named pipe (`discord-ipc-0..9`) di Windows atau socket di `/tmp` / `$XDG_RUNTIME_DIR` di macOS/Linux.
- **Thumbnail video tidak muncul atau ditolak Discord**: Beberapa versi/kebijakan Discord RPC menolak URL gambar eksternal (`https://i.ytimg.com/...`) jika tidak diizinkan oleh client atau terkena filter aset. Bridge ini otomatis mendeteksi error aset dari IPC dan beralih ke `fallbackImageKey` (default `youtube`) yang diunggah di **Discord Developer Portal -> Rich Presence -> Art Assets**.
- **Tombol "Watch on YouTube" tidak bisa diklik sendiri**: Di Discord, tombol RPC pada status sendiri memang tidak selalu bisa diklik oleh akun sendiri (hanya terlihat oleh pengguna lain).
