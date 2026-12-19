'use strict';
// AI-generated, review before relying on it.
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
    // Safety net: a delete request must never reach the server.
    await page.route(url => url.href.includes('AJX_US=delete'), route => route.abort());
    await login(page);
    await openMenu(page, '^manage users$');
    await page.waitForSelector('#user_form', { state: 'attached' });

    const tokens = await page.evaluate(() => ['user_form', 'createuserForm', 'uploadcsvform'].map(id => {
      const form = document.getElementById(id);
      const field = form && form.elements.namedItem('_ql_users_nonce');
      return { id, hasToken: !!(field && field.value && field.value.length >= 8) };
    }));
    for (const t of tokens) assert.ok(t.hasToken, 'Form ' + t.id + ' does not send the security token');

    const roles = await page.locator('#createuserForm select[name="role"] option').evaluateAll(o => o.map(x => x.value).sort());
    assert.deepEqual(roles, ['administrator', 'subscriber'], 'Roles offered for a new user');

    const token = await page.locator('#user_form input[name="_ql_users_nonce"]').inputValue();
    const remove = page.locator('#manageUsersTable .user_remove:visible').first();
    assert.ok(await remove.count(), 'No delete icon in the user list, the delete request cannot be checked');
    // Replace jQuery.ajax so the confirmed delete is only recorded.
    await page.evaluate(() => {
      window.__urls = [];
      window.jQuery.ajax = options => { window.__urls.push(String(options.url)); return {}; };
    });
    await remove.click();
    await page.locator('.bootbox button[data-bb-handler="confirm"], .bootbox .bootbox-accept').first().click();
    await page.waitForFunction(() => window.__urls.some(u => u.includes('AJX_US=delete')));
    const url = await page.evaluate(() => window.__urls.find(u => u.includes('AJX_US=delete')));
    assert.equal(new URL(url, base + '/').searchParams.get('_ql_users_nonce'), token, 'Delete request does not carry the token');

    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || '.', 'T4.png') });
    assert.deepEqual(errors, [], 'Console errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
