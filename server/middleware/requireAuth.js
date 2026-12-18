// Verifies the `Authorization: Bearer <access token>` header with Supabase and
// sets req.userId to the signed-in user's id. Routes must use req.userId as the
// caller's identity, never a user id sent by the client.
//
// Checking a token with Supabase is a network round trip, and a page load sends
// several requests with the same token, so a verified token is remembered for a
// short while (never past its own expiry).
const CACHE_MS = 2 * 60 * 1000;
const MAX_ENTRIES = 1000;

function tokenExpiryMs(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    return typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

module.exports = function requireAuth(authClient) {
  const verified = new Map(); // token → { userId, until }

  return async function (req, res, next) {
    const match = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Not signed in' });
    }
    const token = match[1];
    const now = Date.now();

    const hit = verified.get(token);
    if (hit && hit.until > now) {
      req.userId = hit.userId;
      return next();
    }
    verified.delete(token);

    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    if (verified.size >= MAX_ENTRIES) {
      for (const [t, v] of verified) if (v.until <= now) verified.delete(t);
      if (verified.size >= MAX_ENTRIES) verified.clear();
    }
    verified.set(token, { userId: data.user.id, until: Math.min(now + CACHE_MS, tokenExpiryMs(token)) });

    req.userId = data.user.id;
    next();
  };
};
