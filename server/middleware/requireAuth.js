// Verifies the `Authorization: Bearer <access token>` header with Supabase and
// sets req.userId to the signed-in user's id. Routes must use req.userId as the
// caller's identity, never a user id sent by the client.
module.exports = function requireAuth(authClient) {
  return async function (req, res, next) {
    const match = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Not signed in' });
    }

    const { data, error } = await authClient.auth.getUser(match[1]);
    if (error || !data?.user) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.userId = data.user.id;
    next();
  };
};
