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
    await login(page);

    const probe = await page.request.get(base + '/wp-admin/network/');
    const isSuper = probe.status() === 200 && /wp-admin\/network/.test(probe.url());
    assert.ok(isSuper || probe.status() === 403, 'Cannot tell whether the test user is a super admin (status ' + probe.status() + ')');

    await openMenu(page, '^(my )?production (line|floor)( settings)?$');
    await page.waitForSelector('#pltree .jstree-anchor');

    const nodes = await page.evaluate(() => [...document.querySelectorAll('#pltree li[data-role]')]
      .filter(li => ['plant', 'process', 'ate'].includes(li.getAttribute('data-role')))
      .map(li => {
        const panel = li.querySelector(':scope > .jstree-anchor > .settings_panel');
        const has = c => !!(panel && panel.querySelector(':scope > .' + c));
        return { role: li.getAttribute('data-role'), panel: !!panel, edit: has('glyphicon-edit'), plus: has('glyphicon-plus'), copy: has('glyphicon-duplicate') };
      }));
    assert.ok(nodes.some(n => n.role === 'plant'), 'No plant in the tree, nothing to check (test user needs to be an administrator of a company with plants)');
    for (const n of nodes) {
      assert.ok(n.panel, n.role + ' has no settings menu');
      assert.ok(n.edit, n.role + ' settings menu has no Edit');
      assert.ok(n.role === 'ate' ? n.copy : n.plus, n.role + ' settings menu has no ' + (n.role === 'ate' ? 'Copy' : 'Add'));
    }

    const commands = await page.locator('#pltree [data-role="UPDATEALLCUSTOMERS"], #pltree [data-role="CHANGESERVER"]').count();
    if (isSuper) assert.ok(commands > 0, 'Super admin lost Update All Customers / Change Server');
    else assert.equal(commands, 0, 'Update All Customers / Change Server are shown to a user who is not a super admin');

    const plant = page.locator('#pltree li[data-role="plant"]').first();
    await plant.locator(':scope > .jstree-anchor > .pf_settings').click();
    const panel = plant.locator(':scope > .jstree-anchor > .settings_panel');
    await panel.waitFor({ state: 'visible' });
    const edit = panel.locator(':scope > .menuedit');
    if (await edit.count()) {
      await edit.click();
      await page.locator('#plantEdit').waitFor({ state: 'visible' });
      assert.ok(await page.locator('#editPlantForm #pname').inputValue(), 'Plant edit dialog opened without the plant name');
    } else {
      console.log('Demo site: Edit is inactive, dialog not checked.');
    }
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || '.', 'T2.png') });
    assert.deepEqual(errors, [], 'Console errors');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
