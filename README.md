# Dislike Count

A small Chrome/Edge extension (Manifest V3) that shows the dislike count next to the dislike button on YouTube watch pages.

## Where the number comes from

YouTube stopped making dislike counts public in December 2021, so no extension can read the real number. This one asks the [Return YouTube Dislike](https://returnyoutubedislike.com) API, which estimates the count from archived data and from its own users' votes. Treat the number as an estimate.

## Install

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.
4. Open any YouTube video.

## Security design

The extension keeps its attack surface as small as it can:

- **No permissions.** It does not request `tabs`, `storage`, `cookies`, `webRequest`, or any other permission. Its only host permission is the dislike API.
- **Runs on one site only.** The content script runs on `https://www.youtube.com/*`, in the top frame only.
- **Strict CSP.** Extension pages are limited to `default-src 'none'; script-src 'self'; connect-src https://returnyoutubedislikeapi.com`. Nothing can load or run remote code, and nothing can connect to any other host.
- **No messages from outside.** `externally_connectable` is empty, so no other extension or website can message it. The background worker also accepts messages only from its own content script, in the top frame of `www.youtube.com`.
- **Input validation.** Video IDs must match `^[A-Za-z0-9_-]{11}$` before they are used in a request.
- **Response validation.** The API response must be JSON, under 4 KB, carry the requested video ID, and contain non-negative safe integers. Only `likes` and `dislikes` are kept.
- **Safe DOM writes.** The count is written with `textContent`, never `innerHTML`, so a bad response can't inject markup.
- **Private requests.** Requests send no cookies, no referrer, and refuse redirects. They time out after 8 seconds.
- **Abuse limits.** Results are cached for 5 minutes, there are at most 30 API requests per minute, and each video gets one request with no retry loop.
- **No dependencies or build step.** About 200 lines of plain JavaScript that you can read in a few minutes.

## Limits

No software is perfectly secure. You should know about these limits:

- **Third-party privacy.** The API operator sees the ID of each video you open, and your IP address. Nothing else is sent.
- **YouTube changes.** When YouTube changes its page layout, the count may stop appearing until the selectors in `src/content.js` are updated. Shorts are not supported.
