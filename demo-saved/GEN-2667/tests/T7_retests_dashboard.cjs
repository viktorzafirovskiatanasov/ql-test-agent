'use strict';
// AI-generated, review before relying on it
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const { TEST_SITE_URL, TEST_SITE_USER, TEST_SITE_PASSWORD } = process.env;
  assert.ok(TEST_SITE_URL && TEST_SITE_USER && TEST_SITE_PASSWORD, 'TEST_SITE_URL, TEST_SITE_USER and TEST_SITE_PASSWORD are required');

  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];

    await page.goto(new URL('wp-login.php', TEST_SITE_URL.replace(/\/?$/, '/')).href);
    await page.fill('#user_login', TEST_SITE_USER);
    await page.fill('#user_pass', TEST_SITE_PASSWORD);
    await Promise.all([page.waitForLoadState('networkidle'), page.click('#wp-submit')]);
    if (!(await page.locator('.sidebar nav > ul.nav').count())) {
      await page.goto(TEST_SITE_URL);
    }
    await page.locator('.sidebar nav > ul.nav').first().waitFor({ state: 'attached', timeout: 30000 });

    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    const item = page.locator('.sidebar nav > ul.nav a').filter({ hasText: /^\s*Retests( Details)?\s*$/ }).first();
    assert.ok(await item.count(), 'Menu item "Retests" not found in the sidebar');

    // open the parent menus from the top level down
    const parents = item.locator('xpath=ancestor::li[ul]/a');
    for (let i = 0; i < await parents.count(); i++) {
      if (!(await item.isVisible())) await parents.nth(i).click();
    }
    await item.click();
    await page.waitForLoadState('networkidle', { timeout: 90000 });

    const titles = [
      /Quantity and Rate of Retests/i,
      /by Testing Station \/ Assembly/i,
      /by Assembly/i,
      /Retests:\s*by Testing Station(?!\s*\/)/i
    ];
    for (const title of titles) {
      await page.getByText(title).first().waitFor({ state: 'visible', timeout: 60000 }).catch(() => {});
    }
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || '.', 'T7.png'), fullPage: true });

    const body = await page.locator('body').innerText();
    for (const title of titles) {
      assert.match(body, title, `Chart title not shown: ${title}`);
    }
    assert.doesNotMatch(body, /SQLSTATE|Incorrect syntax near|too many arguments specified/i, 'A database error is shown on the page');
    assert.deepEqual(errors, [], `Console errors: ${errors.join(' | ')}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
