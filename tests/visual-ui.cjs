'use strict';
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function checkSwatches(page, touch) {
  await page.goto('http://127.0.0.1:8767/lastfm-collage.html');
  await page.evaluate(() => collagerI18n.ready);
  // Simulate a selection without opening the system colour dialog.
  await page.evaluate(() => {
    document.querySelectorAll('.type-option input[type=color]').forEach(input => {
      input.addEventListener('click', event => {
        event.preventDefault();
        input.value = '#123456';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
  });
  const active = page.locator('.type-btn.active');
  const original = await active.getAttribute('data-type');
  const buttons = page.locator('.type-btn');
  assert.equal(await buttons.count(), 8);
  for (const button of await buttons.all()) {
    const type = await button.getAttribute('data-type');
    const picker = page.locator('#color-' + type);
    await picker.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    const strip = await picker.boundingBox();
    assert(strip.width >= (touch ? 24 : 18) && strip.height >= box.height - 1, type);
    assert(Math.abs(strip.x - box.x - box.width) < 1, type);
    if (touch) await picker.tap();
    else await picker.click();
    assert.equal(await page.locator('#swatch-' + type).evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(18, 52, 86)');
    assert.equal(await active.getAttribute('data-type'), original);
  }
  await page.locator('#type-label-recent').click();
  assert.equal(await active.getAttribute('data-type'), 'recent');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'color-recent');
}

async function checkActivity(page) {
  await page.addInitScript(() => {
    const records = {
      'collager.fm.extension-language.v1': 'en-US',
      'collager.fm.extension-history.v2': ['manual', 'automatic'].map(mode => ({
        mode, timestamp: Date.now(), target: 'Track'.repeat(25), ok: mode === 'manual', title: 'Edit'
      })),
      'collager.fm.metadata-rules.v1': [{
        key: 'test', correctionConfigured: true, deletionConfigured: true,
        original: { artist: 'A', track: 'Original' }, edited: { artist: 'A', track: 'Edited' }
      }]
    };
    window.chrome ||= {};
    chrome.storage = { local: { get: (_, callback) => callback(records) }, onChanged: { addListener() {} } };
  });
  await page.goto('http://127.0.0.1:8767/extension/history.html');
  for (const mode of ['manual', 'automatic', 'all']) {
    await page.locator('[data-history-mode=' + mode + ']').click();
    const rows = page.locator('[data-list=history] .activity-row');
    assert.equal(await rows.count(), mode === 'all' ? 2 : 1);
    assert.equal(await rows.locator('.state.off').count(), mode === 'manual' ? 0 : 1);
  }
  for (const view of ['history', 'changed', 'deleted']) {
    const tab = page.locator('[data-view=' + view + ']');
    await tab.click();
    assert.equal(await tab.getAttribute('aria-pressed'), 'true');
    assert(await page.locator('[data-list=' + view + '] .activity-row').first().isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.locator('.clear-history').click();
  await page.keyboard.press('Escape');
  assert(await page.locator('#clear-options').isHidden());
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    for (const width of [1280, 320]) {
      const hasTouch = width === 320;
      const page = await browser.newPage({ viewport: { width, height: 820 }, hasTouch, isMobile: hasTouch });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false, connected: false } });
        return route.continue();
      });
      await checkSwatches(page, hasTouch);
      await checkActivity(page);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('Swatches and extension views passed at 1280px and 320px.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
