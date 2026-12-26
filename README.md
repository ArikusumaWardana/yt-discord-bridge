# YouTube-to-Discord Rich Presence

A minimal, lightweight, anti-lag project that displays the YouTube video you are watching in your browser as your Discord Rich Presence (`Watching ...`).

## Architecture

- `bridge/` : Local HTTP server (`127.0.0.1:41235`) + Discord IPC client built with Node.js 18+ built-in modules only (zero external dependencies).
- `extension/` : Manifest V3 browser extension (Chrome/Edge) with event-driven video tracking, multi-tab priority, automatic pause/off in Incognito/Private windows, and a 1-click popup toggle.
- `autostart/` : Background autostart scripts and service definitions (no terminal window) for Windows, macOS, and Linux.

---

## 1. Create a Discord Application ID

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**.
2. Name the application (for example, `YouTube`) and save.
3. Copy the **Application ID** (Client ID) from the **General Information** page.
4. *(Optional thumbnail fallback)* Open **Rich Presence -> Art Assets**, upload a YouTube icon image, and name the asset key `youtube`.

---

## 2. Configure & Run the Bridge

Copy `bridge/config.example.json` to `bridge/config.json`:

```json
{
  "discordClientId": "YOUR_DISCORD_APPLICATION_ID",
  "host": "127.0.0.1",
  "port": 41235,
  "fallbackImageKey": "youtube"
}
```

Or run it directly with the `DISCORD_CLIENT_ID` environment variable:

```bash
cd bridge
DISCORD_CLIENT_ID=123456789012345678 node bridge.js
```

In Windows PowerShell:

```powershell
cd bridge
$env:DISCORD_CLIENT_ID = "123456789012345678"
node bridge.js
```

---

## 3. Install the Browser Extension (Chrome / Edge)

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder from this repository.
4. Click the extension icon to control:
   - **Discord Status (ON/OFF)**
   - **Hide saat pause** (hide presence when paused)
   - **Snooze 30 menit** (temporarily disable for 30 minutes)
   - **Bridge** and **Discord** connection indicators

Privacy note: the extension automatically disables Rich Presence whenever an **Incognito / InPrivate** window is focused or when a YouTube tab is opened in an Incognito window.

---

## 4. Test the Bridge Endpoint with `curl`

Make sure `bridge.js` is running and the Discord Desktop app is open.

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

**Clear status:**

```bash
curl -X POST http://127.0.0.1:41235/presence \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

**Windows PowerShell (`curl.exe`):**

```powershell
curl.exe -X POST http://127.0.0.1:41235/presence -H "Content-Type: application/json" -d "{\"enabled\":true,\"videoId\":\"dQw4w9WgXcQ\",\"title\":\"Test Video YouTube\",\"currentTime\":15,\"duration\":212,\"paused\":false,\"url\":\"https://www.youtube.com/watch?v=dQw4w9WgXcQ\",\"thumbnail\":\"https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg\"}"
```

**Check health:**

```bash
curl http://127.0.0.1:41235/health
```

---

## 5. Background Autostart (No Terminal Window)

### Windows (Task Scheduler + VBScript)

Make sure `bridge/config.json` has your `discordClientId`.

```powershell
# Install and start now (runs silently in the background on login)
powershell -ExecutionPolicy Bypass -File .\autostart\windows\install-task.ps1

# Check scheduled task, running process, and HTTP health
powershell -ExecutionPolicy Bypass -File .\autostart\windows\status.ps1

# Stop the bridge process
powershell -ExecutionPolicy Bypass -File .\autostart\windows\stop.ps1

# Stop the process and remove the Scheduled Task
powershell -ExecutionPolicy Bypass -File .\autostart\windows\stop.ps1 -Uninstall
```

### macOS (`launchd` LaunchAgent)

1. Edit `autostart/macos/com.local.yt-discord-bridge.plist` and replace `/ABSOLUTE/PATH/TO/yt-discord-bridge` and `YOUR_DISCORD_APPLICATION_ID` (update the `node` path to `/opt/homebrew/bin/node` if using Apple Silicon Homebrew).
2. Copy and load the agent:

```bash
cp autostart/macos/com.local.yt-discord-bridge.plist ~/Library/LaunchAgents/
launchctl load -w ~/Library/LaunchAgents/com.local.yt-discord-bridge.plist
```

`status` and `stop` commands:

```bash
# Status
launchctl list | grep com.local.yt-discord-bridge
curl -s http://127.0.0.1:41235/health

# Stop & unload
launchctl unload -w ~/Library/LaunchAgents/com.local.yt-discord-bridge.plist
```

### Linux (`systemd --user`)

1. Edit `autostart/linux/yt-discord-bridge.service` and update `WorkingDirectory`, `ExecStart`, and `DISCORD_CLIENT_ID`.
2. Install and enable the service:

```bash
mkdir -p ~/.config/systemd/user
cp autostart/linux/yt-discord-bridge.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now yt-discord-bridge.service
```

`status` and `stop` commands:

```bash
# Status
systemctl --user status yt-discord-bridge.service

# Stop
systemctl --user stop yt-discord-bridge.service
```

---

## 6. Troubleshooting

- **Bridge: Offline in the extension popup**: Verify that `bridge.js` is running and port `41235` is not blocked. Test with `curl http://127.0.0.1:41235/health`.
- **Discord: Disconnected**: Make sure the **Discord Desktop** app (not Discord Web) is running on the same machine. Discord IPC uses named pipes (`discord-ipc-0..9`) on Windows or Unix sockets in `/tmp` / `$XDG_RUNTIME_DIR` on macOS/Linux.
- **Video thumbnail not showing or rejected by Discord**: Some Discord client versions or policies reject external image URLs (`https://i.ytimg.com/...`). The bridge automatically detects asset errors from IPC and falls back to `fallbackImageKey` (default `youtube`), which you can upload under **Discord Developer Portal -> Rich Presence -> Art Assets**.
- **"Watch on YouTube" button is not clickable on your own profile**: Discord intentionally prevents you from clicking your own Rich Presence buttons; they remain clickable for other users viewing your status.
