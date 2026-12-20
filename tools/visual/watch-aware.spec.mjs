import { test, expect } from '@playwright/test';

test('watch-aware dimming preserves open, queued and upcoming cards', async ({ page }) => {
  await page.route('**/*', route =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()
  );
  await page.goto('/week.html');
  await page.evaluate(() => {
    const day = document.createElement('section');
    day.className = 'day';
    day.id = 'watch-aware-fixture';
    for (const [id, aired, state] of [
      ['open', true, ''], ['done', true, 'done'],
      ['upcoming', false, ''], ['queued', true, 'queued'],
      ['failed', true, 'save-failed'], ['guest', true, 'ghost']
    ]) {
      const row = document.createElement('div');
      row.className = 'row' + (aired ? ' aired' : '');
      row.dataset.fadeAt = '0';
      row.dataset.kind = id;
      row.innerHTML = '<img alt=""><div class="info"><div class="title">Episode ' + id +
        '</div><div class="ep">Folge 1 <span class="overdue-watch-status">· Noch offen</span></div></div>' +
        '<button class="watch ' + state + '">✓</button>';
      day.append(row);
    }
    document.getElementById('list').append(day);
  });
  const image = name => page.locator('#watch-aware-fixture [data-kind="' + name + '"] img');
  const status = name => page.locator('#watch-aware-fixture [data-kind="' + name + '"] .overdue-watch-status');
  await expect(image('open')).toHaveCSS('opacity', '0.7');
  await expect(status('open')).toBeHidden();
  await page.evaluate(() => document.body.classList.add('watch-aware-dimming'));
  await expect(image('done')).toHaveCSS('opacity', '0.7');
  for (const name of ['open', 'upcoming', 'queued', 'failed', 'guest']) {
    await expect(image(name)).toHaveCSS('opacity', '1');
  }
  await expect(status('open')).toBeVisible();
  for (const name of ['done', 'upcoming', 'queued', 'failed', 'guest']) {
    await expect(status(name)).toBeHidden();
  }
  await page.locator('#watch-aware-fixture [data-kind="open"] .watch').evaluate(button => button.classList.add('done'));
  await expect(image('open')).toHaveCSS('opacity', '0.7');
  await expect(status('open')).toBeHidden();
  await page.evaluate(() => document.body.classList.remove('watch-aware-dimming'));
  await expect(image('queued')).toHaveCSS('opacity', '0.7');
});
