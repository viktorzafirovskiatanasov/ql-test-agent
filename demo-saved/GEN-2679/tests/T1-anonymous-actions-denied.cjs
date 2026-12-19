'use strict';
// AI-generated, review before relying on it.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = String(process.env.TEST_SITE_URL || '').replace(/\/+$/, '');

// An action value that no handler knows, so nothing can change even if the guard is broken.
const params = ['AJX_AL', 'AJX_AS', 'AJX_DCTB', 'AJX_DCTC', 'AJX_DCTDEP', 'AJX_DCTDU', 'AJX_DCTE', 'AJX_DCTF', 'AJX_DCTFOR',
  'AJX_DCTFX', 'AJX_DCTOP', 'AJX_DCTP', 'AJX_DCTR', 'AJX_DCTT', 'AJX_DCTU', 'AJX_DCTV', 'AJX_DCTY', 'AJX_MRBF',
  'AJX_MTD', 'AJX_MTDASS', 'AJX_MTDCAL', 'AJX_MTDDB', 'AJX_MTDMNTS', 'AJX_MTDQEM', 'AJX_MTDREPORT', 'AJX_RMAD',
  'AJX_RMASO', 'AJX_RMCACTO', 'AJX_RMENG', 'AJX_RTAACT', 'AJX_RTACACTO', 'AJX_TS', 'AJX_US', 'AJX_WOACT',
  'SMT_ACT', 'ajaxMethCForms', 'ajaxMethDataImporter', 'ajaxStation', 'mngact'];

// Real actions that only read data.
const reads = ['AJX_AS=getListASSY', 'AJX_WOACT=tsexport', 'AJX_MTDMNTS=tsexport', 'mngact=getplant&method=ajax&id=1', 'mngact=gettestingstation&id=1'];

(async () => {
  assert.ok(base, 'TEST_SITE_URL is not set');
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  try {
    const context = await browser.newContext();
    const failures = [];
    for (const query of [...params.map(p => p + '=ql_test_noop'), ...reads]) {
      const response = await context.request.get(base + '/?' + query, { maxRedirects: 0 });
      const body = (await response.text()).replace(/^\uFEFF/, '').trim();
      if (response.status() !== 200 || body !== '0') {
        failures.push(query + ' -> status ' + response.status() + ', body length ' + body.length);
      }
    }
    const page = await context.newPage();
    const errors = [];
    page.on('console', m => { if (m.type() === 'error' && !/favicon/i.test(m.text() + m.location().url)) errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/?mngact=getplant&method=ajax&id=1');
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || '.', 'T1.png') });
    assert.deepEqual(failures, [], 'Anonymous requests that were not refused:\n' + failures.join('\n'));
    assert.deepEqual(errors, [], 'Console errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
