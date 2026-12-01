'use strict';
// Gastansicht: without the group code on this device, the community pages (Börse, Season Club, Awards, Troddl,
// Profile, Taler-Shop, Hub) can still be looked at. The votes helper answers their reads without the code;
// everything that writes (vote, trade, bet, post, review, buy, edit) still needs it. Here: <html class="is-guest">
// (style.css hides the action controls) and a short hint at the top of the page with a field for the code.
(() => {
  const read = () => { try { return sessionStorage.getItem('previewGroupCode') || localStorage.getItem('previewGroupCode') || ''; } catch { return ''; } };
  if (read()) return;
  document.documentElement.classList.add('is-guest');
  const show = () => {
    const main = document.querySelector('main');
    if (!main || document.querySelector('.guest-hint')) return;
    const box = document.createElement('div');
    box.className = 'guest-hint';
    box.setAttribute('role', 'note');
    const text = document.createElement('span');
    text.innerHTML = '<b>Gastansicht.</b> Du kannst dich umsehen; mitmachen geht nur mit dem Gruppencode.';
    const open = Object.assign(document.createElement('button'), { type: 'button', className: 'pill', textContent: 'Code eingeben' });
    open.addEventListener('click', () => {
      const input = Object.assign(document.createElement('input'), { type: 'password', className: 'pill', placeholder: 'Gruppencode', autocomplete: 'off' });
      input.setAttribute('aria-label', 'Gruppencode');
      const save = Object.assign(document.createElement('button'), { type: 'button', className: 'pill primary', textContent: 'Speichern' });
      const done = () => {
        const code = input.value.trim();
        if (code.length < 16) { text.textContent = 'Der Gruppencode ist mindestens 16 Zeichen lang.'; input.focus(); return; }
        try { sessionStorage.setItem('previewGroupCode', code); localStorage.setItem('previewGroupCode', code); } catch {}
        location.reload();
      };
      save.addEventListener('click', done);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') done(); });
      open.replaceWith(input, save);
      input.focus();
    });
    box.append(text, open);
    main.prepend(box);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
