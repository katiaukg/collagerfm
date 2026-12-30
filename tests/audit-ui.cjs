'use strict';
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = 'http://127.0.0.1:8767';
const fixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const mobile of [false, true]) {
      const page = await browser.newPage({ locale: 'pt-BR', isMobile: mobile, hasTouch: mobile,
        timezoneId: mobile ? 'America/Sao_Paulo' : 'Europe/Lisbon',
        viewport: { width: mobile ? 390 : 1366, height: 844 } });
      page.setDefaultTimeout(6000);
      await page.clock.setFixedTime(new Date('2026-07-09T01:15:00Z'));
      const errors = [];
      page.on('pageerror', err => errors.push(err.stack));
      let generation = 0;
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.endsWith('.png')) return route.fulfill({ contentType: 'image/png', body: fixture });
        if (url.pathname.startsWith('/api/')) {
          const params = route.request().method() === 'POST' ? route.request().postDataJSON()?.params : null;
          if (params?.method?.toLowerCase() === 'user.gettopalbums') {
            generation++;
            return route.fulfill({ json: { topalbums: { album: [{ name: 'Test', artist: { name: 'Band' },
              playcount: generation, image: [{ size: 'extralarge', '#text': origin + '/fixture.png' }] }] } } });
          }
          return route.fulfill({ json: { user: { name: 'test-user' }, configured: false } });
        }
        return route.continue();
      });
      await page.goto(origin + '/lastfm-collage.html');
      await page.evaluate(() => collagerI18n.setLocale('pt-BR'));
      assert.equal(await page.inputValue('#date-from'), '2026-07-01');
      assert.equal(await page.inputValue('#date-to'), mobile ? '2026-07-08' : '2026-07-09');
      assert.deepEqual(await page.evaluate(() => [
        ['2023-03-27', '2024-03-25'], ['2024-01-01', '2024-12-31'], ['2023-03-01', '2024-02-29'],
        ['2024-01-01', '2025-01-01'], ['2025-01-01', '2026-01-01'],
      ].map(range => getCustomDateRangeValidation(...range).ok)), [true, true, true, false, false]);
      const language = mobile ? '#mobile-header-language-btn' : '#settings-language-btn';
      await page.click(language);
      for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab']) {
        await page.keyboard.press(key);
        assert(await page.evaluate(() => Boolean(document.activeElement.closest('#language-overlay'))));
      }
      await page.keyboard.press('Escape');
      assert(!await page.isVisible('#language-overlay'));
      assert(await page.locator(language).evaluate(el => document.activeElement === el));
      if (mobile) {
        await page.click(language);
        await page.click('.language-choice[data-locale=en-US]');
        await page.waitForFunction(() => document.querySelector('#mobile-account-note').innerText.includes('and local folder'));
      }
      await page.evaluate(() => {
        for (const selector of ['[data-format=webp]', '[data-scale="2"]', '[data-filename-mode=period]']) document.querySelector(selector).click();
        document.getElementById('username').value = 'test-user';
      });
      assert(await page.evaluate(() => generate()));
      await page.evaluate(() => openTextEditModal(0));
      assert.equal(await page.inputValue('#cover-provider-select'), 'lastfm');
      await page.evaluate(() => { fetchItunesAlbumImage = async () => location.origin + '/itunes.png'; });
      await page.selectOption('#cover-provider-select', 'itunes');
      await page.waitForFunction(() => customImageRefs[0]?.source === 'itunes');
      await page.click('#edit-text-close');
      await page.evaluate(() => {
        headerInteractiveEnabled = true;
        headerInteractiveGridVisible = true;
        syncHeaderInteractiveUi();
        document.getElementById('local-session-enabled').click();
      });
      await page.waitForFunction(() => document.getElementById('local-workspace-status').dataset.message === 'Sessão salva neste navegador.');
      await page.reload();
      await page.waitForFunction(() => document.getElementById('local-workspace-status').dataset.message === 'Sessão restaurada e atualizada.');
      assert(generation >= 2);
      assert.deepEqual(await page.evaluate(() => [headerInteractiveGridVisible, downloadFormat, downloadScale,
        downloadFilenameMode, customImageRefs[0]?.source]), [false, 'webp', 2, 'period', 'itunes']);
      if (mobile) {
        assert.equal(await page.getAttribute('body', 'data-mobile-view'), 'preview');
        await page.evaluate(() => {
          mobileProgress.start('first');
          mobileProgress.start('second');
          mobileProgress.finish('first');
        });
        await page.waitForTimeout(500);
        assert(await page.isVisible('#mobile-progress'));
        await page.evaluate(() => mobileProgress.finish('second'));
        await page.waitForSelector('#mobile-progress', { state: 'hidden' });
        assert(!await page.isVisible('.sidebar'));
        await page.click('#mobile-view-toggle');
      }
      await page.click('#local-workspace-usage');
      assert.equal(await page.locator('#cover-library-list img').count(), 1);
      page.once('dialog', dialog => dialog.accept());
      await page.click('#cover-library-list button');
      await page.waitForFunction(() => !document.querySelector('#cover-library-list img'));
      assert.equal(await page.evaluate(async () => (await CollagerLocalStore.covers()).length), 0);
      await page.keyboard.press('Escape');
      if (!mobile) {
        await page.evaluate(() => {
          customTexts[0] = { main: 'Keep me' };
          const resolve = resolveImageUrl;
          resolveImageUrl = async (...args) => {
            document.getElementById('gen-btn').click();
            resolveImageUrl = resolve;
            return null;
          };
        });
        assert.equal(await page.evaluate(() => generate()), false);
        assert.deepEqual(await page.evaluate(async () => {
          await runDraw();
          return [customTexts[0]?.main, cancelRequested];
        }), ['Keep me', false]);
        await page.click('.period-opt[data-mode=custom]');
        await page.fill('#date-from', '2026-09-25');
        await page.fill('#date-to', '2026-09-01');
        await page.click('#gen-btn');
        await page.waitForSelector('#workspace-notice.visible');
        assert(await page.isVisible('#collage-canvas') && await page.isVisible('#dl-btn'));
        await page.click('#notice-action');
        assert(await page.evaluate(() => document.activeElement.id === 'date-from'));
      }
      assert.deepEqual(await page.evaluate(() => [['recent',0],['recent',1],['loved',0],['obsessions',0]].map(([mode,index]) => {
        generatedQueryState.mode = mode;
        temporalCollagePage = index;
        return getDownloadBaseName(new Date(2026,11,29));
      })), ['collager_recent1_20261229','collager_recent2_20261229','collager_loved1_20261229','collager_obsessions1_20261229']);
      assert.deepEqual(errors, []);
      console.log('Audit passed:', mobile ? 'mobile' : 'desktop');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
