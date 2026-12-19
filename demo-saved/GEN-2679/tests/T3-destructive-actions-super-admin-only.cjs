'use strict';
// AI-generated, review before relying on it.
// Follows the ticket bullet. The code at fc2d58b8 shows these icons to site administrators, so a failure here may be a real conflict.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = String(process.env.TEST_SITE_URL || '').replace(/\/+$/, '');

async function login(page) {
  await page.goto(base + '/wp-login.php');
  await page.fill('#user_login', process.env.TEST_SITE_USER);
  await page.fill('#user_pass', process.env.TEST_SITE_PASSWORD);
  await Promise.all([page.waitForNavigation(), page.click('#wp-submit')]);
  assert.ok(!/wp-login\.php/.test(page.url()), 'Login failed');
  if (!(await page.locator('.sidebar nav > ul.nav').count())) await page.goto(base + '/');
}

async function openMenu(page, pattern) {
  const depth = await page.evaluate(source => {
    const re = new RegExp(source, 'i');
    const link = [...document.querySelectorAll('.sidebar nav > ul.nav a')]
      .find(a => re.test((a.getAttribute('title') || '').trim()) || re.test(a.textContent.replace(/\s+/g, ' ').trim()));
    if (!link) return 0;
    const chain = [];
    for (let li = link.closest('li'); li; li = li.parentElement.closest('li')) {
      const own = li.querySelector(':scope > a');
      if (own) chain.unshift(own);
    }
    chain.forEach((a, i) => a.setAttribute('data-qltest', String(i)));
    return chain.length;
  }, pattern);
  assert.ok(depth > 0, 'Menu item not found: ' + pattern);
  for (let i = 0; i < depth - 1; i += 1) {
    if (!(await page.locator('[data-qltest="' + (i + 1) + '"]').isVisible())) await page.locator('[data-qltest="' + i + '"]').click();
  }
  await Promise.all([page.waitForNavigation(), page.locator('[data-qltest="' + (depth - 1) + '"]').click()]);
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await login(page);

    const probe = await page.request.get(base + '/wp-admin/network/');
    const isSuper = probe.status() === 200 && /wp-admin\/network/.test(probe.url());
    assert.ok(!isSuper, 'NOT VERIFIED: the test user is a super admin; use a site administrator to check this');
    assert.equal(probe.status(), 403, 'NOT VERIFIED: cannot tell whether the test user is a super admin');

    await openMenu(page, '^(my )?production (line|floor)( settings)?$');
    await page.waitForSelector('#pltree .jstree-anchor');
    assert.ok(await page.locator('#pltree li[data-role="plant"]').count(), 'NOT VERIFIED: no plant in the tree');
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || '.', 'T3.png') });

    const found = {};
    for (const [name, icon] of [['delete', 'glyphicon-remove'], ['move up', 'glyphicon-arrow-up'], ['move down', 'glyphicon-arrow-down'], ['send command', 'glyphicon-send']]) {
      found[name] = await page.locator('#pltree .settings_panel > .' + icon).count();
    }
    assert.deepEqual(found, { delete: 0, 'move up': 0, 'move down': 0, 'send command': 0 },
      'The ticket says these are for super admins only, but a site administrator sees them: ' + JSON.stringify(found));
    assert.deepEqual(errors, [], 'Console errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
