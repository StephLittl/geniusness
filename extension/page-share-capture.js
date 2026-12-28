// Geniusness – runs in the page itself (not the extension's isolated world) on games whose
// results screen lacks details the extension needs (Size It Up's round scores). Passes them
// to content-nyt-games.js via postMessage, from two places:
//  - the game's own server replies: Size It Up's Supabase calls for finishing a puzzle
//    (submit_size_it_up_puzzle) and loading a finished one (get_todays_size_it_up_player_state,
//    ...) return { puzzle_date, total_score, round_scores: [75, 40, 80, 100, 79], ... }.
//  - whatever the game copies or shares when the player clicks Share.
// It only reads what the game itself fetches or sends; the clipboard is never read.

(function () {
  function post(text) {
    if (typeof text === 'string' && text.trim()) {
      window.postMessage({ source: 'geniusness-share', text }, window.location.origin);
    }
  }

  // ---- Size It Up round scores from the game's server replies ----
  const SIZE_IT_UP_RPC = /\/rest\/v1\/rpc\/(submit_size_it_up_puzzle|get_todays_size_it_up_player_state|get_todays_size_it_up_puzzle_state|get_size_it_up_puzzle_state)\b/;

  function variantOf(body) {
    try {
      return typeof body === 'string' ? JSON.parse(body).p_variant_key : null;
    } catch (_) {
      return null;
    }
  }

  function postRounds(fn, data) {
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !Array.isArray(row.round_scores) || row.round_scores.length !== 5) return;
    // A loaded puzzle counts only once it's finished; a submit reply always is
    if (fn !== 'submit_size_it_up_puzzle' && !row.already_played) return;
    const rounds = row.round_scores.map((n) => Math.max(0, Math.min(100, Math.round(Number(n)))));
    if (rounds.some(isNaN)) return;
    const total = Number.isFinite(Number(row.total_score)) && row.total_score != null
      ? Math.round(Number(row.total_score))
      : rounds.reduce((a, b) => a + b, 0);
    window.postMessage({
      source: 'geniusness-size-it-up',
      rounds,
      total,
      puzzleDate: /^\d{4}-\d{2}-\d{2}$/.test(row.puzzle_date || '') ? row.puzzle_date : null,
    }, window.location.origin);
  }

  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch;
    window.fetch = function (input, init) {
      const promise = origFetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || String(input);
        const m = url.match(SIZE_IT_UP_RPC);
        // Only the daily game (variant "regular"), not What If, Pop Culture or Geography
        if (m && variantOf(init && init.body) === 'regular') {
          promise.then((res) => res.clone().json()).then((data) => postRounds(m[1], data)).catch(() => {});
        }
      } catch (_) {}
      return promise;
    };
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
