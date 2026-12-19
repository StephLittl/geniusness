// Board cell comments (score_comment table)

// Columns to select, including the author's username
const COMMENT_SELECT =
  'id, game_id, subject_user_id, author_id, body, created_at, users!score_comment_author_id_fkey(username)';

// A score_comment row as the client sees it
function formatComment(row) {
  return {
    id: row.id,
    gameId: row.game_id,
    userId: row.subject_user_id,
    authorId: row.author_id,
    authorName: row.users?.username || '—',
    body: row.body,
    createdAt: row.created_at,
  };
}

// A league's comments for one date, oldest first
async function loadComments(supabase, leagueId, date) {
  const { data, error } = await supabase
    .from('score_comment')
    .select(COMMENT_SELECT)
    .eq('league_id', leagueId)
    .eq('date', date)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).map(formatComment);
}

module.exports = { COMMENT_SELECT, formatComment, loadComments };
