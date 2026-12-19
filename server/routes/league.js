const express = require('express');
const { generateInviteCode } = require('../lib/inviteCode');
const wordleWords = require('../lib/wordleWords');
const { getEasternDate } = require('../lib/dateUtils');
const { requireLeagueMember } = require('../lib/access');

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

      // Use date as seed for consistent word selection per day
      // Simple hash function to convert date string to a number
      const dateHash = today.split('').reduce((acc, char) => {
        return ((acc << 5) - acc) + char.charCodeAt(0);
      }, 0);
      const seed = Math.abs(dateHash);
      const wordIndex = seed % wordleWords.length;
      const selectedWord = wordleWords[wordIndex].toUpperCase();

      // Save the word to the database
      const { error: insertErr } = await supabase
        .from('league_starting_words')
        .insert([{
          league_id: league.leagueid,
          date: today,
          word: selectedWord
        }]);

      if (insertErr) {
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
