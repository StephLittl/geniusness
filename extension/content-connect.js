// Geniusness – content script to receive "Connect" from the Geniusness web app
// Listens for postMessage from the app and forwards credentials to the background.
// The manifest only injects this on the Geniusness app; the background checks the
// sender and the URLs again before saving anything.

window.addEventListener('message', function (event) {
  // Only messages the page posts to itself, not from iframes or other windows
  if (event.source !== window || event.origin !== window.location.origin) return;
  if (event.data && event.data.type === 'GENIUSNESS_EXTENSION_CONNECT') {
    const { apiBaseUrl, appOrigin, userId, accessToken, refreshToken } = event.data.payload || {};
    chrome.runtime.sendMessage(
      {
        type: 'GENIUSNESS_SAVE_CONNECT',
        payload: {
          apiBaseUrl: apiBaseUrl || event.data.apiBaseUrl,
          appOrigin: appOrigin || event.data.appOrigin || event.origin,
          userId: userId || event.data.userId,
          accessToken: accessToken != null ? accessToken : event.data.accessToken,
          refreshToken: refreshToken != null ? refreshToken : event.data.refreshToken,
        },
      },
      function (response) {
        window.postMessage(
          { type: 'GENIUSNESS_EXTENSION_CONNECT_RESPONSE', ok: response && response.ok, error: response && response.error },
          event.origin
        );
      }
    );
  }
});
