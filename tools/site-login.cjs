"use strict";
// The one login used by every website test: `require(process.env.QL_LOGIN_HELPER)(page, base)`.
// TEST_SITE_LOGIN=session  (default) reuse the sign-in a person made with "Sign in to test site" in the app.
// TEST_SITE_LOGIN=password fill in the sign-in form; only for a test user without the e-mail code.
const fs = require("node:fs");
const path = require("node:path");

const onSignIn = (page) => /\/(sign-in|wp-login\.php)/.test(new URL(page.url()).pathname);

async function withSession(page, base) {
  const file = process.env.TEST_SITE_SESSION;
  if (!file || !fs.existsSync(file)) throw new Error('INCONCLUSIVE: no valid sign-in for the test site. Press "Sign in to test site" in the app, then run again.');
  await page.context().addCookies(JSON.parse(fs.readFileSync(file, "utf8")).cookies);
  await page.goto(base + "/");
  if (onSignIn(page)) throw new Error('INCONCLUSIVE: the sign-in for the test site is no longer accepted. Press "Sign in to test site" in the app, then run again.');
}

async function withPassword(page, base) {
  await page.goto(base + "/wp-login.php"); // the site sends this on to its own /sign-in/ page
  await page.fill('input[name="log"]', process.env.TEST_SITE_USER);
  await page.fill('input[name="pwd"]', process.env.TEST_SITE_PASSWORD);
  const [answer] = await Promise.all([page.waitForNavigation(), page.click("#sign-submit")]);
  await page.waitForLoadState("load");
  if (onSignIn(page)) {
    const said = (await page.locator(".login-msg").allInnerTexts()).join(" ").trim();
    const text = (await page.locator("body").innerText()).replace(/\s+/g, " ").trim().slice(0, 400);
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR || ".", "login.png") });
    throw new Error("Login not completed: " + (said || "HTTP " + (answer ? answer.status() : "?") + " at " + new URL(page.url()).pathname + ", the page says: " + (text || "(nothing)")));
  }
  // After the login the site opens the user's default company: go to the site under test.
  await page.goto(base + "/");
  if (onSignIn(page)) throw new Error("The login was accepted, but the site asks to sign in again at " + base + "/");
}

module.exports = (page, base) => (process.env.TEST_SITE_LOGIN === "password" ? withPassword(page, base) : withSession(page, base));
