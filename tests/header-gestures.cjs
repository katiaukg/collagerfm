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
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.evaluate(() => {
      document.getElementById('username').value = 'test-user';
      imageSources.albums = new Set();
    });
    assert(await page.evaluate(() => generate()));
    await page.locator('#interactive-header-grid-toggle').click();
    const item = page.locator('.interactive-header-item[data-key=standard-header]');
    const state = () => page.evaluate(() => headerInteractiveLayout['standard-header']);
    const settle = async () => {
      await page.waitForFunction(() => !_isDrawing && !_redrawFrame && !interactiveHeaderRedrawFrame);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    const key = async k => { await page.keyboard.press(k); await settle(); };
    await page.waitForFunction(() => document.querySelector('.interactive-header-item')?.getBoundingClientRect().top > 0);
    await settle();
    const original = await state();
    for (const action of ['out','fit','in']) {
      await page.locator('#desktop-preview-zoom-' + action).click();
      await settle();
      const box = await item.boundingBox();
      const x = box.x + box.width/2, y = box.y + box.height/2;
      const handle = await item.locator('[data-header-action=resize]').boundingBox();
      const gx = handle.x + handle.width/2, gy = handle.y + handle.height/2;
      await page.mouse.move(gx, gy);
      await page.mouse.down();
      await page.mouse.move(x+(gx-x)*.7, y+(gy-y)*.7, { steps: 4 });
      await page.mouse.up();
      await settle();
      assert(Math.abs((await state()).size - .7*original.size) <= 2, action);
      await key('Control+z');
      assert.equal((await state()).size, original.size);
    }
    await item.click();
    const width = await page.evaluate(() => mainCanvas.width);
    await key('ArrowLeft');
    assert(Math.abs((original.x - (await state()).x)*width - 1) < .01);
    await key('Control+z');
    assert.equal((await state()).x, original.x);
    await key('Control+Shift+z');
    assert.notEqual((await state()).x, original.x);
    const r = await item.boundingBox();
    const canvas = await page.locator('#collage-canvas').boundingBox();
    await page.mouse.move(r.x+r.width/2, r.y+r.height/2);
    await page.mouse.down();
    await page.mouse.move(canvas.x+canvas.width/2+2, r.y+r.height/2);
    assert(await page.locator('.interactive-header-guide-x.snapped').count());
    await page.mouse.up();
    await settle();
    assert.equal((await state()).x, .5);
    const edge = await page.locator('#header-height-edge').boundingBox();
    const height = page.locator('#header-height');
    const initial = await height.inputValue();
    await page.mouse.move(edge.x+edge.width/2,edge.y+edge.height/2);
    await page.mouse.down();
    await page.mouse.move(edge.x+edge.width/2,edge.y+edge.height/2+12);
    await page.mouse.up();
    await settle();
    assert(+await height.inputValue() > +initial);
    await key('Control+z');
    assert.equal(await height.inputValue(), initial);
    const png = await page.evaluate(() => mainCanvas.toDataURL());
    await page.locator('#interactive-header-grid-toggle').click();
    await page.evaluate(() => runDraw());
    assert(await page.evaluate(() => mainCanvas.toDataURL()) === png);
    assert.deepEqual(errors, []);
    console.log('Resize, snap, keyboard, history, height and preview passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
