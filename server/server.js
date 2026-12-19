const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

dotenv.config({ path: __dirname + '/.env' });

const scoreRoutes = require('./routes/scores');
const authRoutes = require('./routes/auth');
const leagueRoutes = require('./routes/league');
const userGamesRoutes = require('./routes/userGames');
const standingsRoutes = require('./routes/standings');
const shareParserRoutes = require('./routes/shareParser');
const requireAuth = require('./middleware/requireAuth');

const app = express();
const port = process.env.PORT || 3000;

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };

// Service-role client used for all database access. It must never hold a user
// session (no signIn calls on it), or its queries would run as that user.
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  clientOptions
);

// Separate clients for sign-in / token work, so user sessions never leak into
// the database client above. A fresh one per call keeps requests independent.
const newAuthClient = () =>
  createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, clientOptions);

// Middleware
app.use(cors());
app.use(express.json());

// Public routes: sign up, log in, refresh a session
app.use('/api/auth', authRoutes(supabase, newAuthClient));

// Everything else under /api requires a valid Supabase access token
app.use('/api', requireAuth(newAuthClient()));

app.use('/api/scores', scoreRoutes(supabase));
app.use('/api/league', leagueRoutes(supabase));
app.use('/api/user-games', userGamesRoutes(supabase));
app.use('/api/standings', standingsRoutes(supabase));
app.use('/api/share-parser', shareParserRoutes(supabase));

// In production the built Vue app (client/dist) is served from this same
// server, so the site and the API share one domain. Unknown /api paths get a
// 404; any other path gets index.html so Vue Router can handle it.
const path = require('path');
const fs = require('fs');
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
