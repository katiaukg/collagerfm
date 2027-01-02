'use strict';

const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const context = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1') return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false, connected: false } });
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:8767/lastfm-collage.html');
    await page.evaluate(() => collagerLocalWorkspace.ready);
    await page.evaluate(async () => {
      currentType = 'albums';
      document.getElementById('username').value = 'fixture';
      generatedQueryState = { ...capturePendingQueryState(), mode: 'albums', effectiveType: 'albums', cols: 3, rows: 3 };
      activeCollageMemoryContext = getCollageMemoryContext();
      allFetchedItems = Array.from({ length: 90 }, (_, i) => ({
        name: 'Album ' + i, artist: { name: 'Artist ' + i }, playcount: i + 1, image: [],
      }));
      for (let i = 0; i < 80; i++) {
        deletedPoolIndices.add(i);
        if (i < 40) mergeRecords[i] = { targetPoolIdx: 80, amount: i + 1 };
      }
      customPlays[80] = 901;
      rememberGlobalMerge(allFetchedItems[0], allFetchedItems[80], activeCollageMemoryContext);
      captureCurrentCollageMemory();
      currentItems = computeVisibleItems(9);
      await drawCollage(currentItems, 'albums', 3, 3, 'Fixture', '', undefined, { cacheOnlyImages: true });
      document.getElementById('collage-wrap').classList.add('visible');
      renderDeletedPanel();
      document.getElementById('dl-btn').classList.add('visible');
      document.dispatchEvent(new Event('collager:session-preview'));
    });
    const cdp = await context.newCDPSession(page);
    async function swipe(selector, fraction, dy, expected) {
      const box = await page.locator(selector).boundingBox();
      const x = box.x + box.width * fraction;
      const y = box.y + box.height / 2;
      for (let i = 0; i <= 4; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x, y: y + dy * i / 4 }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForSelector('body[data-mobile-view="' + expected + '"]');
    }
    await page.evaluate(() => {
      window.saveClicks = 0;
      document.getElementById('mobile-save-btn').addEventListener('click', () => window.saveClicks++);
    });
    await swipe('#mobile-bottom-bar', .25, -95, 'edit');
    await swipe('#mobile-edit-tabs', .4, 95, 'preview');
    await swipe('#mobile-save-btn', .75, -95, 'history');
    await swipe('.history-tools', .5, 95, 'preview');
    assert.equal(await page.evaluate(() => window.saveClicks), 0);
    const animation = selector => page.locator(selector).evaluate(el => getComputedStyle(el).animationName);
    await page.tap('#mobile-view-toggle');
    assert.equal(await animation('.sidebar'), 'mobile-panel-enter');
    await page.tap('#mobile-history-toggle');
    assert.equal(await animation('#mobile-history-sheet'), 'mobile-panel-enter');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await animation('#mobile-history-sheet'), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const columns = () => page.locator('#deleted-tiles-grid').evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    assert.equal(await columns(), 3);
    for (const n of [4, 5, 4, 3, 2]) {
      await page.tap(n > await columns() ? '#history-zoom-out' : '#history-zoom-in');
      assert.equal(await columns(), n);
    }
    const box = await page.locator('#deleted-tiles-grid').boundingBox();
    const touch = (type, span) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: span ? [195 - span, 195 + span].map((x, id) => ({ x, y: box.y + 42, id })) : [],
    });
    await touch('touchStart', 90);
    await touch('touchMove', 62);
    await touch('touchEnd');
    assert.equal(await columns(), 3);
    assert.equal(await page.evaluate(() => deletedPoolIndices.size), 80);
    const state = () => page.evaluate(() => JSON.stringify([allFetchedItems.map(i => i.name), [...deletedPoolIndices],
      mergeRecords, customPlays, collageBehaviorRules, collageMemories]));
    for (const kind of ['merged', 'deleted']) {
      await page.evaluate(kind => openHistoryModal(kind), kind);
      const before = await state();
      await page.setViewportSize({ width: 360, height: 430 });
      const field = page.locator(kind === 'merged' ? '#history-rule-target-input' : '#history-rule-source-input');
      await field.tap();
      assert.ok(await field.evaluate(input => document.activeElement === input));
      assert.equal(await state(), before);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('#history-list-grid > div').first().tap();
      const after = await state();
      assert.notEqual(after, before);
      await page.tap('#history-list-modal [data-restore=undo]');
      assert.equal(await state(), before);
      await page.tap('#history-list-close');
      await page.tap('#mobile-history-sheet [data-restore=redo]');
      assert.equal(await state(), after);
      await page.tap('#mobile-history-sheet [data-restore=undo]');
      assert.equal(await state(), before);
    }
    await page.evaluate(() => {
      rememberGlobalDeletion({ name: 'Other period', artist: { name: 'Artist' }, image: [] });
      generatedQueryState = { ...generatedQueryState, mode: 'recent', effectiveType: 'tracks' };
      openHistoryModal('deleted', { source: 'menu', allowGlobalHistory: true });
    });
    const globalState = await state();
    await page.tap('#history-list-grid .deleted-tile');
    assert.notEqual(await state(), globalState);
    await page.tap('#history-list-modal [data-restore=undo]');
    assert.equal(await state(), globalState);
    await page.tap('#history-list-modal [data-restore=redo]');
    assert.notEqual(await state(), globalState);
    assert.deepEqual(errors, []);
    console.log('Mobile history: fields, pinch, 2-5 columns and restore round trips passed.');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
