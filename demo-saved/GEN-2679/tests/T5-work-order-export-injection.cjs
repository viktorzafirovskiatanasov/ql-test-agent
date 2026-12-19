'use strict';
// AI-generated, review before relying on it.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = String(process.env.TEST_SITE_URL || '').replace(/\/+$/, '');
const NO_DATA = 'There is no data available';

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
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || '.', 'T5.png') });

    const exportWith = async query => {
      const response = await page.request.get(base + '/?AJX_WOACT=tsexport&' + new URLSearchParams(query).toString());
      assert.equal(response.status(), 200, 'Export status');
      const body = (await response.text()).replace(/^\uFEFF/, '').trim();
      assert.notEqual(body, '0', 'A site member was refused the export');
      assert.ok(!/Fatal error|Incorrect syntax|Unclosed quotation/i.test(body), 'Export returned an error for ' + JSON.stringify(query));
      return body;
    };

    const all = await exportWith({ search: '' });
    assert.ok(!all.includes(NO_DATA) && /Work Order/.test(all), 'NOT VERIFIED: the export has no work orders, injection cannot be detected');
    assert.ok((await exportWith({ search: 'zzql_nomatch' })).includes(NO_DATA), 'A search matching nothing returned data');
    assert.ok((await exportWith({ search: "zzql_nomatch' OR 1=1 OR '1'='" })).includes(NO_DATA), 'SQL injection through search');
    assert.ok((await exportWith({ workID: "0' OR '1'='1" })).includes(NO_DATA), 'SQL injection through workID');
    await exportWith({ search: "O'Brien" });
    assert.deepEqual(errors, [], 'Console errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
