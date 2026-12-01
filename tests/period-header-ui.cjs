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
    console.log('Passed: localized period headers and date format limited to editor types on desktop and mobile.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
