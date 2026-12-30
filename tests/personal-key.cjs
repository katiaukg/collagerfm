'use strict';
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = 'http://127.0.0.1:8767';
const key = 'test-personal-key';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const width of [1280, 390]) {
      const phone = width === 390;
      const page = await browser.newPage({ viewport: { width, height: 875 }, locale: 'pt-BR',
        isMobile: phone, hasTouch: phone });
      page.setDefaultTimeout(8000);
      const shared = [], direct = [], errors = [];
      let queued = true;
      const profile = { user: { name: 'test-user' } };
      const albums = { topalbums: { album: [{ artist: { name: 'Artist' }, name: 'Album', playcount: 8 }] } };
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === 'https://ws.audioscrobbler.com') {
          const method = url.searchParams.get('method').toLowerCase();
          const personal = url.searchParams.get('api_key') === key;
          direct.push({ method, personal });
          const json = !personal ? { error: 10, message: 'Invalid API key' }
            : method === 'user.gettopalbums' ? albums : profile;
          return route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } });
        }
        if (req.url().includes(key) || req.postData()?.includes(key)) errors.push('Key sent outside Last.fm');
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/api/lastfm') {
          const body = req.postDataJSON() || {};
          const method = body.params?.method?.toLowerCase();
          shared.push(method || body.action || 'queue-status');
          if (!method) return route.fulfill({ json: { state: 'queued', position: 2 } });
          if (queued) return route.fulfill({ status: 429, json: { retryable: true, position: 2, retryAfterMs: 4500 } });
          return route.fulfill({ json: method === 'user.gettopalbums' ? albums : profile });
        }
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
        return route.continue();
      });
      await page.goto(origin + '/lastfm-collage.html');
      await page.evaluate(() => {
        document.querySelector('#username').value = 'test-user';
        imageSources.albums = new Set();
        scheduleLastfmProfileLookup();
      });
      await page.waitForTimeout(1000);
      assert(shared.includes('user.getinfo'));
      assert(!await page.isVisible('#lastfm-queue-feedback'), 'background lookup must be silent');
      await page.click(phone ? '#mobile-generate-btn' : '#gen-btn');
      await page.waitForSelector('#lastfm-queue-status:visible');
      assert.match(await page.innerText('#lastfm-queue-status'), /2/);
      await page.click('#lastfm-own-key-action');
      await page.fill('#apikey', key);
      await page.waitForFunction(() => !generationQueryState && currentItems.length > 0, null, { timeout: 3500 });
      assert(!await page.isVisible('#lastfm-queue-feedback'));
      assert(direct.some(call => call.method === 'user.gettopalbums' && call.personal));
      assert(direct.some(call => call.method === 'user.getinfo' && call.personal));
      await page.waitForTimeout(250);
      const previous = shared.length;
      await page.evaluate(async () => {
        await apiFetch({ method: 'user.getRecentTracks', user: 'test-user', api_key: '' });
        document.querySelector('#local-session-enabled').click();
      });
      assert.equal(direct.at(-1).method, 'user.getrecenttracks');
      await page.waitForFunction(() => document.getElementById('local-workspace-status').dataset.message === 'Sessão salva neste navegador.');
      await page.reload();
      await page.waitForFunction(() => document.getElementById('local-workspace-status').dataset.message === 'Sessão restaurada e atualizada.');
      assert.equal(await page.inputValue('#apikey'), key);
      assert.equal(shared.length, previous, 'personal requests must not start shared jobs');
      await page.evaluate(() => window.openLastfmApiSettings());
      await page.fill('#apikey', 'invalid-test-key');
      assert.equal(await page.evaluate(() => generate()), false);
      await page.waitForSelector('#workspace-notice.visible');
      assert.match(await page.innerText('#workspace-notice'), /recusou|rejected/i);
      assert.equal(shared.length, previous);
      queued = false;
      await page.fill('#apikey', '');
      assert(await page.evaluate(() => generate()));
      assert(shared.slice(previous).includes('user.gettopalbums'));
      assert.deepEqual(errors, []);
      await page.close();
      console.log('Queue handoff, session reload, refusal and removal passed at', width);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
