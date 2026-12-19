// Geniusness extension – background service worker
// Handles: fetching games list, parsing share text, submitting daily score

const STORAGE_KEYS = {
  API_BASE_URL: 'geniusness_api_base_url',
  APP_ORIGIN: 'geniusness_app_origin',
  USER_ID: 'geniusness_user_id',
  ACCESS_TOKEN: 'geniusness_access_token',
  REFRESH_TOKEN: 'geniusness_refresh_token',
};

async function getStorage() {
  const result = await chrome.storage.sync.get([
    STORAGE_KEYS.API_BASE_URL,
    STORAGE_KEYS.APP_ORIGIN,
    STORAGE_KEYS.USER_ID,
    STORAGE_KEYS.ACCESS_TOKEN,
    STORAGE_KEYS.REFRESH_TOKEN,
  ]);
  return {
    apiBaseUrl: (result[STORAGE_KEYS.API_BASE_URL] || '').replace(/\/$/, ''),
    appOrigin: (result[STORAGE_KEYS.APP_ORIGIN] || '').replace(/\/$/, ''),
    userId: result[STORAGE_KEYS.USER_ID] || null,
    accessToken: result[STORAGE_KEYS.ACCESS_TOKEN] || null,
    refreshToken: result[STORAGE_KEYS.REFRESH_TOKEN] || null,
  };
}

const RECONNECT_ERROR = 'Session expired. Open Geniusness and connect the extension again.';

// Calls the API with the stored access token. On 401, refreshes the session once
// and retries; if that fails, clears the tokens so the user reconnects.
async function apiFetch(path, options = {}) {
  const { apiBaseUrl, accessToken, refreshToken } = await getStorage();
  if (!accessToken) throw new Error(RECONNECT_ERROR);

  const send = (token) =>
    fetch(`${apiBaseUrl}${path}`, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
    });

  let res = await send(accessToken);
  if (res.status !== 401) return res;

  if (refreshToken) {
    const refreshRes = await fetch(`${apiBaseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (refreshRes.ok) {
      const session = await refreshRes.json();
      await chrome.storage.sync.set({
        [STORAGE_KEYS.ACCESS_TOKEN]: session.access_token,
        [STORAGE_KEYS.REFRESH_TOKEN]: session.refresh_token,
      });
      res = await send(session.access_token);
      if (res.status !== 401) return res;
    }
  }

  await chrome.storage.sync.remove([STORAGE_KEYS.ACCESS_TOKEN, STORAGE_KEYS.REFRESH_TOKEN]);
  throw new Error(RECONNECT_ERROR);
}

async function getGameIdBySlug(slug) {
  const res = await apiFetch('/api/league/games');
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let detail = body.slice(0, 200);
    try { detail = JSON.parse(body).error || detail; } catch (_) {}
    throw new Error(`Failed to fetch games list (${res.status} from ${res.url})${detail ? ': ' + detail : ''}`);
  }
  const data = await res.json();
  const games = data.games || [];
  const game = games.find((g) => (g.slug || '').toLowerCase() === slug.toLowerCase());
  return game ? game.gameid : null;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GENIUSNESS_SUBMIT_SCORE') {
    const { shareText, gameSlug, date } = message.payload || {};
    (async () => {
      try {
        const { apiBaseUrl, accessToken } = await getStorage();
        if (!apiBaseUrl || !accessToken) {
          sendResponse({ ok: false, error: 'Extension not connected. Set API URL and connect from Geniusness.' });
          return;
        }
        if (!shareText || !gameSlug) {
          sendResponse({ ok: false, error: 'Missing share text or game.' });
          return;
        }
        const gameId = await getGameIdBySlug(gameSlug);
        if (!gameId) {
          sendResponse({ ok: false, error: `Unknown game: ${gameSlug}` });
          return;
        }
        const parseRes = await apiFetch('/api/share-parser/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gameId, shareText }),
        });
        const parseData = await parseRes.json();
        if (!parseRes.ok) {
          sendResponse({ ok: false, error: parseData.error || 'Could not parse score from share text.' });
          return;
        }
        const score = parseData.score;
        if (score == null || isNaN(score)) {
          sendResponse({ ok: false, error: 'Could not extract score from share text.' });
          return;
        }
        const dailyRes = await apiFetch('/api/scores/daily', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game_id: gameId, score, details: parseData.details || null, ...(date ? { date } : {}) }),
        });
        const dailyData = await dailyRes.json();
        if (!dailyRes.ok) {
          sendResponse({ ok: false, error: dailyData.error || 'Failed to save score.' });
          return;
        }
        sendResponse({ ok: true, score, date: dailyData.score && dailyData.score.date });
      } catch (err) {
        sendResponse({ ok: false, error: err.message || 'Network or server error.' });
      }
    })();
    return true;
  }

  if (message.type === 'GENIUSNESS_SAVE_CONNECT') {
    const { apiBaseUrl, appOrigin, userId, accessToken, refreshToken } = message.payload || {};
    (async () => {
      try {
        const toSet = {};
        if (apiBaseUrl != null) toSet[STORAGE_KEYS.API_BASE_URL] = (apiBaseUrl || '').replace(/\/$/, '');
        if (appOrigin != null) toSet[STORAGE_KEYS.APP_ORIGIN] = (appOrigin || '').replace(/\/$/, '');
        if (userId != null) toSet[STORAGE_KEYS.USER_ID] = userId || null;
        if (accessToken != null) toSet[STORAGE_KEYS.ACCESS_TOKEN] = accessToken || null;
        if (refreshToken != null) toSet[STORAGE_KEYS.REFRESH_TOKEN] = refreshToken || null;
        await chrome.storage.sync.set(toSet);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (message.type === 'GENIUSNESS_GET_STORAGE') {
    getStorage().then((s) => sendResponse(s));
    return true;
  }

  return false;
});
