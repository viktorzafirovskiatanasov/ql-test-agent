import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

if (existsSync(".env")) process.loadEnvFile(".env");

export const ROOT = process.cwd();
export const OUTPUT_DIR = resolve(ROOT, "output");
export const WORKSPACES_DIR = resolve(ROOT, "workspaces");

export type RepoType = "db" | "dashboards" | "website" | "citm";
export interface RepoConfig {
  slug: string;
  type: RepoType;
  clone: string;
  /** Optional sparse-checkout paths (for big repos). */
  sparse?: string[];
}

export interface Settings {
  allowedSqlServers: string[];
  allowedSqlDatabases: string[];
  /**
   * "session" (default): website tests reuse the sign-in made in the app. "password": they fill in TEST_SITE_USER and
   * TEST_SITE_PASSWORD, for a test user without the e-mail code.
   */
  testSiteLogin?: "session" | "password";
  /** Hosts (host or host:port) of the test site(s). Empty = website tests are refused. */
  allowedTestSiteHosts?: string[];
  /** Jira statuses that wait for deployment: tests and manual steps are written, not run. */
  waitingStatuses?: string[];
  /** Write tests automatically for waiting tickets while the API runs, checking Jira every checkJiraMinutes. */
  autoGenerate?: boolean;
  checkJiraMinutes?: number;
  /** Jira statuses that mean "the change is on the test server". Only these tickets get their tests run. */
  deployedStatuses?: string[];
  allowFormSubmitInWebTests: boolean;
  maxDiffChars: number;
}

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is empty: fill it in .env`);
  return v;
}

export function jiraConfig() {
  const baseUrl = need("JIRA_BASE_URL").replace(/\/+$/, "");
  if (baseUrl.includes("<")) throw new Error("JIRA_BASE_URL is still the placeholder: set your real Jira address in .env");
  return {
    baseUrl,
    email: need("JIRA_EMAIL"),
    token: need("JIRA_API_TOKEN"),
    jql: process.env.JIRA_JQL?.trim() || 'status in ("Deploy to testing server", "QA on testing server") ORDER BY updated DESC',
  };
}

export function bitbucketConfig() {
  return {
    workspace: need("BITBUCKET_WORKSPACE"),
    token: need("BITBUCKET_TOKEN"),
  };
}

export function repos(): RepoConfig[] {
  const all = (JSON.parse(readFileSync("config/repos.json", "utf8")) as { repos: RepoConfig[] }).repos;
  const filled = all.filter((r) => r.slug.trim() !== "");
  if (filled.length === 0) throw new Error("config/repos.json has no repo slugs: fill them in");
  return filled;
}

export function settings(): Settings {
  return JSON.parse(readFileSync("config/settings.json", "utf8")) as Settings;
}

export function sqlConfig() {
  return {
    server: process.env.SQL_SERVER?.trim() || "localhost\\SQL2016",
    database: process.env.SQL_DATABASE?.trim() || "training",
    /** SQL login. Empty = Windows login, which only works on this PC or inside a domain. */
    user: process.env.SQL_USER?.trim() ?? "",
    password: process.env.SQL_PASSWORD ?? "",
    timeoutSeconds: Number(process.env.SQL_TIMEOUT_SECONDS || 120),
  };
}

export const apiPort = () => Number(process.env.API_PORT || 4310);
export const claudeMaxTurns = () => Number(process.env.CLAUDE_MAX_TURNS || 40);
export const postToJira = () => process.env.POST_TO_JIRA?.trim().toLowerCase() === "true";

export function basicAuth(user: string, secret: string): string {
  return "Basic " + Buffer.from(`${user}:${secret}`).toString("base64");
}

/** Removes anything token-like from text before it is logged or stored. */
export function redact(text: string): string {
  let out = text;
  for (const name of ["JIRA_API_TOKEN", "BITBUCKET_TOKEN", "TEST_SITE_PASSWORD", "SQL_PASSWORD"]) {
    const v = process.env[name]?.trim();
    if (v && v.length > 5) out = out.split(v).join("***");
  }
  return out.replace(/ATATT[A-Za-z0-9_\-=]{20,}/g, "***");
}
