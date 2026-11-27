'use strict';

// Runs in the extension's isolated world on youtube.com. It only reads the
// video ID from the URL, asks the background worker for the count, and
// writes it into the page with textContent (never innerHTML).

(() => {
  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  const LABEL_CLASS = 'dlc-dislike-count';
  const BUTTON_CLASS = 'dlc-has-count';
  const CHECK_INTERVAL_MS = 1000;

  const DISLIKE_BUTTON_SELECTORS = [
    'ytd-watch-metadata dislike-button-view-model button',
    'ytd-watch-metadata #segmented-dislike-button button',
    'ytd-menu-renderer #top-level-buttons-computed dislike-button-view-model button',
  ];

  const formatter = new Intl.NumberFormat(document.documentElement.lang || undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });

  let currentVideoId = null;
  let currentText = null; // formatted count for currentVideoId, once known
  let requested = false; // one request per video, no retry loops

  function getVideoId() {
    if (location.pathname !== '/watch') return null;
    const id = new URLSearchParams(location.search).get('v');
    return id && VIDEO_ID_RE.test(id) ? id : null;
  }

  function findDislikeButton() {
    for (const sel of DISLIKE_BUTTON_SELECTORS) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function render() {
    const button = findDislikeButton();
    if (!button) return;

    let label = button.querySelector(`.${LABEL_CLASS}`);
    if (currentText === null) {
      label?.remove();
      button.classList.remove(BUTTON_CLASS);
      return;
    }
    if (!label) {
      label = document.createElement('span');
      label.className = LABEL_CLASS;
      button.appendChild(label);
    }
    button.classList.add(BUTTON_CLASS);
    if (label.textContent !== currentText) label.textContent = currentText;
  }

  function requestCount(videoId) {
    requested = true;
    chrome.runtime.sendMessage({ type: 'getVotes', videoId }, (res) => {
      if (chrome.runtime.lastError) return;
      // Ignore late answers for a video we've already navigated away from.
      if (videoId !== currentVideoId) return;
      if (!res || res.ok !== true || res.videoId !== videoId) return;
      if (!Number.isSafeInteger(res.dislikes) || res.dislikes < 0) return;
      currentText = formatter.format(res.dislikes);
      render();
    });
  }

  function tick() {
    const videoId = getVideoId();
    if (videoId !== currentVideoId) {
      currentVideoId = videoId;
      currentText = null;
      requested = false;
      render(); // clear any stale label
    }
    if (!currentVideoId) return;
    if (!requested) requestCount(currentVideoId);
    else render(); // re-attach if YouTube re-rendered the button
  }

  // YouTube is a single-page app: react to its navigation event, and poll as
  // a fallback for re-renders that remove our label.
  document.addEventListener('yt-navigate-finish', tick);
  setInterval(tick, CHECK_INTERVAL_MS);
  tick();
})();
