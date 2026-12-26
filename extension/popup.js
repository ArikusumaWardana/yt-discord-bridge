const enabledToggle = document.getElementById('enabledToggle');
const hideWhenPausedToggle = document.getElementById('hideWhenPausedToggle');
const snoozeBtn = document.getElementById('snoozeBtn');
const bridgeDot = document.getElementById('bridgeDot');
const bridgeText = document.getElementById('bridgeText');
const discordDot = document.getElementById('discordDot');
const discordText = document.getElementById('discordText');
const nowPlaying = document.getElementById('nowPlaying');
const incognitoNotice = document.getElementById('incognitoNotice');

let currentSnoozeUntil = 0;

function updateSnoozeButton(snoozeUntil) {
  currentSnoozeUntil = snoozeUntil;
  const remainingMs = snoozeUntil - Date.now();
  if (remainingMs > 0) {
    const mins = Math.ceil(remainingMs / 60000);
    snoozeBtn.textContent = `Snooze aktif (${mins}m) - Klik untuk batal`;
    snoozeBtn.classList.add('active');
  } else {
    snoozeBtn.textContent = 'Snooze 30 menit';
    snoozeBtn.classList.remove('active');
  }
}

function renderStatus(res) {
  if (!res) return;
  const { settings, health, incognitoFocused, activeVideo } = res;

  enabledToggle.checked = Boolean(settings.enabled);
  hideWhenPausedToggle.checked = Boolean(settings.hideWhenPaused);
  updateSnoozeButton(Number(settings.snoozeUntil) || 0);

  incognitoNotice.style.display = incognitoFocused ? 'block' : 'none';

  if (health.bridgeOnline) {
    bridgeDot.className = 'dot ok';
    bridgeText.textContent = 'Bridge: Online';
  } else {
    bridgeDot.className = 'dot';
    bridgeText.textContent = 'Bridge: Offline';
  }

  if (!health.bridgeOnline) {
    discordDot.className = 'dot';
    discordText.textContent = 'Discord: Offline';
  } else if (!health.clientIdConfigured) {
    discordDot.className = 'dot warn';
    discordText.textContent = 'Discord: No ID';
  } else if (health.discordConnected) {
    discordDot.className = 'dot ok';
    discordText.textContent = 'Discord: Connected';
  } else {
    discordDot.className = 'dot';
    discordText.textContent = 'Discord: Disconnected';
  }

  if (activeVideo && activeVideo.title) {
    const stateLabel = activeVideo.paused ? 'Paused' : 'Playing';
    nowPlaying.textContent = `${stateLabel}: ${activeVideo.title}`;
  } else {
    nowPlaying.textContent = 'Tidak ada video aktif';
  }
}

async function refresh() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'POPUP_GET_STATUS' });
    renderStatus(res);
  } catch {
    bridgeDot.className = 'dot';
    bridgeText.textContent = 'Bridge: Error';
  }
}

enabledToggle.addEventListener('change', async () => {
  await chrome.storage.local.set({ enabled: enabledToggle.checked });
  setTimeout(refresh, 150);
});

hideWhenPausedToggle.addEventListener('change', async () => {
  await chrome.storage.local.set({ hideWhenPaused: hideWhenPausedToggle.checked });
  setTimeout(refresh, 150);
});

snoozeBtn.addEventListener('click', async () => {
  const isSnoozed = currentSnoozeUntil > Date.now();
  const nextSnooze = isSnoozed ? 0 : Date.now() + 30 * 60 * 1000;
  await chrome.storage.local.set({ snoozeUntil: nextSnooze });
  updateSnoozeButton(nextSnooze);
  setTimeout(refresh, 150);
});

refresh();
