<template>
  <div class="privacy-page">
    <h1 class="page-title">Privacy policy</h1>
    <p class="updated">Last updated December 28, 2026</p>

    <p>
      This policy covers Geniusness (geniusness.onrender.com) and the Geniusness Score Capture
      browser extension.
    </p>

    <h2>What we collect</h2>
    <ul>
      <li><strong>Your account:</strong> the email address, username and name you sign up with.</li>
      <li>
        <strong>Your puzzle results:</strong> when you click “Send to Geniusness” on a supported
        puzzle site, the extension reads that puzzle's result (the share text, like
        “Wordle 1,234 3/6”) and sends it to Geniusness. We turn it into your score for that day.
      </li>
      <li>
        <strong>Sign-in details for the extension:</strong> when you connect the extension, it
        stores your Geniusness user ID and a login session in your browser's extension storage,
        so it can submit scores for you.
      </li>
    </ul>

    <h2>What the extension does not do</h2>
    <ul>
      <li>It does not track your browsing or record the pages you visit.</li>
      <li>
        It only runs on the supported puzzle pages and on Geniusness itself, and only sends data
        to Geniusness, and only when you click “Send to Geniusness”.
      </li>
      <li>It does not read your puzzle accounts, passwords or anything else on those sites.</li>
    </ul>

    <h2>How it's used and shared</h2>
    <p>
      Your scores are shown to you and to the members of the leagues you join. We don't sell
      your data, show ads, or share it with anyone else. It's stored with the services that run
      Geniusness (Render for hosting, Supabase for the database and sign-in).
    </p>

    <h2>Removing your data</h2>
    <p>
      Removing the extension deletes everything it stored in your browser. To have your
      Geniusness account and scores deleted, ask the league organizer who invited you, and it
      will be removed.
    </p>
  </div>
</template>

<script>
export default {}
</script>

<style scoped>
.privacy-page {
  max-width: 640px;
  line-height: 1.6;
}

.page-title {
  margin: 0 0 0.25rem 0;
  font-size: 1.5rem;
  color: var(--primary-green, #2d5a3d);
}

.updated {
  margin: 0 0 1.5rem 0;
  color: #666;
  font-size: 0.85rem;
}

h2 {
  margin: 1.5rem 0 0.5rem 0;
  font-size: 1.1rem;
  color: var(--primary-green, #2d5a3d);
}
</style>
