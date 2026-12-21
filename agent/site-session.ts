// "Sign in to test site": a person signs in (password and e-mail code) in a visible browser window, and only the resulting
// cookies of the test site are kept in data\site-session.json (git-ignored). The password and the code are never read.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Cookie } from "playwright";
import { ROOT } from "./config.js";
import { siteBase, testSiteUrl } from "./run-web.js";

const FILE = resolve(ROOT, "data", "site-session.json");
const WAIT_MINUTES = 10;

interface Saved {
  host: string;
  savedAt: string;
  expiresAt: string | null;
  cookies: Cookie[];
}

const isLogin = (c: { name: string }) => c.name.startsWith("wordpress_logged_in_");

/** WordPress writes the end of the session into the cookie: user|expiry|token|hash. */
export function sessionExpiry(cookies: { name: string; value: string }[]): string | null {
  const c = cookies.find(isLogin);
  const seconds = Number(c ? decodeURIComponent(c.value).split("|")[1] : NaN);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

function read(): Saved | null {
  if (!existsSync(FILE)) return null;
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as Saved;
  } catch {
    return null;
  }
}

/** For the app: never contains a cookie. */
export function sessionInfo(): { saved: boolean; valid: boolean; savedAt: string | null; expiresAt: string | null } {
  const s = read();
  if (!s) return { saved: false, valid: false, savedAt: null, expiresAt: null };
  let sameHost = false;
  try {
    sameHost = testSiteUrl().host === s.host;
  } catch {
    // no test site configured: the saved sign-in is of no use
  }
  return { saved: true, valid: sameHost && (!s.expiresAt || Date.parse(s.expiresAt) > Date.now()), savedAt: s.savedAt, expiresAt: s.expiresAt };
}

/** Path for the tests, or "" when there is no usable sign-in. */
export const sessionFile = (): string => (sessionInfo().valid ? FILE : "");

export function forgetSession(): void {
  rmSync(FILE, { force: true });
}

export async function signIn(opts: { headless?: boolean; onPage?: (page: import("playwright").Page) => Promise<void> } = {}): Promise<string> {
  const url = testSiteUrl();
  const base = siteBase(url);
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: opts.headless ?? false });
  try {
    const context = await browser.newContext(opts.headless ? {} : { viewport: null });
    const page = await context.newPage();
    await page.goto(base);
    await opts.onPage?.(page);
    const end = Date.now() + WAIT_MINUTES * 60_000;
    for (;;) {
      if (!browser.isConnected() || context.pages().length === 0) throw new Error("the window was closed before the sign-in was finished");
      if ((await context.cookies()).some((c) => isLogin(c) && url.hostname.endsWith(c.domain.replace(/^\./, "")))) break;
      if (Date.now() > end) throw new Error(`no sign-in within ${WAIT_MINUTES} minutes`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    // Prove that it opens the site under test, in a tab of our own so the person's page is left alone.
    const check = await context.newPage();
    await check.goto(base);
    if (/\/(sign-in|wp-login\.php)/.test(new URL(check.url()).pathname)) throw new Error(`signed in, but this user cannot open ${base}`);
    const cookies = (await context.cookies()).filter((c) => url.hostname.endsWith(c.domain.replace(/^\./, "")));
    const saved: Saved = { host: url.host, savedAt: new Date().toISOString(), expiresAt: sessionExpiry(cookies), cookies };
    mkdirSync(resolve(ROOT, "data"), { recursive: true });
    writeFileSync(FILE, JSON.stringify(saved), { mode: 0o600 });
    return saved.expiresAt ? `signed in, valid until ${new Date(saved.expiresAt).toLocaleString()}` : "signed in";
  } catch (e) {
    const m = (e as Error).message;
    throw new Error(/has been closed|Target closed/i.test(m) ? "Sign-in not finished: the window was closed." : `Sign-in not finished: ${m.split("\n")[0]}`, { cause: e });
  } finally {
    await browser.close().catch(() => undefined);
  }
}
