import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadConfig() {
  const fileConfig = {};
  const configPath = path.join(__dirname, 'config.json');
  if (fs.existsSync(configPath)) {
    try {
      Object.assign(fileConfig, JSON.parse(fs.readFileSync(configPath, 'utf8')));
    } catch (err) {
      console.error('[config] Failed to parse config.json:', err.message);
    }
  }

  return {
    clientId: process.env.DISCORD_CLIENT_ID || fileConfig.discordClientId || '',
    host: process.env.HOST || fileConfig.host || '127.0.0.1',
    port: Number(process.env.PORT || fileConfig.port || 41235),
    fallbackImageKey: process.env.FALLBACK_IMAGE_KEY || fileConfig.fallbackImageKey || 'youtube'
  };
}

const config = loadConfig();

// Discord IPC opcodes
const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

class DiscordIPC {
  constructor(clientId, fallbackImageKey) {
    this.clientId = clientId;
    this.fallbackImageKey = fallbackImageKey;
    this.socket = null;
    this.connected = false;
    this.connecting = false;
    this.buffer = Buffer.alloc(0);
    this.reconnectTimer = null;
    this.allowExternalAssets = true;
    this.lastActivityPayload = null;
    this.lastSignature = null;
    this.lastSentAt = 0;
    this.throttleTimer = null;
    this.pendingData = undefined;
  }

  isConfigured() {
    return Boolean(this.clientId && this.clientId !== 'YOUR_DISCORD_APPLICATION_ID');
  }

  getSocketPaths() {
    const paths = [];
    if (process.platform === 'win32') {
      for (let i = 0; i < 10; i++) {
        paths.push(`\\\\?\\pipe\\discord-ipc-${i}`);
      }
      return paths;
    }

    const dirs = [
      process.env.XDG_RUNTIME_DIR,
      process.env.TMPDIR,
      process.env.TMP,
      process.env.TEMP,
      '/tmp'
    ].filter(Boolean);

    const uniqueDirs = [...new Set(dirs)];
    for (const dir of uniqueDirs) {
      for (let i = 0; i < 10; i++) {
        paths.push(path.join(dir, `discord-ipc-${i}`));
        paths.push(path.join(dir, 'app', 'com.discordapp.Discord', `discord-ipc-${i}`));
      }
    }
    return paths;
  }

  async connect() {
    if (!this.isConfigured() || this.connected || this.connecting) {
      return this.connected;
    }

    this.connecting = true;
    const candidates = this.getSocketPaths();

    for (const socketPath of candidates) {
      const ok = await this.tryConnect(socketPath);
      if (ok) {
        this.connecting = false;
        return true;
      }
    }

    this.connecting = false;
    this.scheduleReconnect();
    return false;
  }

  tryConnect(socketPath) {
    return new Promise((resolve) => {
      const socket = net.createConnection(socketPath);
      let settled = false;

      const finish = (result) => {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };

      const onInitialError = () => {
        socket.destroy();
        finish(false);
      };

      socket.once('error', onInitialError);

      socket.once('connect', () => {
        socket.removeListener('error', onInitialError);
        this.attachSocket(socket, () => finish(true), () => finish(false));
      });
    });
  }

  attachSocket(socket, onReady, onFail) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    let readyCalled = false;

