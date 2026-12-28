const STORAGE_KEYS = {
  API_BASE_URL: 'geniusness_api_base_url',
  APP_ORIGIN: 'geniusness_app_origin',
  USER_ID: 'geniusness_user_id',
  ACCESS_TOKEN: 'geniusness_access_token',
};

// Same default as background.js
const DEFAULT_ORIGIN = 'https://geniusness.onrender.com';

document.addEventListener('DOMContentLoaded', async () => {
  const apiInput = document.getElementById('api-url');
  const appInput = document.getElementById('app-origin');
  const saveBtn = document.getElementById('save');
  const openAppBtn = document.getElementById('open-app');
  const statusEl = document.getElementById('status');

  const stored = await chrome.storage.sync.get([
    STORAGE_KEYS.API_BASE_URL,
    STORAGE_KEYS.APP_ORIGIN,
    STORAGE_KEYS.USER_ID,
    STORAGE_KEYS.ACCESS_TOKEN,
  ]);
  // Show only addresses the extension will actually use (an old localhost one is ignored)
  const shown = (saved) => {
    const url = (saved || '').replace(/\/$/, '');
    return url.startsWith(DEFAULT_ORIGIN) ? url : '';
  };
  apiInput.value = shown(stored[STORAGE_KEYS.API_BASE_URL]);
  appInput.value = shown(stored[STORAGE_KEYS.APP_ORIGIN]);
  const userId = stored[STORAGE_KEYS.USER_ID];
  const connected = !!(userId && stored[STORAGE_KEYS.ACCESS_TOKEN]);
  if (connected) {
    statusEl.textContent = 'Connected (user linked)';
    statusEl.className = 'status connected';
  } else {
    statusEl.textContent = 'Not connected – click “Open Geniusness & connect”';
    statusEl.className = 'status disconnected';
  }

  saveBtn.addEventListener('click', async () => {
    const apiBaseUrl = (apiInput.value || '').trim().replace(/\/$/, '');
    const appOrigin = (appInput.value || '').trim().replace(/\/$/, '');
    await chrome.storage.sync.set({
      [STORAGE_KEYS.API_BASE_URL]: apiBaseUrl || '',
      [STORAGE_KEYS.APP_ORIGIN]: appOrigin || '',
    });
    statusEl.textContent = apiBaseUrl || appOrigin ? 'Settings saved' : 'Using the default Geniusness server';
    statusEl.className = 'status ' + (connected ? 'connected' : 'disconnected');
  });

  openAppBtn.addEventListener('click', () => {
    const appOrigin = (appInput.value || '').trim().replace(/\/$/, '') || DEFAULT_ORIGIN;
    chrome.tabs.create({ url: `${appOrigin}/connect-extension` });
  });
});
