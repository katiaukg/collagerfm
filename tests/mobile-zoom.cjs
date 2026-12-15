'use strict';

const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ locale: 'pt-BR', hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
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
    await page.evaluate(() => {
      document.getElementById('username').value = 'test-user';
      imageSources.albums = new Set();
    });
    assert(await page.evaluate(() => generate()));
    const client = await page.context().newCDPSession(page);
    const touch = (type, ...points) => client.send('Input.dispatchTouchEvent', {
      type, touchPoints: points.map(([x,y],id) => ({ x, y, id }))
    });
    const measure = () => page.evaluate(() => {
      const canvas = document.querySelector('#collage-canvas');
      const rect = canvas.getBoundingClientRect();
      return { width: rect.width, height: rect.height, x: rect.x, y: rect.y,
        pageScale: visualViewport.scale, pageWidth: document.documentElement.scrollWidth,
        menu: document.getElementById('mobile-header-language-btn').getBoundingClientRect().height,
        overlay: document.querySelector('#collage-overlay-canvas').getBoundingClientRect().width };
    });
    for (const view of ['edit', 'preview']) {
      if (await page.evaluate(() => document.body.dataset.mobileView) !== view) {
        await page.locator('#mobile-view-toggle').click();
      }
      assert.equal(await page.evaluate(() => document.body.dataset.mobileView), view);
      await page.waitForTimeout(400);
      const initial = await measure();
      const y = Math.round(initial.y + 105);
      const pinch = async (from, to) => {
        await touch('touchStart', [195-from,y], [195+from,y]);
        for (let i=1; i<=8; i++) {
          const d = from + (to-from)*i/8;
          await touch('touchMove', [195-d,y], [195+d,y]);
        }
        await touch('touchEnd');
        await page.waitForTimeout(180);
      };
      await pinch(50,100);
      const enlarged = await measure();
      console.log(view, initial.width, enlarged.width, enlarged.menu);
      assert(Math.abs(enlarged.width / initial.width - 2) < .02);
      assert.equal(enlarged.pageScale, 1);
      assert.equal(enlarged.pageWidth, initial.pageWidth);
      assert(initial.menu > 0);
      assert.equal(enlarged.menu, initial.menu);
      assert(Math.abs((y-initial.y)*2 - (y-enlarged.y)) < 2);
      assert(Math.abs(enlarged.overlay - enlarged.width) < 1);
      assert(Math.abs((195-initial.x)*2 - (195-enlarged.x)) < 2);
      await touch('touchStart', [250,y]);
      for (let x=240; x>=170; x-=10) await touch('touchMove', [x,y]);
      await touch('touchEnd');
      await page.waitForTimeout(300);
      assert((await measure()).x < enlarged.x - 10);
      await pinch(110,45);
      assert(Math.abs((await measure()).width - initial.width) < 1);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
