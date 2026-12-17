// The link is only a convenience, not authorization. Do not expose it for
// arbitrary editor keys: ask the same owner-only Worker endpoint as the solver.
const link = document.getElementById('privateSolverLink');
const key = (() => {
  try {
    return localStorage.getItem('movesKey') || '';
  } catch {
    return '';
  }
})();
if (link && key) {
  try {
    const config = await fetch('config.json', { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw Error('Config unavailable');
      return r.json();
    });
    const api = new URL(
      String(config.previewVotesUrl || 'https://anime-season-preview-votes.shigeruhagano.workers.dev')
    );
    if (api.origin === 'https://anime-season-preview-votes.shigeruhagano.workers.dev' && api.pathname === '/') {
      const response = await fetch(api.origin + '/wordle-solver/access', {
        headers: { 'X-Owner-Key': key },
        cache: 'no-store',
        signal: AbortSignal.timeout(10000)
      });
      // Do not show any private link on network/auth failure or if the key
      // changed while the check was running.
      if (response.ok && localStorage.getItem('movesKey') === key) link.hidden = false;
    }
  } catch {
    /* Keep hidden on any failure. */
  }
}
