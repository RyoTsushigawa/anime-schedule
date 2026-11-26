// Links back (data-return: the Plan ↔ Hub, Museum and Season Club → Hub or Plan): when they lead to the page you
// just came from, the browser steps back instead of loading that page again, so it is there at once and as you left
// it (scroll position, view, open sections). Otherwise, or with a modifier key (new tab), the link works as usual.
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-return]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (link.hasAttribute('download') || (link.target && link.target.toLowerCase() !== '_self')) return;
  if (history.length < 2 || !document.referrer) return;
  try {
    const from = new URL(document.referrer), to = new URL(link.href, location.href);
    const page = url => url.pathname.replace(/index\.html$/, '');
    if (from.origin !== location.origin || to.origin !== location.origin || page(from) !== page(to)) return;
    if (to.hash && to.hash !== from.hash) return;
    event.preventDefault();
    history.back();
  } catch {}
});
