// Runs generated Playwright tests (.cjs) against the configured test site. Exit code 0 = pass.
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, settings } from "./config.js";
import { runProc } from "./proc.js";
import { sessionFile } from "./site-session.js";

export interface WebTestResult {
  passed: boolean;
  detail: string;
  error: string;
  durationMs: number;
  screenshot: string;
}

/** The test site. Throws unless TEST_SITE_URL is set and its host is listed in settings.allowedTestSiteHosts. */
export function testSiteUrl(): URL {
  const raw = process.env.TEST_SITE_URL?.trim();
  if (!raw) throw new Error("TEST_SITE_URL is empty: set the test site in .env (website tests are not run without it).");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("TEST_SITE_URL is not a valid URL.");
  }
  const allowed = settings().allowedTestSiteHosts ?? [];
  if (!allowed.some((h) => h.toLowerCase() === url.host.toLowerCase())) {
    throw new Error(`Refusing to run: "${url.host}" is not in allowedTestSiteHosts (config/settings.json). Add the test site there to confirm it is a test site.`);
  }
  return url;
}

const loginMode = () => (process.env.TEST_SITE_LOGIN || settings().testSiteLogin) === "password" ? "password" : "session";

export function assertTestSite(): URL {
  const url = testSiteUrl();
  if (loginMode() === "password" && (!process.env.TEST_SITE_USER?.trim() || !process.env.TEST_SITE_PASSWORD?.trim())) throw new Error("TEST_SITE_USER / TEST_SITE_PASSWORD are empty in .env.");
  return url;
}

/**
 * The site root the tests append their paths to. An address copied from the browser (".../training/?did=123")
 * would turn every path into part of the query string, so the query and the fragment are dropped.
 */
export function siteBase(url: URL): string {
  return url.origin + url.pathname.replace(/\/+$/, "") + "/";
}

export async function runWebTest(testFile: string, shotsDir: string, timeoutSeconds = 180): Promise<WebTestResult> {
  const started = Date.now();
  const site = siteBase(assertTestSite());
  const src = readFileSync(testFile, "utf8");
  const hard = /https?:\/\/(?!localhost|127\.0\.0\.1)[^\s'"`]+/.exec(src);
  if (hard) return { passed: false, detail: "", error: `Blocked, not run: the test contains a hard-coded URL (${hard[0]}). Tests must use TEST_SITE_URL.`, durationMs: 0, screenshot: "" };

  mkdirSync(shotsDir, { recursive: true });
  const env: NodeJS.ProcessEnv = { ...process.env, TEST_SITE_URL: site, SCREENSHOT_DIR: shotsDir, BROWSER_CHANNEL: process.env.BROWSER_CHANNEL || "msedge" };
  delete env.JIRA_API_TOKEN;
  delete env.SQL_PASSWORD;
  env.TEST_SITE_LOGIN = loginMode();
  env.QL_LOGIN_HELPER = resolve(ROOT, "tools", "site-login.cjs");
  delete env.TEST_SITE_SESSION;
  if (env.TEST_SITE_LOGIN === "session") {
    const session = sessionFile();
    if (session) env.TEST_SITE_SESSION = session;
    delete env.TEST_SITE_USER;
    delete env.TEST_SITE_PASSWORD;
  }
  delete env.BITBUCKET_TOKEN;
  delete env.ANTHROPIC_API_KEY;
  const r = await runProc("node", [testFile], { cwd: resolve(testFile, ".."), timeoutMs: timeoutSeconds * 1000, env });
  const durationMs = Date.now() - started;
  const shots = existsSync(shotsDir) ? readdirSync(shotsDir).filter((f) => f.toLowerCase().endsWith(".png")) : [];
  const screenshot = shots[0] ? resolve(shotsDir, shots[0]) : "";
  if (r.timedOut) return { passed: false, detail: "", error: `Timed out after ${timeoutSeconds}s`, durationMs, screenshot };
  const tail = (s: string) => s.trim().split("\n").slice(-12).join("\n");
  if (r.code === 0) return { passed: true, detail: tail(r.stdout) || "ok (exit code 0)", error: "", durationMs, screenshot };
  // The message is at the top of the error, the stack below it. Colour codes are not readable in the app.
  // eslint-disable-next-line no-control-regex
  const clean = r.stderr.replace(/\u001b\[[0-9;]*m/g, "").trim().split("\n").filter((l) => !/^\s+at .*node:internal/.test(l));
  const head = clean.length > 16 ? [...clean.slice(0, 16), "..."].join("\n") : clean.join("\n");
  return { passed: false, detail: tail(r.stdout), error: head || `exit code ${r.code}`, durationMs, screenshot };
}
