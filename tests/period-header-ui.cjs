'use strict';

const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ locale: 'pt-BR' });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1') return route.abort();
      if (url.pathname === '/api/lastfm' && route.request().method() === 'POST') {
        const { params } = route.request().postDataJSON();
        if (params?.method === 'user.gettopalbums') {
          return route.fulfill({ json: { topalbums: { album: [{ name: 'Test Album', artist: { name: 'Artist' }, playcount: 1 }] } } });
        }
        if (params?.method === 'user.getinfo') return route.fulfill({ json: { user: { name: 'test-user' } } });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false, connected: false } });
      return route.continue();
    });
    await page.goto('http://127.0.0.1:8767/lastfm-collage.html');
    await page.evaluate(() => collagerI18n.ready);

    const periods = ['7day', '1month', '3month', '6month', '12month', 'overall'];
    for (const [locale, expected, connector] of [
      ['pt-BR', ['Nessa semana', 'Nesse mês', 'Nesse trimestre', 'Neste semestre', 'Neste Ano', 'Todo o período'], 'até'],
      ['en-US', ['This week', 'This month', 'This quarter', 'This half-year', 'This year', 'All time'], 'to'],
    ]) {
      await page.evaluate(locale => collagerI18n.setLocale(locale), locale);
      const labels = await page.evaluate(periods => periods.map(period => getHeaderSubtitlePart(getHeaderLabel('albums', 'preset', period))), periods);
      assert.deepEqual(labels, expected);
      assert.match(await page.evaluate(() => getHeaderLabel('albums', 'custom', '', '2026-11-01', '2026-11-30')), new RegExp(` ${connector} `));
    }

    const dateOptions = page.locator('#editor-date-options');
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('[data-type="recent"].type-btn').evaluate(button => button.click());
      await page.locator('#editor-month-format [data-month="short"]').evaluate(button => button.click());
      for (const [type, visible] of [['albums', false], ['artists', false], ['tracks', false], ['new_artists', false],
        ['specific_artists', false], ['recent', true], ['loved', true], ['obsessions', true], ['albums', false]]) {
        await page.locator(`[data-type="${type}"].type-btn`).evaluate(button => button.click());
        assert.equal(await dateOptions.evaluate(element => getComputedStyle(element).display), visible ? 'flex' : 'none', `${type} at ${width}px`);
      }
      assert.equal(await page.locator('#editor-month-format button.active').getAttribute('data-month'), 'short');
    }
    await page.evaluate(() => {
      document.getElementById('username').value = 'test-user';
      imageSources.albums = new Set();
      applyJsState({ headerSubtitleOverride: 'Outubro' });
    });
    assert.equal(await page.evaluate(() => generate()), true);
    assert.match(await page.evaluate(() => headerLabelText), /This week$/);
    await page.evaluate(() => {
      headerSubtitleInput.value = 'Outubro';
      headerSubtitleInput.dispatchEvent(new Event('input'));
    });
    assert.match(await page.evaluate(() => headerLabelText), /Outubro$/);
    await page.locator('[data-period="3month"]').evaluate(button => button.click());
    assert.equal(await page.evaluate(() => generate()), true);
    assert.match(await page.evaluate(() => headerLabelText), /This quarter$/);
    assert.equal(await page.locator('#header-subtitle-input').inputValue(), '');
    await page.locator('.language-choice[data-locale="pt-BR"]').evaluate(button => button.click());
    await page.waitForFunction(() => headerLabelText.endsWith('Nesse trimestre'));
    const restored = await page.evaluate(async () => {
      const snapshot = captureTimelineSnapshot();
      snapshot.runtime.headerLabelText = 'Albums  \u00b7  Outubro';
      snapshot.settings.jsState.headerSubtitleOverride = 'Outubro';
      delete snapshot.settings.jsState.headerSubtitleOverrideScope;
      return restoreStatusHistoryEntry({ id: 123, snapshot });
    });
    assert.equal(restored, true);
    assert.match(await page.evaluate(() => headerLabelText), /Nesse trimestre$/);
    console.log('Passed: localized period headers, legacy subtitle recovery, period-scoped custom text and editor-only date controls.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
