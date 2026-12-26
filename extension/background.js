const BRIDGE_URL = 'http://127.0.0.1:41235';

const DEFAULT_SETTINGS = {
  enabled: true,
  hideWhenPaused: false,
  snoozeUntil: 0
};

let tabStates = {};
let stateLoaded = false;

async function ensureStateLoaded() {
  if (stateLoaded) return;
  try {
    const data = await chrome.storage.session.get('tabStates');
    if (data && data.tabStates) {
      tabStates = data.tabStates;
    }
  } catch {
    // storage.session fallback to in-memory only
  }
  stateLoaded = true;
}

async function persistTabStates() {
  try {
    await chrome.storage.session.set({ tabStates });
  } catch {
    // Ignore session storage errors
  }
}

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return {
    enabled: Boolean(stored.enabled),
    hideWhenPaused: Boolean(stored.hideWhenPaused),
    snoozeUntil: Number(stored.snoozeUntil) || 0
  };
}

async function isCurrentWindowIncognito() {
  try {
    const win = await chrome.windows.getLastFocused({ populate: false });
    return Boolean(win?.incognito);
  } catch {
    return false;
  }
}

function pickActiveTabState() {
  const entries = Object.values(tabStates).filter((item) => item && !item.incognito && item.videoId);
  if (entries.length === 0) return null;

  const playing = entries.filter((item) => !item.paused);
  if (playing.length > 0) {
    playing.sort((a, b) => (b.lastPlayedAt || b.updatedAt) - (a.lastPlayedAt || a.updatedAt));
    return playing[0];
  }

  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  return entries[0];
}

async function postToBridge(payload) {
  try {
    const res = await fetch(`${BRIDGE_URL}/presence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch {
    return null;
  }
}

async function checkBridgeHealth() {
  try {
    const res = await fetch(`${BRIDGE_URL}/health`, { method: 'GET' });
    if (!res.ok) return { bridgeOnline: false, discordConnected: false, clientIdConfigured: false };
    const data = await res.json();
    return {
      bridgeOnline: Boolean(data.bridge),
      discordConnected: Boolean(data.discordConnected),
      clientIdConfigured: Boolean(data.clientIdConfigured)
    };
  } catch {
    return { bridgeOnline: false, discordConnected: false, clientIdConfigured: false };
  }
}

async function syncPresence() {
  await ensureStateLoaded();
  const settings = await getSettings();
  const incognitoFocused = await isCurrentWindowIncognito();

  const isSnoozed = settings.snoozeUntil > Date.now();
  if (!settings.enabled || isSnoozed || incognitoFocused) {
    await postToBridge({ enabled: false });
    return;
  }

  const active = pickActiveTabState();
  if (!active) {
    await postToBridge({ enabled: false });
    return;
  }

  await postToBridge({
    enabled: true,
    hideWhenPaused: settings.hideWhenPaused,
    videoId: active.videoId,
    title: active.title,
    currentTime: active.currentTime,
    duration: active.duration,
    paused: active.paused,
    isLive: active.isLive,
    url: active.url,
    thumbnail: active.thumbnail
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(null);
  const patch = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[k] === undefined) patch[k] = v;
  }
  if (Object.keys(patch).length > 0) {
    await chrome.storage.local.set(patch);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await ensureStateLoaded();

    if (msg?.type === 'YT_PRESENCE_UPDATE' && sender.tab?.id != null) {
      if (sender.tab.incognito) {
        await syncPresence();
        sendResponse({ ok: true, ignoredIncognito: true });
        return;
      }

      const prev = tabStates[sender.tab.id];
      const now = Date.now();
      const payload = msg.payload || {};
      tabStates[sender.tab.id] = {
        ...payload,
        tabId: sender.tab.id,
        incognito: false,
        updatedAt: now,
        lastPlayedAt: !payload.paused ? now : (prev?.lastPlayedAt || now)
      };
      await persistTabStates();
      await syncPresence();
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'YT_PRESENCE_CLEAR' && sender.tab?.id != null) {
      if (tabStates[sender.tab.id]) {
        delete tabStates[sender.tab.id];
        await persistTabStates();
      }
      await syncPresence();
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === 'POPUP_GET_STATUS') {
      const [settings, health, incognitoFocused] = await Promise.all([
        getSettings(),
        checkBridgeHealth(),
        isCurrentWindowIncognito()
      ]);
      const activeVideo = pickActiveTabState();
      sendResponse({
        settings,
        health,
        incognitoFocused,
        activeVideo
      });
      return;
    }

    if (msg?.type === 'POPUP_FORCE_SYNC') {
      await syncPresence();
      sendResponse({ ok: true });
    }
  })();

  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await ensureStateLoaded();
  if (tabStates[tabId]) {
    delete tabStates[tabId];
    await persistTabStates();
    await syncPresence();
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.url && !changeInfo.url.includes('youtube.com')) {
    await ensureStateLoaded();
    if (tabStates[tabId]) {
      delete tabStates[tabId];
      await persistTabStates();
      await syncPresence();
    }
  }
});

chrome.windows.onFocusChanged.addListener(() => {
  syncPresence();
});

chrome.tabs.onActivated.addListener(() => {
  syncPresence();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && (changes.enabled || changes.hideWhenPaused || changes.snoozeUntil)) {
    syncPresence();
  }
});
