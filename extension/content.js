(() => {
  const TIMEUPDATE_THROTTLE_MS = 4000;

  let boundVideo = null;
  let lastTimeUpdateSent = 0;
  let lastSentKey = '';
  let domObserver = null;

  function getVideoId() {
    const url = new URL(window.location.href);
    if (url.pathname === '/watch') {
      return url.searchParams.get('v') || '';
    }
    const shortsMatch = url.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{6,})/);
    if (shortsMatch) {
      return shortsMatch[1];
    }
    return '';
  }

  function getVideoTitle() {
    const selectors = [
      'ytd-watch-metadata h1 yt-formatted-string',
      '#title h1 yt-formatted-string',
      '#title h1',
      'ytd-reel-video-renderer[is-active] h2.title'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const text = el?.textContent?.trim();
      if (text) return text;
    }
    return document.title.replace(/\s*-\s*YouTube$/, '').trim();
  }

  function isLiveStream() {
    const liveBadge = document.querySelector('.ytp-live-badge');
    if (!liveBadge) return false;
    return liveBadge.offsetParent !== null && !liveBadge.disabled;
  }

  function collectState() {
    const videoId = getVideoId();
    const video = boundVideo || document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (!videoId || !video) {
      return null;
    }

    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;

    return {
      videoId,
      title: getVideoTitle() || 'YouTube Video',
      currentTime,
      duration,
      paused: Boolean(video.paused || video.ended),
      isLive: isLiveStream(),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    };
  }

  function sendUpdate(force = false) {
    const state = collectState();
    if (!state) {
      if (lastSentKey !== 'CLEAR') {
        lastSentKey = 'CLEAR';
        chrome.runtime.sendMessage({ type: 'YT_PRESENCE_CLEAR' }).catch(() => {});
      }
      return;
    }

    const key = `${state.videoId}|${state.paused}|${state.title}|${Math.floor(state.currentTime / 5)}`;
    if (!force && key === lastSentKey) {
      return;
    }
    lastSentKey = key;

    chrome.runtime.sendMessage({
      type: 'YT_PRESENCE_UPDATE',
      payload: state
    }).catch(() => {});
  }

  function onTimeUpdate() {
    const now = Date.now();
    if (now - lastTimeUpdateSent < TIMEUPDATE_THROTTLE_MS) {
      return;
    }
    lastTimeUpdateSent = now;
    sendUpdate(false);
  }

  function bindVideoElement() {
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (!video) return false;
    if (video === boundVideo) return true;

    if (boundVideo) {
      boundVideo.removeEventListener('play', onVideoEvent);
      boundVideo.removeEventListener('pause', onVideoEvent);
      boundVideo.removeEventListener('seeked', onVideoEvent);
      boundVideo.removeEventListener('ended', onVideoEvent);
      boundVideo.removeEventListener('loadedmetadata', onVideoEvent);
      boundVideo.removeEventListener('timeupdate', onTimeUpdate);
    }

    boundVideo = video;
    boundVideo.addEventListener('play', onVideoEvent);
    boundVideo.addEventListener('pause', onVideoEvent);
    boundVideo.addEventListener('seeked', onVideoEvent);
    boundVideo.addEventListener('ended', onVideoEvent);
    boundVideo.addEventListener('loadedmetadata', onVideoEvent);
    boundVideo.addEventListener('timeupdate', onTimeUpdate);
    return true;
  }

  function onVideoEvent() {
    lastTimeUpdateSent = Date.now();
    sendUpdate(true);
  }

  function ensureVideoBound() {
    if (!getVideoId()) {
      sendUpdate(true);
      return;
    }

    if (bindVideoElement()) {
      if (domObserver) {
        domObserver.disconnect();
        domObserver = null;
      }
      sendUpdate(true);
      return;
    }

    if (!domObserver) {
      domObserver = new MutationObserver(() => {
        if (bindVideoElement()) {
          domObserver.disconnect();
          domObserver = null;
          sendUpdate(true);
        }
      });
      domObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  window.addEventListener('yt-navigate-finish', () => {
    lastSentKey = '';
    setTimeout(ensureVideoBound, 250);
  });

  window.addEventListener('yt-page-data-updated', () => {
    sendUpdate(true);
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'GET_VIDEO_STATE') {
      ensureVideoBound();
      sendResponse(collectState());
    }
  });

  ensureVideoBound();
})();
