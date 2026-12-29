// The link is only a convenience, not authorization: shown when Ryo is signed in here and the owner-only
// Worker endpoint of the solver confirms that sign-in.
const link = document.getElementById('privateSolverLink');
if (link && typeof Identity !== 'undefined') {
  try {
    await Identity.ready;
    if (ownerHere()) {
      const config = await fetch('config.json', { cache: 'no-cache' }).then(r => {
        if (!r.ok) throw Error('Config unavailable');
        return r.json();
      });
      const api = new URL(String(config.previewVotesUrl || VOTES_URL));
      if (api.origin === VOTES_URL && api.pathname === '/') {
        const response = await fetch(api.origin + '/wordle-solver/access', {
          headers: headersAs(PLAN_OWNER),
          cache: 'no-store',
          signal: AbortSignal.timeout(10000)
        });
        if (response.ok) link.hidden = false;
      }
    }
  } catch {
    /* Keep hidden on any failure. */
  }
}
