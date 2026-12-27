// Geniusness – runs in the page itself (not the extension's isolated world) on games whose
// results screen lacks details that only the share text has (Size It Up's round scores).
// Passes whatever the game copies or shares to content-nyt-games.js via postMessage.
// It only reads what the game itself sends; the clipboard is never read.

(function () {
  function post(text) {
    if (typeof text === 'string' && text.trim()) {
      window.postMessage({ source: 'geniusness-share', text }, window.location.origin);
    }
  }

  const clip = navigator.clipboard;
  if (clip && typeof clip.writeText === 'function') {
    const writeText = clip.writeText.bind(clip);
    clip.writeText = function (text) {
      post(text);
      return writeText(text);
    };
  }
  if (clip && typeof clip.write === 'function') {
    const write = clip.write.bind(clip);
    clip.write = function (items) {
      try {
        for (const item of items || []) {
          if (item.types && item.types.includes('text/plain')) {
            item.getType('text/plain').then((blob) => blob.text()).then(post).catch(() => {});
          }
        }
      } catch (_) {}
      return write(items);
    };
  }
  if (typeof navigator.share === 'function') {
    const share = navigator.share.bind(navigator);
    navigator.share = function (data) {
      if (data) post([data.text, data.url].filter(Boolean).join('\n\n'));
      return share(data);
    };
  }
  // Older copy path: document.execCommand('copy') on a selected textarea
  document.addEventListener('copy', function () {
    const el = document.activeElement;
    if (el && typeof el.value === 'string' && el.selectionStart != null) {
      post(el.value.slice(el.selectionStart, el.selectionEnd));
    } else {
      post(String(window.getSelection() || ''));
    }
  }, true);
})();
