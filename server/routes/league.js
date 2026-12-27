const crypto = require('crypto');
const express = require('express');
const { generateInviteCode } = require('../lib/inviteCode');
const wordleWords = require('../lib/wordleWords');
const { getEasternDate } = require('../lib/dateUtils');
const { requireLeagueMember } = require('../lib/access');
const { COMMENT_SELECT, formatComment } = require('../lib/comments');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Games in display order: by league_game.sort_order (unset last), then name.
// rows: league_game rows that each carry sort_order and games(*).
function orderedGames(rows) {
  return rows
    .filter((r) => r.games)
    .sort((a, b) =>
      (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || a.games.name.localeCompare(b.games.name)
    )
    .map((r) => r.games);
}

// Validates a league's competition length (type, reset period, dates) and returns the
// league columns to write: { fields } or { error }. Columns that don't apply to the
// type are cleared. start_date is included only when given.
function buildCompetitionFields({ leagueType, resetPeriod, customPeriodDays, startDate, endDate }) {
  if (!['tracking', 'periodic', 'dated'].includes(leagueType)) {
    return { error: 'Invalid league type. Must be tracking, periodic, or dated' };
  }
  if (startDate && !DATE_RE.test(startDate)) return { error: 'Invalid start date' };
  if (endDate && !DATE_RE.test(endDate)) return { error: 'Invalid end date' };

  const fields = { league_type: leagueType, reset_period: null, custom_period_days: null, end_date: null };
  if (startDate) fields.start_date = startDate;

  if (leagueType === 'periodic') {
    if (!['weekly', 'monthly', 'yearly', 'custom'].includes(resetPeriod)) {
      return { error: 'Periodic leagues require a reset period (weekly, monthly, yearly, or custom)' };
    }
    fields.reset_period = resetPeriod;
    if (resetPeriod === 'custom') {
      const days = Number(customPeriodDays);
      if (!Number.isInteger(days) || days <= 0) {
        return { error: 'Custom period requires customPeriodDays > 0' };
      }
      fields.custom_period_days = days;
    }
  }

  if (leagueType === 'dated') {
    if (!startDate || !endDate) {
      return { error: 'Dated leagues require both start and end dates' };
    }
    if (startDate > endDate) {
      return { error: 'Start date must be before end date' };
    }
    fields.end_date = endDate;
  }
  return { fields };
}

module.exports = function (supabase) {
  const router = express.Router();

  router.get('/games', async (req, res) => {
    const { data, error } = await supabase.from('games').select('*');
    if (error) return res.status(500).json({ error: error.message });
    res.json({ games: data });
  });

  router.post('/create', async (req, res) => {
    const userId = req.userId;
    const { name, gameIds, leagueType, requiresStartingWord } = req.body;

    if (!name || !gameIds || gameIds.length === 0) {
      return res.status(400).json({ error: 'Missing league name or games' });
    }

    const competition = buildCompetitionFields(req.body);
    if (competition.error) return res.status(400).json({ error: competition.error });

    // Validate starting word requirement
    if (requiresStartingWord) {
      // Check if another league already requires a starting word
      const { data: existingStartingWordLeague } = await supabase
        .from('league')
        .select('leagueid, name')
        .eq('requires_starting_word', true)
        .single();
      
      if (existingStartingWordLeague) {
        return res.status(400).json({ 
          error: `Another league ("${existingStartingWordLeague.name}") already requires a starting word. Only one league can have this feature enabled.` 
        });
      }

      // Ensure Wordle is in the selected games
      const { data: wordleGame } = await supabase
        .from('games')
        .select('gameid')
        .eq('slug', 'wordle')
        .single();
      
      if (!wordleGame || !gameIds.includes(wordleGame.gameid)) {
        return res.status(400).json({ 
          error: 'Leagues with required starting words must include Wordle' 
        });
      }
    }

    try {
      let raw = generateInviteCode(8);
      let inviteCode = raw.toUpperCase();
      let attempts = 0;
      const maxAttempts = 5;
      while (attempts < maxAttempts) {
        const { data: existing } = await supabase
          .from('league')
          .select('leagueid')
          .eq('invite_code', inviteCode)
          .single();
        if (!existing) break;
        raw = generateInviteCode(8);
        inviteCode = raw.toUpperCase();
        attempts++;
      }

      const leaguePayload = {
        name,
        invite_code: inviteCode,
        created_by: userId,
        requires_starting_word: requiresStartingWord || false,
        ...competition.fields,
      };

      const { data: leagueData, error: leagueError } = await supabase
        .from('league')
        .insert([leaguePayload])
        .select();
      if (leagueError) throw leagueError;

      const leagueId = leagueData[0].leagueid;
      const leagueStartDate = leagueData[0].start_date || getEasternDate();

      const leagueGameRows = gameIds.map((gameid, i) => ({
        leagueid: leagueId,
        gameid,
        start_date: leagueStartDate,
        sort_order: i
      }));
      const { error: lgError } = await supabase
        .from('league_game')
        .insert(leagueGameRows);
      if (lgError) throw lgError;

      const { error: lpError } = await supabase
        .from('league_player')
        .insert([{ leagueid: leagueId, userid: userId }]);
      if (lpError) throw lpError;

      res.status(201).json({ leagueId, inviteCode });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/my', async (req, res) => {
    const userId = req.userId;

    const { data: memberships, error: memErr } = await supabase
      .from('league_player')
      .select('leagueid')
      .eq('userid', userId);
    if (memErr) return res.status(500).json({ error: memErr.message });

    const leagueIds = (memberships || []).map((m) => m.leagueid);
    if (leagueIds.length === 0) return res.json({ leagues: [] });

    const { data: leagues, error } = await supabase
      .from('league')
      .select('leagueid, name, invite_code, league_type, reset_period, start_date, end_date, created_by, created_at')
      .in('leagueid', leagueIds)
      .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });

    // One query for the games active today in all of these leagues, instead of two per league
    const today = getEasternDate();
    const { data: activeLeagueGames, error: lgErr } = await supabase
      .from('league_game')
      .select('leagueid, sort_order, games(*)')
      .in('leagueid', leagueIds)
      .lte('start_date', today)
      .or(`end_date.is.null,end_date.gte.${today}`);
    if (lgErr) return res.status(500).json({ error: lgErr.message });

    const rowsByLeague = {};
    for (const row of activeLeagueGames || []) (rowsByLeague[row.leagueid] ||= []).push(row);
    const leaguesWithGames = leagues.map((l) => ({ ...l, games: orderedGames(rowsByLeague[l.leagueid] || []) }));

    res.json({ leagues: leaguesWithGames });
  });

  router.get('/:id', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { id } = req.params;

    const today = getEasternDate();
    const [leagueRes, gamesRes, playersRes] = await Promise.all([
      supabase.from('league').select('*').eq('leagueid', id).single(),
      supabase
        .from('league_game')
        .select('sort_order, end_date, games(*)')
        .eq('leagueid', id)
        .lte('start_date', today)
        .or(`end_date.is.null,end_date.gte.${today}`),
      supabase
        .from('league_player')
        .select('users(user_id, username, first_name, last_name, email)')
        .eq('leagueid', id),
    ]);
    const league = leagueRes.data;
    if (leagueRes.error || !league) return res.status(404).json({ error: 'League not found' });

    // games: counting today (a game dropped today still counts until tomorrow).
    // currentGames: not dropped, i.e. what the league's settings list.
    const games = orderedGames(gamesRes.data || []);
    const currentGames = orderedGames((gamesRes.data || []).filter((r) => r.end_date == null));
    const players = (playersRes.data || []).map((r) => r.users).filter(Boolean);

    res.json({ ...league, games, currentGames, players });
  });

  // Add games to a league (with optional start_date for backdating)
  router.post('/:id/games', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { id: leagueId } = req.params;
    const { gameIds, startDate } = req.body;
    if (!gameIds || !Array.isArray(gameIds) || gameIds.length === 0) {
      return res.status(400).json({ error: 'Missing gameIds array' });
    }

    const { data: league, error: leagueErr } = await supabase
      .from('league')
      .select('leagueid')
      .eq('leagueid', leagueId)
      .single();
    if (leagueErr || !league) return res.status(404).json({ error: 'League not found' });

    const today = getEasternDate();
    const effectiveStart = startDate || today;

    // Filter out games already active in this league
    const { data: existing } = await supabase
      .from('league_game')
      .select('gameid')
      .eq('leagueid', leagueId)
      .in('gameid', gameIds)
      .is('end_date', null);
    const alreadyActive = new Set((existing || []).map((e) => e.gameid));
    const toAdd = gameIds.filter((g) => !alreadyActive.has(g));
    if (toAdd.length === 0) {
      return res.status(400).json({ error: 'All games are already in the league' });
    }

    const { data: last } = await supabase
      .from('league_game')
      .select('sort_order')
      .eq('leagueid', leagueId)
      .is('end_date', null)
      .not('sort_order', 'is', null)
      .order('sort_order', { ascending: false })
      .limit(1);
    const nextOrder = (last?.[0]?.sort_order ?? -1) + 1;

    const rows = toAdd.map((gameid, i) => ({
      leagueid: leagueId,
      gameid,
      start_date: effectiveStart,
      sort_order: nextOrder + i
    }));
    const { error: insertErr } = await supabase
      .from('league_game')
      .insert(rows);
    if (insertErr) return res.status(400).json({ error: insertErr.message });
    res.status(201).json({ success: true });
  });

  // Drop a game from a league (sets end_date to today)
  router.patch('/:id/games/:gameId', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { id: leagueId, gameId } = req.params;

    const { data: active, error: findErr } = await supabase
      .from('league_game')
      .select('id')
      .eq('leagueid', leagueId)
      .eq('gameid', gameId)
      .is('end_date', null)
      .single();
    if (findErr || !active) return res.status(404).json({ error: 'Game not found or already dropped' });

    const today = getEasternDate();
    const { error: updateErr } = await supabase
      .from('league_game')
      .update({ end_date: today })
      .eq('id', active.id);
    if (updateErr) return res.status(500).json({ error: updateErr.message });
    res.json({ success: true });
  });

  // League settings: name and competition length (type, reset period, dates).
  // Games that started with the league move with its start date.
  router.patch('/:id', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { id: leagueId } = req.params;
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name) return res.status(400).json({ error: 'League name is required' });

    const competition = buildCompetitionFields(req.body);
    if (competition.error) return res.status(400).json({ error: competition.error });

    try {
      const { data: league, error: leagueErr } = await supabase
        .from('league')
        .select('leagueid, start_date')
        .eq('leagueid', leagueId)
        .single();
      if (leagueErr || !league) return res.status(404).json({ error: 'League not found' });

      const { data: updated, error: updateErr } = await supabase
        .from('league')
        .update({ name, ...competition.fields })
        .eq('leagueid', leagueId)
        .select()
        .single();
      if (updateErr) return res.status(400).json({ error: updateErr.message });

      const oldStart = league.start_date;
      const newStart = competition.fields.start_date;
      if (oldStart && newStart && newStart !== oldStart) {
        const { error: shiftErr } = await supabase
          .from('league_game')
          .update({ start_date: newStart })
          .eq('leagueid', leagueId)
          .eq('start_date', oldStart)
          .or(`end_date.is.null,end_date.gte.${newStart}`);
        if (shiftErr) throw shiftErr;
      }

      res.json({ league: updated });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  });

  // Replace the league's current games with gameIds, in that display order.
  // Games left out are dropped as of today; new ones start today.
  router.put('/:id/games', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { id: leagueId } = req.params;
    const { gameIds } = req.body;
    if (!Array.isArray(gameIds) || gameIds.length === 0) {
      return res.status(400).json({ error: 'A league needs at least one game' });
    }
    if (new Set(gameIds).size !== gameIds.length) {
      return res.status(400).json({ error: 'Each game can appear only once' });
    }

    try {
      const today = getEasternDate();
      const { data: rows, error: rowsErr } = await supabase
        .from('league_game')
        .select('id, gameid, start_date, end_date')
        .eq('leagueid', leagueId)
        .or(`end_date.is.null,end_date.eq.${today}`);
      if (rowsErr) throw rowsErr;

      const active = new Map();
      const endedToday = new Map();
      for (const r of rows || []) (r.end_date == null ? active : endedToday).set(r.gameid, r);

      const wanted = new Set(gameIds);
      for (const [gameid, row] of active) {
        if (wanted.has(gameid)) continue;
        // Added today and removed today: it never really joined, so delete the row
        // instead of leaving it counting for today.
        const q = row.start_date >= today
          ? supabase.from('league_game').delete().eq('id', row.id)
          : supabase.from('league_game').update({ end_date: today }).eq('id', row.id);
        const { error } = await q;
        if (error) throw error;
      }

      for (const [i, gameid] of gameIds.entries()) {
        const existing = active.get(gameid);
        const reopened = !existing && endedToday.get(gameid);
        let q;
        if (existing) {
          q = supabase.from('league_game').update({ sort_order: i }).eq('id', existing.id);
        } else if (reopened) {
          // Dropped earlier today: reopen that row so the game isn't counted twice today
          q = supabase.from('league_game').update({ end_date: null, sort_order: i }).eq('id', reopened.id);
        } else {
          q = supabase.from('league_game').insert([{ leagueid: leagueId, gameid, start_date: today, sort_order: i }]);
        }
        const { error } = await q;
        if (error) throw error;
      }

      res.json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  });

  // Handicaps: per player and game, a score multiplier for each day of the week,
  // within a date range. day_multipliers keys are "0"-"6" (Sun-Sat); missing = 1.0.
  router.get('/:id/handicaps', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { data, error } = await supabase
      .from('league_handicap')
      .select('id, user_id, game_id, start_date, end_date, day_multipliers')
      .eq('league_id', req.params.id)
      .order('start_date', { ascending: true });
    if (error) return res.status(500).json({ error: error.message });
    res.json({ handicaps: data || [] });
  });

  // Replace the league's handicaps with the given list. Items with an id update
  // that row; items without one are created; rows left out are deleted.
  router.put('/:id/handicaps', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { id: leagueId } = req.params;
    const { handicaps } = req.body;
    if (!Array.isArray(handicaps)) return res.status(400).json({ error: 'Missing handicaps array' });

    try {
      const [existingRes, playersRes] = await Promise.all([
        supabase.from('league_handicap').select('id, user_id').eq('league_id', leagueId),
        supabase.from('league_player').select('userid').eq('leagueid', leagueId),
      ]);
      if (existingRes.error) throw existingRes.error;
      if (playersRes.error) throw playersRes.error;
      const existing = existingRes.data || [];
      const existingIds = new Set(existing.map((h) => h.id));
      // Players who have left keep any handicaps they already had
      const allowedUsers = new Set([
        ...(playersRes.data || []).map((p) => p.userid),
        ...existing.map((h) => h.user_id),
      ]);

      const rows = [];
      for (const h of handicaps) {
        if (h.id && !existingIds.has(h.id)) return res.status(400).json({ error: 'Unknown handicap' });
        if (!allowedUsers.has(h.userId)) return res.status(400).json({ error: 'Each handicap needs a player in this league' });
        if (!h.gameId) return res.status(400).json({ error: 'Each handicap needs a game' });
        if (!DATE_RE.test(h.startDate || '')) return res.status(400).json({ error: 'Each handicap needs a start date' });
        if (h.endDate && !DATE_RE.test(h.endDate)) return res.status(400).json({ error: 'Invalid handicap end date' });
        if (h.endDate && h.endDate < h.startDate) return res.status(400).json({ error: 'A handicap cannot end before it starts' });

        const dayMultipliers = {};
        for (const [day, value] of Object.entries(h.dayMultipliers || {})) {
          if (value === null || value === '') continue;
          const n = Number(value);
          if (!/^[0-6]$/.test(day) || !Number.isFinite(n) || n <= 0) {
            return res.status(400).json({ error: 'Multipliers must be numbers above 0' });
          }
          if (n !== 1) dayMultipliers[day] = n;
        }
        if (!Object.keys(dayMultipliers).length) {
          return res.status(400).json({ error: 'Each handicap needs a multiplier other than 1 on at least one day' });
        }

        rows.push({
          ...(h.id ? { id: h.id } : {}),
          league_id: leagueId,
          user_id: h.userId,
          game_id: h.gameId,
          start_date: h.startDate,
          end_date: h.endDate || null,
          day_multipliers: dayMultipliers,
        });
      }

      const keep = new Set(rows.filter((r) => r.id).map((r) => r.id));
      const toDelete = [...existingIds].filter((id) => !keep.has(id));
      if (toDelete.length) {
        const { error } = await supabase.from('league_handicap').delete().in('id', toDelete);
        if (error) throw error;
      }
      for (const row of rows) {
        const { id, ...fields } = row;
        const { error } = id
          ? await supabase.from('league_handicap').update(fields).eq('id', id).eq('league_id', leagueId)
          : await supabase.from('league_handicap').insert([fields]);
        if (error) throw error;
      }

      res.json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  });

  // Comments on a board cell: one player's score for one game on one day.
  // Any member can comment on any cell; only the author can delete a comment.
  router.post('/:id/comments', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { id: leagueId } = req.params;
    const { gameId, userId: subjectUserId } = req.body;
    const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
    if (!gameId || !subjectUserId) return res.status(400).json({ error: 'Missing game or player' });
    if (!body) return res.status(400).json({ error: 'Comment is empty' });
    if (body.length > 500) return res.status(400).json({ error: 'Comments are limited to 500 characters' });

    // The board day the comment is on: today unless given, never in the future
    const today = getEasternDate();
    const day = req.body.date ?? today;
    if (!DATE_RE.test(day) || day > today) return res.status(400).json({ error: 'Invalid date' });
    const [playerRes, gameRes] = await Promise.all([
      supabase.from('league_player').select('userid').eq('leagueid', leagueId).eq('userid', subjectUserId).limit(1),
      supabase
        .from('league_game')
        .select('id')
        .eq('leagueid', leagueId)
        .eq('gameid', gameId)
        .lte('start_date', day)
        .or(`end_date.is.null,end_date.gte.${day}`)
        .limit(1),
    ]);
    if (playerRes.error || gameRes.error) return res.status(500).json({ error: (playerRes.error || gameRes.error).message });
    if (!playerRes.data?.length) return res.status(400).json({ error: 'That player is not in this league' });
    if (!gameRes.data?.length) return res.status(400).json({ error: 'That game was not in this league that day' });

    const { data, error } = await supabase
      .from('score_comment')
      .insert([{ league_id: leagueId, game_id: gameId, subject_user_id: subjectUserId, date: day, author_id: req.userId, body }])
      .select(COMMENT_SELECT)
      .single();
    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ comment: formatComment(data) });
  });

  router.delete('/:id/comments/:commentId', requireLeagueMember(supabase, 'id'), async (req, res) => {
    const { data, error } = await supabase
      .from('score_comment')
      .delete()
      .eq('id', req.params.commentId)
      .eq('league_id', req.params.id)
      .eq('author_id', req.userId)
      .select('id');
    if (error) return res.status(500).json({ error: error.message });
    if (!data?.length) return res.status(404).json({ error: 'Comment not found' });
    res.json({ success: true });
  });

  router.post('/join', async (req, res) => {
    const userId = req.userId;
    const { inviteCode } = req.body;
    if (!inviteCode) {
      return res.status(400).json({ error: 'Missing inviteCode' });
    }

    const { data: league, error: leagueErr } = await supabase
      .from('league')
      .select('leagueid, name, start_date, end_date')
      .eq('invite_code', String(inviteCode).trim().toUpperCase())
      .single();
    if (leagueErr || !league) return res.status(404).json({ error: 'Invalid invite code' });

    const now = new Date();
    const end = league.end_date ? new Date(league.end_date) : null;
    if (end && end < now) {
      return res.status(400).json({ error: 'This league has ended' });
    }

    const { error: joinErr } = await supabase
      .from('league_player')
      .upsert([{ leagueid: league.leagueid, userid: userId }], {
        onConflict: ['leagueid', 'userid'],
      });
    if (joinErr) return res.status(400).json({ error: joinErr.message });

    res.status(200).json({ leagueId: league.leagueid, name: league.name });
  });

  // Get or generate today's starting Wordle word
  router.get('/starting-word/today', async (req, res) => {
    try {
      // Find the league that requires a starting word
      const { data: league, error: leagueErr } = await supabase
        .from('league')
        .select('leagueid, name')
        .eq('requires_starting_word', true)
        .single();

      if (leagueErr || !league) {
        return res.json({ word: null, leagueName: null });
      }

      const today = getEasternDate();

      // Check if we already have a word for today
      const { data: existingWord, error: wordErr } = await supabase
        .from('league_starting_words')
        .select('word')
        .eq('league_id', league.leagueid)
        .eq('date', today)
        .single();

      if (wordErr && wordErr.code !== 'PGRST116') { // PGRST116 is "not found"
        console.error('Error fetching starting word:', wordErr);
        return res.status(500).json({ error: 'Failed to fetch starting word' });
      }

      if (existingWord) {
        return res.json({ word: existingWord.word, leagueName: league.name });
      }

      // Generate a new word for today
      if (!wordleWords || wordleWords.length === 0) {
        return res.status(500).json({ error: 'Word list is empty. Please populate wordleWords.js' });
      }

      // Hash the date so every request on the same day picks the same word,
      // while consecutive days land far apart in the list
      const seed = crypto.createHash('sha256').update(today).digest().readUInt32BE(0);
      const selectedWord = wordleWords[seed % wordleWords.length].toLowerCase();

      // Save the word to the database
      const { error: insertErr } = await supabase
        .from('league_starting_words')
        .insert([{
          league_id: league.leagueid,
          date: today,
          word: selectedWord
        }]);

      // 23505: another request saved today's word first; it picked the same one
      if (insertErr && insertErr.code !== '23505') {
        console.error('Error saving starting word:', insertErr);
        return res.status(500).json({ error: 'Failed to save starting word' });
      }

      res.json({ word: selectedWord, leagueName: league.name });
    } catch (err) {
      console.error('Error in starting-word/today:', err);
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
