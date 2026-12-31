// Geniusness – content script on puzzle game pages (NYT, Atlantic, BuzzFeed, WaPo, Quintumble)
// Injects "Send to Geniusness" and captures share text (clipboard or DOM).

(function () {
  // Each entry: { pathPrefix, slug } for NYT, or { host, pathPrefix, slug } for other sites.
  // host is matched as hostname === host || hostname.endsWith('.' + host)
  // exact: true matches pathPrefix itself only, not pages under it.
  const GAME_PAGES = [
    // NYT (path-only; script only runs on nytimes.com)
    { pathPrefix: '/games/wordle', slug: 'wordle' },
    { pathPrefix: '/games/connections', slug: 'connections' },
    { pathPrefix: '/games/strands', slug: 'strands' },
    { pathPrefix: '/games/spelling-bee', slug: 'spelling-bee' },
    { pathPrefix: '/puzzles/spelling-bee', slug: 'spelling-bee' },
    { pathPrefix: '/games/letter-boxed', slug: 'letter-boxed' },
    { pathPrefix: '/games/vertex', slug: 'vertex' },
    { pathPrefix: '/games/sudoku', slug: 'sudoku' },
    { pathPrefix: '/crosswords/game/daily', slug: 'crossword' },
    { pathPrefix: '/crosswords/game/mini', slug: 'mini-crossword' },
    { pathPrefix: '/crosswords/game/midi', slug: 'midi-crossword' },
    { pathPrefix: '/games/tiles', slug: 'tiles' },
    // Other publishers
    { host: 'theatlantic.com', pathPrefix: '/games/bracket-city', slug: 'bracket-city' },
    { host: 'buzzfeed.com', pathPrefix: '/pyramid-scheme', slug: 'pyramid-scheme' },
    { host: 'washingtonpost.com', pathPrefix: '/games/keyword', slug: 'keyword' },
    { host: 'washingtonpost.com', pathPrefix: '/games', slug: 'keyword', pathContains: 'keyword' },
    { host: 'washingtonpost.com', pathPrefix: '/games-static/keyword-game', slug: 'keyword' },
    { host: 'games.washingtonpost.com', pathPrefix: '/keyword', slug: 'keyword' },
    { host: 'games.washingtonpost.com', pathPrefix: '/games/keyword', slug: 'keyword' },
    { host: 'quintumble.com', pathPrefix: '/', slug: 'quintumble' },
    // Magnitudle: only the daily game, not /size-it-up/what-if, /pop-culture, /geography
    { host: 'magnitudle.com', pathPrefix: '/size-it-up', slug: 'size-it-up', exact: true },
  ];

  function getGameSlug() {
    let hostname = '';
    let pathname = '';
    try {
      const loc = window.top && window.top.location ? window.top.location : window.location;
      hostname = loc.hostname || '';
      pathname = loc.pathname || '';
    } catch (_) {
      hostname = window.location.hostname || '';
      pathname = window.location.pathname || '';
    }
    const path = (pathname || '').replace(/\/$/, '') || '/';
    for (const entry of GAME_PAGES) {
      let pathMatch = path === entry.pathPrefix || (!entry.exact && entry.pathPrefix !== '/' && path.startsWith(entry.pathPrefix + '/'));
      if (entry.pathContains) pathMatch = pathMatch && path.indexOf(entry.pathContains) !== -1;
      if (entry.host) {
        const hostMatch = hostname === entry.host || hostname.endsWith('.' + entry.host);
        if (hostMatch && pathMatch) return entry.slug;
      } else {
        if (pathMatch) return entry.slug;
      }
    }
    return null;
  }

  function looksLikeShareText(text) {
    if (!text || typeof text !== 'string') return false;
    const t = text.trim();
    if (t.length < 10) return false;
    if (/Wordle\s+\d+\s+\d\/6/i.test(t)) return true;
    if (/Connections\s*[\s\S]*Puzzle\s*#/i.test(t)) return true;
    if (/[🟪🟦🟩🟨⬜🟨🟩]/.test(t)) return true;
    if (/Strands\s*[\s\S]*\d+\s*words/i.test(t)) return true;
    if (/Spelling Bee|Queen Bee|Genius/i.test(t)) return true;
    // Pyramid Scheme: "Solved on Expert Mode in 0:08"
    if (/Solved on Expert Mode in \d+:\d+/i.test(t)) return true;
    // Quintumble: "🎯 98" or similar score
    if (/🎯\s*\d+/.test(t) || /Quintumble/i.test(t)) return true;
    // Bracket City: "Total Score: 98.0"
    if (/Total Score:\s*[\d.]+/i.test(t) || /Bracket City/i.test(t)) return true;
    // Size It Up: "Size It Up #140" ... "Score: 374/500"
    if (/Size It Up\s*#\d+/i.test(t) || /Score:\s*\d{1,3}\s*\/\s*500/i.test(t)) return true;
    // Keyword: time + errors or game name
    if (/Keyword/i.test(t) && /\d+/.test(t)) return true;
    return false;
  }

  function tryGetShareFromDOM() {
    const body = document.body && document.body.innerText;
    if (body && looksLikeShareText(body)) return body;
    const sel = [
      '[data-share-text]',
      '[data-copy-text]',
      '.share-text',
      '.game-result',
      '[class*="share"]',
      '[class*="result"]',
      'button[aria-label*="share" i]',
      'button[aria-label*="copy" i]',
    ];
    for (const q of sel) {
      try {
        const el = document.querySelector(q);
        if (el) {
          const text = el.getAttribute('data-share-text') || el.getAttribute('data-copy-text') || el.innerText || el.textContent;
          if (text && looksLikeShareText(text)) return text.trim();
        }
      } catch (_) {}
    }
    return null;
  }

  /** Wordle: get share text from DOM, or current guess count from NYT localStorage or Statistics modal. Returns "Wordle 0 X/6" so backend can parse. */
  function tryGetWordleScoreFromDOM() {
    const shareFromDom = tryGetShareFromDOM();
    if (shareFromDom && /Wordle\s+\d+\s+\d\s*\/\s*6/i.test(shareFromDom)) return shareFromDom;

    // NYT Wordle stores current game in localStorage. Use boardState length when WIN (most reliable). Try both this frame and top frame (game may be in iframe or parent).
    const storageKeys = ['nyt-wordle-state', 'nyt_wordle_state'];
    const storages = [];
    try {
      storages.push({ storage: localStorage, label: 'local' });
      storages.push({ storage: sessionStorage, label: 'session' });
      if (window.top !== window && window.top.localStorage) storages.push({ storage: window.top.localStorage, label: 'top-local' });
      if (window.top !== window && window.top.sessionStorage) storages.push({ storage: window.top.sessionStorage, label: 'top-session' });
    } catch (_) {}
    for (const { storage, label } of storages) {
      for (const key of storageKeys) {
        try {
          if (!storage || typeof storage.getItem !== 'function') continue;
          const raw = storage.getItem(key);
          if (!raw) continue;
          const state = JSON.parse(raw);
          if (!state || state.gameStatus !== 'WIN') continue;
          let guesses = null;
          if (Array.isArray(state.boardState)) {
            const filled = state.boardState.filter(function (row) { return row && String(row).length >= 5; });
            if (filled.length >= 1 && filled.length <= 6) guesses = filled.length;
          }
          if (guesses == null && state.rowIndex != null) {
            guesses = typeof state.rowIndex === 'number' ? state.rowIndex : parseInt(state.rowIndex, 10);
            if (guesses === 0) guesses = 1;
          }
          if (guesses != null && guesses >= 1 && guesses <= 6) return 'Wordle 0 ' + guesses + '/6';
        } catch (_) {}
      }
    }
    // NYT Wordle V2: games-state-wordleV2/... has structure { states: [{ data: { gameStatus, boardState, ... } }] }
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf('games-state-wordle') !== 0) continue;
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        try {
          const p = JSON.parse(raw);
          const top = p && p.value && typeof p.value === 'object' ? p.value : p;
          const states = top && top.states;
          if (states == null) continue;
          const isArr = Array.isArray(states);
          const list = (isArr ? states : (typeof states === 'object' ? Object.values(states) : []))
            .slice().sort((a, b) => String((b && b.printDate) || '').localeCompare(String((a && a.printDate) || '')));
          if (list.length && list[0] && list[0].printDate) list.length = 1; // only the newest puzzle counts
          for (let j = 0; j < list.length; j++) {
            const entry = list[j];
            if (!entry || typeof entry !== 'object') continue;
            const s = entry.data && typeof entry.data === 'object' ? entry.data : entry;
            const status = s.gameStatus || s.game_status || s.status;
            if (status !== 'WIN' && status !== 'win') continue;
            const board = s.boardState || s.board_state || s.board;
            let guesses = null;
            if (Array.isArray(board)) {
              const filled = board.filter(function (row) { return row && String(row).length >= 5; });
              if (filled.length >= 1 && filled.length <= 6) guesses = filled.length;
            }
            if (guesses == null && s.rowIndex != null) guesses = Math.min(6, Math.max(1, parseInt(s.rowIndex, 10) || 0));
            if (guesses != null && guesses >= 1 && guesses <= 6) return 'Wordle 0 ' + guesses + '/6';
          }
        } catch (_) {}
      }
    } catch (_) {}

    const body = document.body && document.body.innerText;
    if (!body || !/GUESS DISTRIBUTION/i.test(body)) return null;

    // Find the row that represents today's result (highlighted / current)
    const distributionSelectors = [
      '[class*="current"]',
      '[class*="highlight"]',
      '[class*="today"]',
      '[class*="active"]',
      '[class*="selected"]',
      '[data-current="true"]',
      '[data-today="true"]',
    ];
    for (const sel of distributionSelectors) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          const text = (el.textContent || el.innerText || '').trim();
          const guessMatch = text.match(/\b([1-6])\b/);
          if (guessMatch && guessMatch[1]) {
            const g = parseInt(guessMatch[1], 10);
            if (g >= 1 && g <= 6) return 'Wordle 0 ' + g + '/6';
          }
        }
      } catch (_) {}
    }

    // Fallback: find GUESS DISTRIBUTION section and look for a row with green bar
    try {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      let node;
      while ((node = walker.nextNode())) {
        if ((node.textContent || '').indexOf('GUESS DISTRIBUTION') !== -1) {
          const container = node.closest ? node.closest('[class*="distribution"], [class*="Distribution"], [class*="stats"], [class*="modal"]') || node : node;
          const rows = (container || document.body).querySelectorAll('[class*="row"], [class*="bar"], [class*="guess"], li, [role="listitem"]');
          for (const row of rows) {
            const style = window.getComputedStyle ? window.getComputedStyle(row) : {};
            const bg = (style.backgroundColor || '').toLowerCase();
            const isHighlight = /green|rgb\s*\(\s*106\s*,\s*170\s*,\s*100|#6aaa64|var\s*\(--.*green/i.test(bg) || row.getAttribute('data-current') === 'true';
            if (isHighlight) {
              const m = (row.textContent || '').match(/\b([1-6])\b/);
              if (m && m[1]) return 'Wordle 0 ' + m[1] + '/6';
            }
          }
          break;
        }
      }
    } catch (_) {}

    return null;
  }

  /** True when we're inside the Keyword game iframe (not the parent wrapper). */
  function isKeywordIframe() {
    return /\/games-static\/keyword-game\//.test(window.location.pathname || '');
  }

  /** True if some element containing the given text is visible (not display:none / visibility:hidden / zero size). */
  function isTextVisibleInDOM(textToFind) {
    if (!textToFind || !document.body) return false;
    try {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while ((node = walker.nextNode())) {
        if (node.textContent && node.textContent.indexOf(textToFind) !== -1) {
          let el = node.parentElement;
          if (!el) continue;
          const style = window.getComputedStyle ? window.getComputedStyle(el) : {};
          const display = (style.display || '').toLowerCase();
          const visibility = (style.visibility || '').toLowerCase();
          const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { height: 0, width: 0 };
          if (display !== 'none' && visibility !== 'hidden' && rect.height > 0 && rect.width > 0) {
            return true;
          }
        }
      }
    } catch (_) {}
    return false;
  }

  /** Get visible text from this document and same-origin iframes (Connections results are often in an iframe). */
  function getBodyTextIncludingIframes() {
    const parts = [];
    try {
      if (document.body && document.body.innerText) parts.push(document.body.innerText);
      const frames = document.querySelectorAll('iframe');
      for (let i = 0; i < frames.length; i++) {
        try {
          const doc = frames[i].contentDocument;
          if (doc && doc.body && doc.body.innerText) {
            parts.push(doc.body.innerText);
          }
        } catch (_) {}
      }
    } catch (_) {}
    return parts.join('\n');
  }

  /** Returns true when the page shows a finished game (share text or Keyword time/errors). */
  function isGameComplete(slug) {
    const body = document.body && document.body.innerText;

    // Bracket City: only once the results screen ("YOUR SCORE" ... "Score 98.0 pts") is showing
    if (slug === 'bracket-city') return readBracketCityResult() != null;

    // Quintumble: only while its game-over panel is open after a solved game
    if (slug === 'quintumble') {
      const panel = document.getElementById('gameOverContainer');
      return !!(panel && panel.classList.contains('visible') && tryGetQuintumbleShareText());
    }

    // Size It Up: once the final total out of 500 is on screen
    if (slug === 'size-it-up') return tryGetSizeItUpShareText() != null;

    // Crosswords: solved state comes from NYT's own stats API (checked in the background, cached)
    if (CROSSWORD_TYPES[slug]) {
      refreshCrosswordResult(slug);
      return crosswordResult != null || tryGetCrosswordTimeFromDOM() != null;
    }
    
    // Keyword: only in the game iframe, and only on the results view. The top bar
    // ("00:22Guesses: 7/Avg. 10") shows time and guesses all game; the results add a
    // line of its own reading "7 guesses".
    if (slug === 'keyword') {
      if (!isKeywordIframe()) return false;  // Parent page: no button (iframe will show it)
      if (!body) return false;
      const hasTime = /\d{2}:\d{2}/.test(body);
      const hasResultLine = /^\s*\d+ guesses?\s*$/im.test(body);
      return hasTime && hasResultLine;
    }
    
    // Wordle: require results-only indicators (no "Share" alone – that's in the page header). Any one of these means the results view is visible.
    if (slug === 'wordle') {
      if (!body) return false;
      const hasShareLine = /Wordle\s+\d+\s+\d\/6/i.test(body);
      const hasStatistics = /Statistics/i.test(body);
      const hasEmoji = /[🟪🟦🟩🟨⬜]/.test(body);
      return hasShareLine || hasStatistics || hasEmoji;
    }
    
    // Connections: complete when the results popup is visible. Results are often inside an iframe, so check main doc + all iframes.
    if (slug === 'connections') {
      const fullText = getBodyTextIncludingIframes();
      const hasConnections = fullText && /Connections/i.test(fullText);
      const hasPuzzleNum = fullText && /Puzzle\s*#\d+/i.test(fullText);
      const hasShareYourResults = fullText && /Share Your Results/i.test(fullText);
      const hasPerfect = fullText && /Perfect!/i.test(fullText);
      const hasCompleted = fullText && /Completed/i.test(fullText);
      const hasStreak = fullText && /(Current Streak|Max Streak|Win\s*%)/i.test(fullText);
      const hasHowTough = fullText && /How tough was today/i.test(fullText);
      const hasConnectionsBot = fullText && /Connections Bot/i.test(fullText);
      const hasResultsPopup = hasShareYourResults || ((hasPerfect || hasCompleted) && hasStreak) || (hasHowTough && hasConnectionsBot);
      if (!fullText || !hasConnections) return false;
      // Require at least one results phrase visible (text can be split across nodes, so try several)
      const resultsVisible = ['Share Your Results', 'Perfect!', 'Current Streak', 'How tough'].some(function (phrase) { return isTextVisibleInDOM(phrase); });
      if (hasResultsPopup && resultsVisible) return true;
      if (!hasPuzzleNum) return false;  // grid fallback needs puzzle context
      function hasFullConnectionsGrid(text) {
        if (!text || typeof text !== 'string') return false;
        const y = (text.match(/🟨/g) || []).length, g = (text.match(/🟩/g) || []).length, b = (text.match(/🟦/g) || []).length, p = (text.match(/🟪/g) || []).length;
        return y >= 4 && g >= 4 && b >= 4 && p >= 4;
      }
      if (hasFullConnectionsGrid(fullText)) return true;
      const shareText = tryGetShareFromDOM();
      return shareText != null && hasFullConnectionsGrid(shareText);
    }
    
    // Spelling Bee: only when results/summary is visible (rank or "You found X words"). Require visible DOM so button disappears when leaving results.
    if (slug === 'spelling-bee') {
      if (!body || !/Spelling Bee/i.test(body)) return false;
      const hasYouFound = /You found \d+ words?/i.test(body);
      const hasRank = /Genius|Queen Bee|Great|Nice|Good|Solid|Amazing/i.test(body);
      const hasResults = hasYouFound || hasRank;
      const resultsVisible = isTextVisibleInDOM('You found') || isTextVisibleInDOM('Queen Bee') || isTextVisibleInDOM('Genius');
      if (hasResults && resultsVisible) return true;
      return false;
    }
    
    // Check if we can extract share text from DOM
    if (tryGetShareFromDOM()) return true;
    
    // Check body text for share-like content
    if (body && looksLikeShareText(body)) return true;
    
    // Game-specific completion indicators (more lenient)
    if (!body) return false;
    
    // Strands: completion message
    if (slug === 'strands' && /words?/i.test(body) && /Strands/i.test(body)) return true;
    
    // Other games: if body has emoji squares or game-specific patterns, assume complete
    if (/[🟪🟦🟩🟨⬜⬛🟥]/.test(body)) return true;
    
    return false;
  }

  // Keyword (Washington Post): no share output; scrape time (seconds) and guesses from page. 
  // Score = time + errors*10, where errors = guesses - 6 (minimum is 6 guesses for a perfect game)
  function tryGetKeywordFromDOM() {
    const text = (document.body && document.body.innerText) || '';
    
    // Parse time from "00:11" format (MM:SS) or "X seconds"
    let time = null;
    const mmssMatch = text.match(/(\d{2}):(\d{2})/);
    if (mmssMatch) {
      const minutes = parseInt(mmssMatch[1], 10);
      const seconds = parseInt(mmssMatch[2], 10);
      time = minutes * 60 + seconds;
    }
    if (time == null) {
      const timeLabel = text.match(/time[:\s]+(\d+)/i);
      if (timeLabel && timeLabel[1]) time = parseInt(timeLabel[1], 10);
    }
    if (time == null) {
      const secMatches = text.matchAll(/(\d+)\s*seconds?/gi);
      for (const m of secMatches) {
        const n = parseInt(m[1], 10);
        if (!isNaN(n) && n < 3600 && (time == null || n > time)) time = n;
      }
    }
    
    // Parse guesses (Keyword uses "Guesses" not "Errors")
    const guessMatch = text.match(/guesses?[:\s]+(\d+)/i) || text.match(/(\d+)\s*guesses?/i);
    const guesses = guessMatch && guessMatch[1] ? parseInt(guessMatch[1], 10) : null;
    
    if (time != null && !isNaN(time) && guesses != null && !isNaN(guesses) && time >= 0 && time < 3600 && guesses >= 6 && guesses < 50) {
      // Calculate errors: guesses - 6 (minimum perfect game is 6 guesses)
      const errors = guesses - 6;
      return 'Time: ' + time + ', Errors: ' + errors;
    }
    return null;
  }

  // ---- Puzzle dates ----
  // Scores are saved under the puzzle's own date where the page says what it is, not the day
  // the button is clicked: Wordle, Connections and Strands change at the player's local
  // midnight, and the crosswords come out the evening before. The server accepts dates
  // within a day of today (Eastern).

  // NYT games keep progress in localStorage as "games-state-<game>/<NYT user id>" (or
  // "/ANON" when signed out): { states: [{ printDate: "2026-12-18", data: {...} }] }.
  // Each game marks a finished puzzle its own way; Spelling Bee has no end, so any counts.
  const NYT_STATE_GAMES = {
    wordle: { key: 'wordleV2', done: (d) => d.status === 'WIN' || d.status === 'FAIL' },
    connections: { key: 'connections', done: (d) => !!d.puzzleComplete },
    strands: { key: 'strands', done: (d) => !!d.isSolved },
    'spelling-bee': { key: 'spelling_bee', done: () => true },
  };

  /** The newest finished puzzle's printDate from NYT's saved progress, or null. */
  function nytSavedPuzzleDate(slug) {
    const game = NYT_STATE_GAMES[slug];
    if (!game) return null;
    const prefix = 'games-state-' + game.key + '/';
    let newest = null;
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(prefix)) continue;
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        for (const st of (parsed && Array.isArray(parsed.states) ? parsed.states : [])) {
          if (!st || !/^\d{4}-\d{2}-\d{2}$/.test(st.printDate || '') || !game.done(st.data || {})) continue;
          if (!newest || st.printDate > newest) newest = st.printDate;
        }
      }
    } catch (_) {}
    return newest;
  }

  /** "Dec 18, 2026" (as Quintumble's share text has it) as YYYY-MM-DD, or null. */
  function shortDateToIso(text) {
    const m = String(text || '').match(/\b([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})\b/);
    if (!m) return null;
    const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase());
    return month < 0 ? null : m[3] + '-' + String(month + 1).padStart(2, '0') + '-' + String(m[2]).padStart(2, '0');
  }

  /** The puzzle's own date for a game, when the page tells us; otherwise null (the server uses today). */
  function puzzleDateFor(slug, shareText) {
    if (CROSSWORD_TYPES[slug]) return crosswordScoreDate();
    if (slug === 'bracket-city') return bracketCityPuzzleDate((document.body && document.body.innerText) || '');
    if (slug === 'quintumble') return shortDateToIso(shareText);
    if (slug === 'size-it-up') return sizeItUpRounds && sizeItUpRounds.puzzleDate;
    return nytSavedPuzzleDate(slug);
  }

  // ---- Bracket City (The Atlantic) ----
  // The results screen reads, one item per line:
  //   "December 18, 1999: <on this day fact>" ... "YOUR SCORE" ... "Score" "98.0 pts"
  //   "Wrong Guesses" "1" "Clues Peeked" "0" "Answers Revealed" "0"
  // The puzzle date is in the URL (?date=2026-12-18); failing that, the "on this day" fact is
  // for the puzzle's month and day.
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

  /** The number on the line after a label ("Wrong Guesses\n1"), or null. */
  function numberAfterLabel(text, label) {
    const m = text.match(new RegExp('^\\s*' + label + '\\s*\\n\\s*(\\d+(?:\\.\\d+)?)', 'im'));
    return m ? parseFloat(m[1]) : null;
  }

  /**
   * The puzzle date: from the URL (/games/bracket-city/?date=2026-12-18) when it has one,
   * else from the "on this day" line's month and day, in the year nearest today (Eastern).
   */
  function bracketCityPuzzleDate(text) {
    try {
      const fromUrl = new URL((window.top || window).location.href).searchParams.get('date');
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromUrl || '')) return fromUrl;
    } catch (_) {
      const m = window.location.search.match(/[?&]date=(\d{4}-\d{2}-\d{2})/);
      if (m) return m[1];
    }
    const m = text.match(/^\s*([A-Za-z]+) (\d{1,2}), \d{4}:/m);
    const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
    const today = easternDate();
    if (month < 0) return today;
    const year = parseInt(today.slice(0, 4), 10);
    const pad = (n) => String(n).padStart(2, '0');
    const dayDiff = (d) => Math.abs(new Date(d + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000;
    const options = [year - 1, year, year + 1].map((y) => y + '-' + pad(month + 1) + '-' + pad(parseInt(m[2], 10)));
    return options.sort((a, b) => dayDiff(a) - dayDiff(b))[0];
  }

  /** { score, date, details } once the results screen is showing, or null. */
  function readBracketCityResult() {
    const text = (document.body && document.body.innerText) || '';
    if (!/^\s*YOUR SCORE\s*$/im.test(text)) return null;
    const m = text.match(/^\s*Score\s*\n\s*(\d+(?:\.\d+)?)\s*pts\b/im);
    if (!m) return null;
    return {
      score: parseFloat(m[1]),
      date: bracketCityPuzzleDate(text),
      details: {
        wrong_guesses: numberAfterLabel(text, 'Wrong Guesses'),
        clues_peeked: numberAfterLabel(text, 'Clues Peeked'),
        answers_revealed: numberAfterLabel(text, 'Answers Revealed'),
      },
    };
  }

  /** Share text in the Atlantic's own format, which the server parses ("Total Score: 98.0"). */
  function bracketCityShareText(result) {
    const d = result.details;
    return 'Bracket City ' + result.date + '\nTotal Score: ' + result.score.toFixed(1) +
      '\nWrong guesses: ' + d.wrong_guesses + '\nPeeks: ' + d.clues_peeked + '\nAnswers Revealed: ' + d.answers_revealed;
  }

  // ---- Quintumble ----
  // At the end of a game Quintumble saves gameState "complete" and its share text in
  // localStorage ("Quintumble - Dec 18, 2026\n\n🎯 87  🟪 2  ⌛ 3:15 ..."). An unsolved game
  // has no 🎯 score, so there is nothing to send. The "Your Stats" menu opens the same
  // game-over panel at any time, hence the gameState check.
  function tryGetQuintumbleShareText() {
    try {
      if (localStorage.getItem('gameState') !== 'complete') return null;
      const share = localStorage.getItem('shareMessage') || '';
      return /🎯\s*\d+/.test(share) ? share : null;
    } catch (_) {
      return null;
    }
  }

  // ---- Size It Up (Magnitudle) ----
  // Share text: "Size It Up #140\n\nScore: 374/500\n\n🟥🟥🟥🟥⬜ 75\n..." (one line per round).
  // The results screen shows only the total, as "374" over "(OUT OF 500)". The round scores
  // come from page-share-capture.js, which passes them along from the game's own server
  // replies when a puzzle is finished or a finished one is loaded (with the puzzle date), and
  // passes the share text when the player clicks Share. Either way the server gets share text
  // in the game's format. With neither, the total from the results screen is sent alone.
  let sizeItUpShare = null;
  let sizeItUpRounds = null; // { rounds: [75, 40, 80, 100, 79], total, puzzleDate }
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data) return;
    if (e.data.source === 'geniusness-size-it-up' && Array.isArray(e.data.rounds) && e.data.rounds.length === 5) {
      sizeItUpRounds = { rounds: e.data.rounds, total: e.data.total, puzzleDate: e.data.puzzleDate || null };
      console.log('[Geniusness] Size It Up ' + (sizeItUpRounds.puzzleDate || '') + ' rounds: ' + sizeItUpRounds.rounds.join(', '));
    } else if (e.data.source === 'geniusness-share' && typeof e.data.text === 'string' && /^\s*Size It Up #\d+/m.test(e.data.text)) {
      sizeItUpShare = e.data.text;
      console.log('[Geniusness] Captured Size It Up share text');
    } else {
      return;
    }
    maybeShowButton();
  });

  /** One round line as the game's share text has it: "🟥🟥🟥🟥⬜ 75". */
  function sizeItUpRoundLine(points) {
    const filled = Math.round(points / 20);
    return '🟥'.repeat(filled) + '⬜'.repeat(5 - filled) + ' ' + points;
  }

  function tryGetSizeItUpShareText() {
    if (sizeItUpShare && /Score:\s*\d{1,3}\s*\/\s*500/i.test(sizeItUpShare)) return sizeItUpShare;
    if (sizeItUpRounds) {
      return 'Size It Up\n\nScore: ' + sizeItUpRounds.total + '/500\n\n' + sizeItUpRounds.rounds.map(sizeItUpRoundLine).join('\n');
    }
    const text = (document.body && document.body.innerText) || '';
    const share = text.match(/Size It Up\s*#\d+[\s\S]{0,40}?Score:\s*\d{1,3}\s*\/\s*500[^\n]*(?:\s*\n[^\S\n]*[🟥⬜]+[^\S\n]+\d{1,3})*/u);
    if (share) return share[0];
    const total = text.match(/^\s*(\d{1,3})\s*\n\s*\(out of 500\)/im) || text.match(/\b(\d{1,3})\s*\/\s*500\b/);
    if (!total || parseInt(total[1], 10) > 500) return null;
    return 'Size It Up\nScore: ' + total[1] + '/500';
  }

  // ---- NYT Crosswords (daily, mini, midi) ----
  // NYT's name for each puzzle, used in its URLs (/crosswords/game/mini) and its API.
  const CROSSWORD_TYPES = { crossword: 'daily', 'mini-crossword': 'mini', 'midi-crossword': 'midi' };
  const CROSSWORD_NAMES = { crossword: 'Crossword', 'mini-crossword': 'Mini', 'midi-crossword': 'Midi' };

  // No share text: the score is the solve time in seconds. NYT's crossword stats API
  // (same origin, so the user's NYT sign-in cookie goes along) says whether today's
  // puzzle is solved and how long it took. Falls back to the "solved ... in 12:34" text.

  /** Today's date in New York (YYYY-MM-DD): the date the server saves the score under. */
  function easternDate() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  }

  /** Seconds from "M:SS" or "H:MM:SS", or null. */
  function clockToSeconds(clock) {
    const parts = String(clock).split(':').map((n) => parseInt(n, 10));
    if (parts.some(isNaN) || parts.length < 2 || parts.length > 3) return null;
    return parts.reduce((total, n) => total * 60 + n, 0);
  }

  function secondsToClock(total) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
  }

  function addDaysTo(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  /** The puzzle date in the URL (/crosswords/game/daily/2026/12/18), or null on the latest-puzzle page. */
  function crosswordDateFromUrl() {
    const m = window.location.pathname.match(/\/crosswords\/game\/[a-z]+\/(\d{4})\/(\d{2})\/(\d{2})/);
    return m ? m[1] + '-' + m[2] + '-' + m[3] : null;
  }

  let crosswordResult = null; // { date, seconds } once the puzzle on screen is solved
  let crosswordCheckedAt = 0;
  let crosswordChecking = false;
  let crosswordPath = window.location.pathname;

  /** { solved, seconds } for a puzzle type's puzzle of a date, or null if NYT has no such puzzle yet. */
  async function fetchCrosswordGame(type, date) {
    const puzzleRes = await fetch('/svc/crosswords/v6/puzzle/' + type + '/' + date + '.json', { credentials: 'include' });
    if (puzzleRes.status === 403 || puzzleRes.status === 404) {
      console.log('[Geniusness] ' + type + ' puzzle ' + date + ': HTTP ' + puzzleRes.status);
      return null; // not released yet
    }
    if (!puzzleRes.ok) throw new Error('puzzle ' + date + ': ' + puzzleRes.status);
    const puzzle = await puzzleRes.json();
    if (!puzzle.id) throw new Error('puzzle ' + date + ' has no id');
    const gameRes = await fetch('/svc/crosswords/v6/game/' + puzzle.id + '.json', { credentials: 'include' });
    if (gameRes.status === 404) return { solved: false, seconds: 0 }; // never opened
    if (!gameRes.ok) throw new Error('game ' + date + ': ' + gameRes.status);
    const calcs = (await gameRes.json()).calcs || {};
    return { solved: !!calcs.solved, seconds: calcs.secondsSpentSolving || 0 };
  }

  /**
   * { date, seconds } for the newest solved puzzle among the dates, from the progress NYT keeps in
   * localStorage ("games-state-crossword_mini/<NYT user id>", or ".../ANON" when signed out):
   * { states: [{ printDate: "2026-12-18", data: { firstSolve: 27, ... } }] }.
   * firstSolve is the time of the first solve, so replaying a finished puzzle doesn't change it.
   */
  function readCrosswordFromStorage(type, dates) {
    const prefix = 'games-state-crossword_' + type + '/';
    let states = [];
    try {
      const keys = Object.keys(localStorage).filter((k) => k.startsWith(prefix));
      keys.sort((a, b) => a.endsWith('/ANON') - b.endsWith('/ANON')); // signed-in progress first
      for (const key of keys) {
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        if (parsed && Array.isArray(parsed.states)) states = states.concat(parsed.states);
      }
    } catch (_) {}
    for (const date of dates) {
      const state = states.find((st) => st && st.printDate === date && st.data && st.data.firstSolve > 0);
      if (state) return { date, seconds: state.data.firstSolve };
    }
    return null;
  }

  /**
   * Finds the solved puzzle on screen; at most every 5s, then re-checks the button.
   * A dated URL names the puzzle. The latest-puzzle page shows tomorrow's puzzle once NYT
   * has released it (10pm Eastern, 6pm weekends), so try tomorrow first, then today.
   */
  async function refreshCrosswordResult(slug) {
    if (window.location.pathname !== crosswordPath) { // moved to another puzzle in the same tab
      crosswordPath = window.location.pathname;
      crosswordResult = null;
      crosswordCheckedAt = 0;
    }
    if (crosswordResult) return;
    const today = easternDate();
    const urlDate = crosswordDateFromUrl();
    const candidates = urlDate ? [urlDate] : [addDaysTo(today, 1), today];

    // The browser's own copy of the progress: instant, so check it every time
    const stored = readCrosswordFromStorage(CROSSWORD_TYPES[slug], candidates);
    if (stored) {
      crosswordResult = stored;
      console.log('[Geniusness] ' + CROSSWORD_NAMES[slug] + ' ' + stored.date + ' solved in ' + secondsToClock(stored.seconds) + ' (saved progress)');
      return;
    }

    // Otherwise ask NYT's stats API
    if (crosswordChecking || Date.now() - crosswordCheckedAt < 5000) return;
    crosswordChecking = true;
    crosswordCheckedAt = Date.now();
    try {
      // Use the newest solved one: NYT may serve tomorrow's puzzle before release, so an
      // unsolved tomorrow doesn't mean today's isn't the one to send
      for (const date of candidates) {
        const game = await fetchCrosswordGame(CROSSWORD_TYPES[slug], date);
        console.log('[Geniusness] ' + CROSSWORD_NAMES[slug] + ' ' + date + ':', game ? (game.solved ? 'solved' : 'not solved') + ', ' + game.seconds + 's' : 'not released');
        if (game && game.solved && game.seconds > 0) {
          crosswordResult = { date, seconds: game.seconds };
          maybeShowButton();
          break;
        }
      }
    } catch (e) {
      console.warn('[Geniusness] ' + CROSSWORD_NAMES[slug] + ' stats lookup failed, using page text instead:', e.message);
    } finally {
      crosswordChecking = false;
    }
  }

  /** Date the score counts for: the puzzle's own date, which the server accepts within a day of today. */
  function crosswordScoreDate() {
    return (crosswordResult && crosswordResult.date) || crosswordDateFromUrl() || easternDate();
  }

  /** Seconds from the completion message ("You solved a Tuesday puzzle in 12:34"), or null. */
  function tryGetCrosswordTimeFromDOM() {
    const text = (document.body && document.body.innerText) || '';
    const m = text.match(/solved[^\n]{0,60}?\bin\s+(\d{1,2}(?::\d{2}){1,2})/i);
    return m ? clockToSeconds(m[1]) : null;
  }

  function tryGetCrosswordShareText(slug) {
    const seconds = crosswordResult ? crosswordResult.seconds : tryGetCrosswordTimeFromDOM();
    return seconds ? CROSSWORD_NAMES[slug] + ' ' + crosswordScoreDate() + ' solved in ' + secondsToClock(seconds) : null;
  }

  function createButton() {
    const slug = getGameSlug();
    if (!slug) return;

    const existing = document.getElementById('geniusness-extension-root');
    if (existing) return;

    if (!document.body) {
      setTimeout(maybeShowButton, 100);
      return;
    }

    if (!isGameComplete(slug)) return;

    const root = document.createElement('div');
    root.id = 'geniusness-extension-root';
    root.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      z-index: 2147483646;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    `;

    const btn = document.createElement('button');
    btn.textContent = 'Send to Geniusness';
    btn.style.cssText = `
      padding: 10px 16px;
      background: #4a7c59;
      color: white;
      border: none;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    `;
    btn.addEventListener('click', async () => {
      let shareText = null;
      if (slug === 'wordle') {
        shareText = tryGetWordleScoreFromDOM();
      } else if (slug === 'keyword') {
        shareText = tryGetKeywordFromDOM();
      } else if (slug === 'quintumble') {
        shareText = tryGetQuintumbleShareText();
      } else if (slug === 'size-it-up') {
        shareText = tryGetSizeItUpShareText();
      } else if (slug === 'bracket-city') {
        const result = readBracketCityResult();
        shareText = result && bracketCityShareText(result);
      } else if (CROSSWORD_TYPES[slug]) {
        shareText = tryGetCrosswordShareText(slug);
      } else {
        shareText = tryGetShareFromDOM();
      }
      if (!shareText) {
        const paste = window.prompt(
          slug === 'keyword'
            ? 'Couldn\'t read time and errors from the page. Paste "Time: X, Errors: Y" (e.g. Time: 11, Errors: 1):'
            : CROSSWORD_TYPES[slug]
              ? 'Couldn\'t read your solve time. Enter it as M:SS (e.g. 12:34):'
              : 'Couldn\'t read the result from the page. Paste your puzzle share text (from the game\'s Share button) if you have it:'
        );
        const keywordMatch = slug === 'keyword' && paste && (/Time:\s*\d+.*Errors:\s*\d+/i.test(paste) || /^\d+\s*,\s*\d+$/.test(paste.trim()));
        const crosswordMatch = CROSSWORD_TYPES[slug] && paste && /^\d{1,2}(:\d{2}){1,2}$/.test(paste.trim());
        const otherMatch = slug !== 'keyword' && !CROSSWORD_TYPES[slug] && paste && looksLikeShareText(paste);
        if (crosswordMatch) shareText = CROSSWORD_NAMES[slug] + ' solved in ' + paste.trim();
        else if (keywordMatch || otherMatch) shareText = paste;
      }
      if (!shareText) {
        alert(slug === 'keyword'
          ? 'Couldn\'t find time and errors on the page. Make sure you\'ve finished the game and try again.'
          : "Couldn't get your score from the page. Make sure you've finished the game and the results are visible.");
        return;
      }
      const puzzleDate = puzzleDateFor(slug, shareText);
      if (puzzleDate) console.log('[Geniusness] Sending ' + slug + ' for puzzle date ' + puzzleDate);
      btn.disabled = true;
      btn.textContent = 'Sending…';
      try {
        const response = await chrome.runtime.sendMessage({
          type: 'GENIUSNESS_SUBMIT_SCORE',
          payload: { shareText, gameSlug: slug, date: puzzleDate },
        });
        if (response && response.ok) {
          btn.textContent = 'Sent ✓';
          btn.style.background = '#2d5a3d';
          setTimeout(() => {
            btn.textContent = 'Send to Geniusness';
            btn.style.background = '#4a7c59';
            btn.disabled = false;
          }, 2000);
        } else {
          btn.textContent = 'Send to Geniusness';
          btn.disabled = false;
          alert(response && response.error ? response.error : 'Failed to send score.');
        }
      } catch (e) {
        btn.textContent = 'Send to Geniusness';
        btn.disabled = false;
        const msg = (e && e.message) || '';
        if (msg.includes('Extension context invalidated')) {
          alert('The extension was reloaded or updated. Please refresh this page (F5 or reload) and try again.');
        } else {
          alert('Extension error: ' + (msg || 'Check that you are connected in the extension popup.'));
        }
      }
    });

    root.appendChild(btn);
    document.body.appendChild(root);
  }

  /** Show button when game is complete; remove it when completion indicators disappear.
   *  Button exists only when: (1) getGameSlug() matches this page, and (2) isGameComplete(slug) is true.
   *  For Connections: results popup must be open (fullText has "Share Your Results" / "Perfect!" / etc.) and at least one of those phrases must be visible in the DOM. */
  function maybeShowButton() {
    const slug = getGameSlug();
    const root = document.getElementById('geniusness-extension-root');

    if (!slug) {
      if (root) root.remove();
      return;
    }

    const complete = isGameComplete(slug);
    if (root) {
      if (!complete) root.remove();
    } else if (complete) {
      createButton();
    }
  }

  // Opened from the Geniusness home page as .../games/wordle#geniusness-start=crane:
  // type the league's starting word into an empty board. Enter is left to the player.
  function autofillWordleStartingWord() {
    if (window.top !== window || getGameSlug() !== 'wordle') return;
    const m = (window.location.hash || '').match(/geniusness-start=([a-z]{5})\b/i);
    if (!m) return;
    const word = m[1].toLowerCase();
    console.log('[Geniusness] Autofill: starting word ' + word);
    // Drop the hash so a reload doesn't type the word again
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (_) {}

    const started = Date.now();
    (function attempt() {
      if (Date.now() - started > 15000) {
        console.log('[Geniusness] Autofill: gave up, board or keyboard not found (keys: ' + document.querySelectorAll('button[data-key]').length + ', tiles: ' + document.querySelectorAll('[data-testid="tile"]').length + ', dialog open: ' + !!document.querySelector('[role="dialog"]') + ')');
        return;
      }
      // Welcome screen: press Play to reach the board
      const play = document.querySelector('button[data-testid="Play"]');
      if (play && play.offsetParent !== null) {
        play.click();
        return setTimeout(attempt, 500);
      }
      const keys = {};
      document.querySelectorAll('button[data-key]').forEach(function (b) { keys[b.getAttribute('data-key').toLowerCase()] = b; });
      const tiles = document.querySelectorAll('[data-testid="tile"]');
      if (!keys.a || !tiles.length || document.querySelector('[role="dialog"]')) return setTimeout(attempt, 300);
      // Only an untouched board: never add to a game already under way
      const busy = Array.prototype.some.call(tiles, function (t) {
        const state = t.getAttribute('data-state');
        return (state && state !== 'empty') || (t.textContent || '').trim();
      });
      if (busy) {
        console.log('[Geniusness] Autofill: board already has letters, not typing');
        return;
      }
      console.log('[Geniusness] Autofill: typing ' + word);
      let i = 0;
      (function typeNext() {
        if (i >= word.length) return;
        const key = keys[word[i++]];
        if (key) key.click();
        setTimeout(typeNext, 60);
      })();
    })();
  }

  function init() {
    autofillWordleStartingWord();
    if (getGameSlug()) console.log('[Geniusness] Watching ' + getGameSlug() + ' on ' + window.location.href);
    function scheduleCheck() {
      maybeShowButton();
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scheduleCheck);
    } else {
      scheduleCheck();
    }
    // Retry after a short delay for SPAs that reveal completion state later
    setTimeout(scheduleCheck, 1500);
    setTimeout(scheduleCheck, 4000);

    // When the DOM changes (e.g. game shows results), re-check. Throttle to avoid excessive work.
    let checkScheduled = false;
    function throttledCheck() {
      if (checkScheduled) return;
      checkScheduled = true;
      setTimeout(function () {
        checkScheduled = false;
        maybeShowButton();
      }, 500);
    }
    const observer = new MutationObserver(throttledCheck);
    function observeBody() {
      if (!document.body) {
        setTimeout(observeBody, 100);
        return;
      }
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'aria-hidden'] });
    }
    if (document.body) observeBody();
    else document.addEventListener('DOMContentLoaded', observeBody);

    // Connections/Spelling Bee often hide the results (class/style) without removing nodes; re-check periodically so the button disappears when leaving results.
    setInterval(function () {
      const slug = getGameSlug();
      if ((slug === 'connections' || slug === 'spelling-bee' || slug === 'size-it-up') && document.getElementById('geniusness-extension-root')) {
        maybeShowButton();
      }
    }, 1500);
  }

  init();
})();
