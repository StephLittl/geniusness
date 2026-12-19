const express = require('express');
const requireAuth = require('../middleware/requireAuth');

function sessionPayload(session) {
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
  };
}

// Password rule (keep in sync with client/src/views/Signup.vue):
// at least 8 characters, with at least one letter and one number.
function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number';
  }
  return null;
}

// supabase: service-role client for database/admin calls (never signed in).
// newAuthClient: returns a fresh client for calls that create a user session.
module.exports = function (supabase, newAuthClient) {
  const router = express.Router();

  router.post('/signup', async (req, res) => {
    const { firstName, lastName, email, password } = req.body;
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    console.log('📩 Signup request for:', email);

    if (!email || !username) {
      return res.status(400).json({ error: 'Email and username are required' });
    }
    const passwordProblem = checkPassword(password);
    if (passwordProblem) {
      return res.status(400).json({ error: passwordProblem });
    }

    // Step 1: Create a Supabase Auth user
    const { data: authUser, error: signupError } =
      await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });

    if (signupError) {
      console.error('❌ Auth signup error:', signupError.message);
      return res.status(400).json({ error: signupError.message });
    }

    // Step 2: Insert into `users` table
    const { data: userInsert, error: insertError } = await supabase
      .from('users')
      .insert([{
        user_id: authUser.user.id,
        first_name: firstName,
        last_name: lastName,
        username,
        email,
      }]);

    if (insertError) {
      console.error('❌ DB insert error:', insertError.message);
      // Remove the auth user so the same email can sign up again after fixing the problem
      const { error: cleanupError } = await supabase.auth.admin.deleteUser(authUser.user.id);
      if (cleanupError) console.error('❌ Cleanup of auth user failed:', cleanupError.message);
      const message = insertError.code === '23505'
        ? 'That username is already taken'
        : insertError.message;
      return res.status(400).json({ error: message });
    }

    // Step 3: Sign the new user in so the app gets a session right away
    const { data: signIn, error: signInError } =
      await newAuthClient().auth.signInWithPassword({ email, password });
    if (signInError) {
      console.error('❌ Post-signup sign-in error:', signInError.message);
    }

    console.log('✅ User created:', authUser.user.id);
    res.status(201).json({
      user: authUser.user,
      profile: userInsert,
      ...(signIn?.session ? sessionPayload(signIn.session) : {}),
    });
  });

  router.post('/login', async (req, res) => {
    const { email, password } = req.body;
    console.log('📩 Login request for:', email);

    const { data, error } = await newAuthClient().auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      console.error('❌ Login error:', error.message);
      return res.status(401).json({ error: error.message });
    }

    const { session, user } = data;

    const { data: profile } = await supabase
      .from('users')
      .select('user_id, first_name, last_name, username, email')
      .eq('user_id', user.id)
      .single();

    res.status(200).json({
      ...sessionPayload(session),
      user: {
        id: user.id,
        email: user.email,
        username: profile?.username ?? user.email?.split('@')[0],
        first_name: profile?.first_name,
        last_name: profile?.last_name,
      },
    });
  });

  // Exchange a refresh token for a new access token (access tokens expire after ~1 hour)
  router.post('/refresh', async (req, res) => {
    const { refresh_token } = req.body;
    if (!refresh_token) return res.status(400).json({ error: 'Missing refresh_token' });

    const { data, error } = await newAuthClient().auth.refreshSession({ refresh_token });
    if (error || !data?.session) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    res.json(sessionPayload(data.session));
  });

  // Create a separate session for the browser extension. Sharing the web app's
  // session would break: Supabase rotates refresh tokens, and reusing an
  // already-rotated one revokes the whole session (logging out both).
  router.post('/extension-session', requireAuth(newAuthClient()), async (req, res) => {
    const { data: userData, error: userErr } = await supabase.auth.admin.getUserById(req.userId);
    if (userErr || !userData?.user?.email) {
      return res.status(400).json({ error: 'Could not look up user' });
    }

    // generateLink does not send an email; it returns a one-time token we redeem here.
    const { data: link, error: linkErr } = await supabase.auth.admin.generateLink({
      type: 'magiclink',
      email: userData.user.email,
    });
    if (linkErr) {
      console.error('❌ Extension session link error:', linkErr.message);
      return res.status(500).json({ error: 'Could not create extension session' });
    }

    const { data: verified, error: verifyErr } = await newAuthClient().auth.verifyOtp({
      type: 'magiclink',
      token_hash: link.properties.hashed_token,
    });
    if (verifyErr || !verified?.session) {
      console.error('❌ Extension session verify error:', verifyErr?.message);
      return res.status(500).json({ error: 'Could not create extension session' });
    }

    res.json(sessionPayload(verified.session));
  });

  return router;
};
