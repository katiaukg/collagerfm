'use strict';
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = 'http://127.0.0.1:8767';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'pt-BR' });
    let failure;
    let personalKeyResponse;
    const personalKeyVisits = [];
    let personalAlbumRequests = 0;
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.href.includes('test-personal-key')) {
        personalKeyVisits.push(url.origin);
        if (url.origin !== 'https://ws.audioscrobbler.com') return route.abort();
        if (url.searchParams.get('method') === 'user.gettopalbums') personalAlbumRequests++;
        const response = typeof personalKeyResponse === 'function' ? personalKeyResponse() : personalKeyResponse;
        return route.fulfill({ ...response, headers: { 'Access-Control-Allow-Origin': '*' } });
      }
      if (url.hostname !== '127.0.0.1') return route.abort();
      if (url.pathname === '/fixture.png') return route.fulfill({ contentType: 'image/png', body: png });
      if (url.pathname === '/api/lastfm' && route.request().method() === 'POST') {
        const { params } = route.request().postDataJSON();
        if (params?.method?.toLowerCase() === 'user.gettopalbums') {
          return failure ? route.fulfill(failure) : route.abort();
        }
        return route.fulfill({ json: { user: { name: 'test-user' } } });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { configured: false } });
      return route.continue();
    });
    await page.goto(`${origin}/lastfm-collage.html`);
    await page.waitForFunction(() => typeof window.openLastfmApiSettings === 'function');
    await page.evaluate(() => {
      document.getElementById('username').value = 'test-user';
      window.openKeySettingsCount = 0;
      window.openLastfmApiSettings = () => { window.openKeySettingsCount++; };
    });
    for (const [response, expectedText, expectedOpens] of [
      [{ status: 502, json: { code: 8, fallbackRequired: false, error: 'Operation failed' } }, /não conseguiu processar/i, 0],
      [{ status: 503, json: { error: 'Service unavailable' } }, /Service unavailable/i, 0],
      [null, /Erro:/i, 0],
      [{ status: 502, json: { code: 10, fallbackRequired: true, error: 'Invalid API key' } }, /chave padrão/i, 1],
    ]) {
      failure = response;
      assert.equal(await page.evaluate(() => generate()), false);
      assert.match(await page.locator('#status').innerText(), expectedText);
      assert.equal(await page.evaluate(() => window.openKeySettingsCount), expectedOpens);
    }
    personalKeyResponse = { json: { user: { name: 'test-user' } } };
    assert.equal(await page.evaluate(async () => (await apiFetch({ method: 'user.getinfo', user: 'test-user', api_key: 'test-personal-key' })).user.name), 'test-user');
    await page.evaluate(() => { document.getElementById('apikey').value = 'test-personal-key'; });
    const operationFailed = { status: 500, json: { error: 8, message: 'Operation failed' } };
    personalKeyResponse = operationFailed;
    assert.equal(await page.evaluate(() => generate()), false);
    assert.match(await page.locator('#status').innerText(), /não conseguiu processar/i);
    assert.equal(await page.evaluate(() => window.openKeySettingsCount), 1);
    assert.equal(personalAlbumRequests, 2);
    const albums = { json: { topalbums: { album: [{ name: 'Test Album', artist: { name: 'Test Artist' },
      playcount: 4, image: [{ size: 'extralarge', '#text': `${origin}/fixture.png` }],
    }] } } };
    personalKeyResponse = () => personalAlbumRequests === 3 ? operationFailed : albums;
    await page.evaluate(() => { imageSources.albums = new Set(['lastfm']); });
    assert.equal(await page.evaluate(() => generate()), true);
    assert.equal(personalAlbumRequests, 4);
    assert.equal(await page.evaluate(() => currentItems[0]?.name), 'Test Album');
    assert.equal(await page.locator('#collage-wrap').evaluate(element => element.classList.contains('visible')), true);
    await page.evaluate(() => { customTexts[0] = { main: 'Keep my edit' }; });
    personalKeyResponse = operationFailed;
    assert.equal(await page.evaluate(() => generate()), false);
    assert.equal(personalAlbumRequests, 6);
    assert.match(await page.locator('#status').innerText(), /anterior continua visível/i);
    assert.equal(await page.locator('#collage-wrap').evaluate(element => element.classList.contains('visible')), true);
    assert.equal(await page.locator('#dl-btn').evaluate(element => element.classList.contains('visible')), true);
    assert.equal(await page.evaluate(() => customTexts[0]?.main), 'Keep my edit');
    assert(personalKeyVisits.length >= 2);
    assert(personalKeyVisits.every(origin => origin === 'https://ws.audioscrobbler.com'));
    console.log('Passed: local collage generation, Last.fm error messages and direct-only personal key requests.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
