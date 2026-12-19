'use strict';
// AI-generated, review before relying on it.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = String(process.env.TEST_SITE_URL || '').replace(/\/+$/, '');

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/wp-login.php');
    await page.fill('#user_login', process.env.TEST_SITE_USER);
    await page.fill('#user_pass', process.env.TEST_SITE_PASSWORD);
    await Promise.all([page.waitForNavigation(), page.click('#wp-submit')]);
    assert.ok(!/wp-login\.php/.test(page.url()), 'Login failed');
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || '.', 'T6.png') });

    // This POST only reads the list of assemblies.
    const list = async value => {
      const response = await page.request.post(base + '/?AJX_AS=getListASSY', { form: { assyIdToDelete: value } });
      assert.equal(response.status(), 200, 'Assembly list status');
      const body = (await response.text()).replace(/^\uFEFF/, '').trim();
      assert.ok(body.startsWith('['), 'No assembly list returned for ' + value);
      return JSON.parse(body.slice(0, body.lastIndexOf(']') + 1)).map(a => String(a.ID));
    };

    const normal = await list('0');
    assert.ok(normal.length > 0, 'NOT VERIFIED: there are no assemblies, injection cannot be detected');
    const injected = await list('0 AND 1=0');
    assert.deepEqual(injected, normal, 'SQL injection changed the list: ' + normal.length + ' assemblies expected, got ' + injected.length);
    const without = await list(normal[0]);
    assert.ok(!without.includes(normal[0]), 'The assembly being deleted is still offered as a replacement');
    assert.deepEqual(errors, [], 'Console errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
