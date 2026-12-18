// Runs generated Playwright tests (.cjs) against the configured test site. Exit code 0 = pass.
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { settings } from "./config.js";
import { runProc } from "./proc.js";

export interface WebTestResult {
  passed: boolean;
  detail: string;
  error: string;
  durationMs: number;
  screenshot: string;
}

/** Refuses to run unless TEST_SITE_URL is set and its host is listed in settings.allowedTestSiteHosts. */
export function assertTestSite(): URL {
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
  if (!process.env.TEST_SITE_USER?.trim() || !process.env.TEST_SITE_PASSWORD?.trim()) throw new Error("TEST_SITE_USER / TEST_SITE_PASSWORD are empty in .env.");
  return url;
}

export async function runWebTest(testFile: string, shotsDir: string, timeoutSeconds = 180): Promise<WebTestResult> {
  const started = Date.now();
  assertTestSite();
  const src = readFileSync(testFile, "utf8");
  const hard = /https?:\/\/(?!localhost|127\.0\.0\.1)[^\s'"`]+/.exec(src);
  if (hard) return { passed: false, detail: "", error: `Blocked, not run: the test contains a hard-coded URL (${hard[0]}). Tests must use TEST_SITE_URL.`, durationMs: 0, screenshot: "" };

  mkdirSync(shotsDir, { recursive: true });
  const env: NodeJS.ProcessEnv = { ...process.env, SCREENSHOT_DIR: shotsDir, BROWSER_CHANNEL: process.env.BROWSER_CHANNEL || "msedge" };
  delete env.JIRA_API_TOKEN;
  delete env.BITBUCKET_TOKEN;
  delete env.ANTHROPIC_API_KEY;
  const r = await runProc("node", [testFile], { cwd: resolve(testFile, ".."), timeoutMs: timeoutSeconds * 1000, env });
  const durationMs = Date.now() - started;
  const shots = existsSync(shotsDir) ? readdirSync(shotsDir).filter((f) => f.toLowerCase().endsWith(".png")) : [];
  const screenshot = shots[0] ? resolve(shotsDir, shots[0]) : "";
  if (r.timedOut) return { passed: false, detail: "", error: `Timed out after ${timeoutSeconds}s`, durationMs, screenshot };
  const tail = (s: string) => s.trim().split("\n").slice(-12).join("\n");
  if (r.code === 0) return { passed: true, detail: tail(r.stdout) || "ok (exit code 0)", error: "", durationMs, screenshot };
  return { passed: false, detail: tail(r.stdout), error: tail(r.stderr) || `exit code ${r.code}`, durationMs, screenshot };
}
