// Access checks for authenticated routes. Both rely on req.userId from requireAuth.

async function isLeagueMember(supabase, leagueId, userId) {
  const { data, error } = await supabase
    .from('league_player')
    .select('leagueid')
    .eq('leagueid', leagueId)
    .eq('userid', userId)
    .limit(1);
  if (error) throw error;
  return (data || []).length > 0;
}

// Only members of the league in req.params[param] may continue.
function requireLeagueMember(supabase, param) {
  return async function (req, res, next) {
    if (!(await isLeagueMember(supabase, req.params[param], req.userId))) {
      return res.status(403).json({ error: 'You are not a member of this league' });
    }
    next();
  };
}

// Only the user named in req.params.userId may continue.
function requireSelf(req, res, next) {
  if (req.params.userId !== req.userId) {
    return res.status(403).json({ error: 'Not allowed' });
  }
  next();
}

module.exports = { isLeagueMember, requireLeagueMember, requireSelf };
