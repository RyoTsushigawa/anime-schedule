// Links back (data-return: Museum, Season Club and the other pages → the Plan): when they lead to the page you
// just came from, the browser steps back instead of loading that page again, so it is there at once and as you left
// it (scroll position, view, open sections). Otherwise, or with a modifier key (new tab), the link works as usual.
// Only when the entry just before this one is that page: a jump inside the page (Troddl's #m=… after publishing a
// review) adds an entry of its own, and stepping back would then only undo the jump.
const startLength = history.length;
const previousUrl = () => {
  const nav = globalThis.navigation,
    at = nav?.currentEntry?.index;
  return nav?.entries && at > 0 ? nav.entries()[at - 1]?.url || '' : null;
};
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-return]');
  if (
    !link ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  if (link.hasAttribute('download') || (link.target && link.target.toLowerCase() !== '_self')) return;
  if (history.length < 2 || !document.referrer) return;
  try {
    const from = new URL(document.referrer),
      to = new URL(link.href, location.href);
    const page = url => url.pathname.replace(/index\.html$/, '');
    if (from.origin !== location.origin || to.origin !== location.origin || page(from) !== page(to)) return;
    if (to.hash && to.hash !== from.hash) return;
    const before = previousUrl();
    if (
      before === null
        ? history.length !== startLength
        : page(new URL(before)) !== page(to) || new URL(before).origin !== to.origin
    )
      return;
    event.preventDefault();
    history.back();
  } catch {}
});
