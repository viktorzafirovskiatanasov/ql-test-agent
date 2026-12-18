import { existsSync, readFileSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

export type RepoType = "db" | "dashboards" | "website" | "citm";
export interface RepoConfig {
  slug: string;
  type: RepoType;
  clone: string;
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
    jql: process.env.JIRA_JQL?.trim() || 'status = "Deploy to testing" ORDER BY updated DESC',
  };
}

export function bitbucketConfig() {
  return {
    workspace: need("BITBUCKET_WORKSPACE"),
    username: need("BITBUCKET_USERNAME"),
    token: need("BITBUCKET_TOKEN"),
  };
}

export function repos(): RepoConfig[] {
  const all = (JSON.parse(readFileSync("config/repos.json", "utf8")) as { repos: RepoConfig[] }).repos;
  const filled = all.filter((r) => r.slug.trim() !== "");
  if (filled.length === 0) throw new Error("config/repos.json has no repo slugs: fill them in");
  return filled;
}

export function basicAuth(user: string, secret: string): string {
  return "Basic " + Buffer.from(`${user}:${secret}`).toString("base64");
}