    const readyTimeout = setTimeout(() => {
      if (!readyCalled) {
        socket.destroy();
        onFail();
      }
    }, 3000);

    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      while (this.buffer.length >= 8) {
        const op = this.buffer.readUInt32LE(0);
        const len = this.buffer.readUInt32LE(4);
        if (this.buffer.length < 8 + len) break;

        const body = this.buffer.subarray(8, 8 + len).toString('utf8');
        this.buffer = this.buffer.subarray(8 + len);

        if (op === OP_PING) {
          this.sendPacket(OP_PONG, body);
          continue;
        }

        if (op === OP_CLOSE) {
          socket.destroy();
          continue;
        }

        if (op === OP_FRAME) {
          try {
            const msg = JSON.parse(body);
            if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
              clearTimeout(readyTimeout);
              readyCalled = true;
              this.connected = true;
              console.log('[discord] Connected to Discord IPC');
              onReady();
              if (this.lastActivityPayload !== undefined && this.lastActivityPayload !== null) {
                this.sendActivityNow(this.lastActivityPayload);
              }
            } else if (msg.evt === 'ERROR') {
              this.handleRpcError(msg);
            }
          } catch {
            // Ignore malformed frame
          }
        }
      }
    });

    socket.on('close', () => {
      clearTimeout(readyTimeout);
      const wasConnected = this.connected;
      this.connected = false;
      this.socket = null;
      if (wasConnected) {
        console.log('[discord] IPC disconnected');
        this.scheduleReconnect();
      } else if (!readyCalled) {
        onFail();
      }
    });

    socket.on('error', () => {
      // Handled by close event
    });

    this.sendPacket(OP_HANDSHAKE, { v: 1, client_id: this.clientId });
  }

  handleRpcError(msg) {
    const message = msg?.data?.message || '';
    console.warn('[discord] RPC error:', message || JSON.stringify(msg.data));
    // If Discord rejects external thumbnail URLs, fall back to local asset key
    if (
      this.allowExternalAssets &&
      /asset|image|url|large_image/i.test(message)
    ) {
      this.allowExternalAssets = false;
      console.warn('[discord] External thumbnail URL rejected, switching to fallback asset key');
      if (this.lastActivityPayload) {
        this.sendActivityNow(this.lastActivityPayload, true);
      }
    }
  }

  scheduleReconnect() {
    if (this.reconnectTimer || !this.isConfigured()) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 10000);
    this.reconnectTimer.unref();
  }

  sendPacket(op, payload) {
    if (!this.socket || this.socket.destroyed) return false;
    const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const data = Buffer.from(json, 'utf8');
    const header = Buffer.alloc(8);
    header.writeUInt32LE(op, 0);
    header.writeUInt32LE(data.length, 4);
    this.socket.write(Buffer.concat([header, data]));
    return true;
  }

  buildActivity(data) {
    if (!data || data.enabled === false || !data.videoId) {
      return null;
    }
    if (data.hideWhenPaused && data.paused) {
      return null;
    }

    const rawTitle = String(data.title || 'YouTube Video').trim();
    const details = rawTitle.length < 2
      ? 'Watching YouTube'
      : rawTitle.slice(0, 128);

    const state = data.paused ? 'Paused' : 'Playing';
    const cleanUrl = data.url && /^https?:\/\/(www\.|m\.)?youtube\.com\//i.test(data.url)
      ? data.url
      : `https://www.youtube.com/watch?v=${encodeURIComponent(data.videoId)}`;

    const largeImage = this.allowExternalAssets && data.thumbnail
      ? String(data.thumbnail)
      : this.fallbackImageKey;

    const activity = {
      type: 3,
      details,
      state,
      assets: {
        large_image: largeImage,
        large_text: 'YouTube'
      },
      buttons: [
        {
          label: 'Watch on YouTube',
          url: cleanUrl
        }
      ]
    };

    if (!data.paused) {
      const nowSec = Math.floor(Date.now() / 1000);
      const current = Number(data.currentTime) || 0;
      const duration = Number(data.duration) || 0;
      const start = Math.max(0, Math.floor(nowSec - current));

      if (data.isLive || duration <= 0) {
        activity.timestamps = { start };
      } else {
        activity.timestamps = {
          start,
          end: Math.floor(start + duration)
        };
      }
    }

    return activity;
  }

  computeSignature(data, activity) {
    if (!activity) return 'CLEAR';
    const startBucket = activity.timestamps?.start
      ? Math.round(activity.timestamps.start / 5) * 5
      : 0;
    return JSON.stringify({
      v: data.videoId,
      d: activity.details,
      s: activity.state,
      img: activity.assets.large_image,
      sb: startBucket
    });
  }

  queueUpdate(data) {
    this.pendingData = data;
    const now = Date.now();
    const minInterval = 1500;
    const elapsed = now - this.lastSentAt;

    if (elapsed >= minInterval) {
      this.flushUpdate();
    } else if (!this.throttleTimer) {
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = null;
        this.flushUpdate();
      }, minInterval - elapsed);
    }
  }

  async flushUpdate() {
    if (this.pendingData === undefined) return;
    const data = this.pendingData;
    this.pendingData = undefined;
    await this.sendActivityNow(data, false);
  }

  async sendActivityNow(data, force = false) {
    const activity = this.buildActivity(data);
    const sig = this.computeSignature(data, activity);

    if (!force && sig === this.lastSignature) {
      return;
    }

    this.lastActivityPayload = data;
    this.lastSignature = sig;
    this.lastSentAt = Date.now();

    if (!this.isConfigured()) return;
    if (!this.connected) {
      await this.connect();
    }
    if (!this.connected) return;

    this.sendPacket(OP_FRAME, {
      cmd: 'SET_ACTIVITY',
      args: {
        pid: process.pid,
        activity
      },
      nonce: crypto.randomUUID()
    });
  }
}

const ipc = new DiscordIPC(config.clientId, config.fallbackImageKey);
if (ipc.isConfigured()) {
  ipc.connect();
} else {
  console.warn('[config] DISCORD_CLIENT_ID is not set. Set env var or bridge/config.json.');
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    });
    res.end();
    return;
  }

  if (req.method === 'GET' && (req.url === '/health' || req.url === '/status')) {
    sendJson(res, 200, {
      ok: true,
      bridge: true,
      discordConnected: ipc.connected,
      clientIdConfigured: ipc.isConfigured()
    });
    return;
  }

  if (req.method === 'POST' && req.url === '/presence') {
    let raw = '';
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        req.destroy();
        return;
      }
      raw += chunk;
    });

    req.on('end', () => {
      try {
        const data = raw ? JSON.parse(raw) : {};
        ipc.queueUpdate(data);
        sendJson(res, 200, {
          ok: true,
          discordConnected: ipc.connected,
          clientIdConfigured: ipc.isConfigured()
        });
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid JSON payload' });
      }
    });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(config.port, config.host, () => {
  console.log(`[bridge] Listening on http://${config.host}:${config.port}`);
});

function shutdown() {
  if (ipc.connected) {
    ipc.sendPacket(OP_FRAME, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid, activity: null },
      nonce: crypto.randomUUID()
    });
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
