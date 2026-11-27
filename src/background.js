'use strict';

// All network access lives here, in the extension's own origin, so the
// YouTube page never sees the request and the content script never talks
// to the network directly.

const API_ORIGIN = 'https://returnyoutubedislikeapi.com';
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_SENDER_ORIGIN = 'https://www.youtube.com';

const REQUEST_TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 4096;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;

// Simple global rate limit so a compromised/hostile page can't use us to
// hammer the API: at most RATE_LIMIT requests per RATE_WINDOW_MS.
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 1000;
let requestTimes = [];

// videoId -> { dislikes, likes, expires }
const cache = new Map();
// videoId -> Promise, so concurrent asks for the same video share one fetch
const inFlight = new Map();

function isTrustedSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  if (!sender.tab || sender.frameId !== 0) return false;
  try {
    return new URL(sender.url).origin === ALLOWED_SENDER_ORIGIN;
  } catch {
    return false;
  }
}

function isValidCount(n) {
  return Number.isSafeInteger(n) && n >= 0;
}

function underRateLimit() {
  const now = Date.now();
  requestTimes = requestTimes.filter((t) => now - t < RATE_WINDOW_MS);
  if (requestTimes.length >= RATE_LIMIT) return false;
  requestTimes.push(now);
  return true;
}

function cacheGet(videoId) {
  const hit = cache.get(videoId);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    cache.delete(videoId);
    return null;
  }
  return hit;
}

function cacheSet(videoId, value) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    // Map keeps insertion order, so the first key is the oldest.
    cache.delete(cache.keys().next().value);
  }
  cache.set(videoId, { ...value, expires: Date.now() + CACHE_TTL_MS });
}

async function fetchVotes(videoId) {
  const url = new URL('/votes', API_ORIGIN);
  url.searchParams.set('videoId', videoId);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url.href, {
      method: 'GET',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      mode: 'cors',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const type = res.headers.get('content-type') || '';
    if (!type.startsWith('application/json')) return null;

    const text = await res.text();
    if (text.length > MAX_RESPONSE_BYTES) return null;

    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') return null;
    if (data.id !== videoId) return null;
    if (!isValidCount(data.dislikes) || !isValidCount(data.likes)) return null;

    // Copy only the fields we use; nothing else from the response survives.
    return { dislikes: data.dislikes, likes: data.likes };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getVotes(videoId) {
  const cached = cacheGet(videoId);
  if (cached) return { dislikes: cached.dislikes, likes: cached.likes };

  if (inFlight.has(videoId)) return inFlight.get(videoId);
  if (!underRateLimit()) return null;

  const p = fetchVotes(videoId).then((votes) => {
    inFlight.delete(videoId);
    if (votes) cacheSet(videoId, votes);
    return votes;
  });
  inFlight.set(videoId, p);
  return p;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!isTrustedSender(sender)) return false;
  if (
    !msg ||
    typeof msg !== 'object' ||
    msg.type !== 'getVotes' ||
    typeof msg.videoId !== 'string' ||
    !VIDEO_ID_RE.test(msg.videoId)
  ) {
    return false;
  }

  getVotes(msg.videoId).then((votes) => {
    sendResponse(votes ? { ok: true, videoId: msg.videoId, ...votes } : { ok: false });
  });
  return true; // keep the channel open for the async response
});
