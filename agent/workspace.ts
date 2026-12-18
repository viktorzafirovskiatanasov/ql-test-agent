// The agent's own clones under workspaces\ (never the working folders in C:\ql). Read only use.
// The Bitbucket token is passed per command in the URL and is never written to .git/config.
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { bitbucketConfig, redact, ROOT, WORKSPACES_DIR, type RepoConfig } from "./config.js";
import { runProc } from "./proc.js";

const GIT_BASE = ["-c", "core.longpaths=true", "-c", "core.autocrlf=false", "-c", "core.safecrlf=false"];

async function git(args: string[], cwd?: string, timeoutMs = 600_000): Promise<string> {
  const r = await runProc("git", [...GIT_BASE, ...args], { cwd, timeoutMs, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${redact(r.stderr || r.stdout).trim().split("\n").slice(-3).join(" | ")}`);
  return r.stdout.trim();
}

const plainUrl = (slug: string) => `https://bitbucket.org/${bitbucketConfig().workspace}/${slug}.git`;
const authUrl = (slug: string) => `https://x-bitbucket-api-token-auth:${bitbucketConfig().token}@bitbucket.org/${bitbucketConfig().workspace}/${slug}.git`;
export const cloneDir = (repo: RepoConfig) => resolve(ROOT, repo.clone);

/** Clone (blobless, no checkout) or update the agent's own clone of a repo. */
export async function ensureClone(repo: RepoConfig, fetchLatest = true): Promise<string> {
  const dir = cloneDir(repo);
  if (!existsSync(resolve(dir, ".git"))) {
    mkdirSync(dirname(dir), { recursive: true });
    await git(["clone", "--filter=blob:none", "--no-checkout", authUrl(repo.slug), dir]);
    await git(["remote", "set-url", "origin", plainUrl(repo.slug)], dir);
  } else if (fetchLatest) {
    await git(["fetch", "--prune", authUrl(repo.slug), "+refs/heads/*:refs/remotes/origin/*"], dir);
  }
  return dir;
}

async function hasCommit(dir: string, commit: string): Promise<boolean> {
  const r = await runProc("git", [...GIT_BASE, "cat-file", "-e", `${commit}^{commit}`], { cwd: dir });
  return r.code === 0;
}

async function ensureCommit(repo: RepoConfig, commit: string): Promise<void> {
  const dir = cloneDir(repo);
  if (await hasCommit(dir, commit)) return;
  await git(["fetch", authUrl(repo.slug), commit], dir);
  if (!(await hasCommit(dir, commit))) throw new Error(`commit ${commit.slice(0, 8)} not found in ${repo.slug}`);
}

const wtRoot = (name: string) => resolve(WORKSPACES_DIR, "_wt", name);
const sparseEscape = (p: string) => "/" + p.replace(/\\/g, "/").replace(/([*?[\]])/g, "\\$1");

async function addWorktree(repo: RepoConfig, path: string, ref: string, extraSparse: string[]): Promise<string> {
  const dir = cloneDir(repo);
  if (existsSync(path)) {
    await runProc("git", [...GIT_BASE, "worktree", "remove", "--force", path], { cwd: dir });
    rmSync(path, { recursive: true, force: true });
  }
  await runProc("git", [...GIT_BASE, "worktree", "prune"], { cwd: dir });
  mkdirSync(dirname(path), { recursive: true });
  await git(["worktree", "add", "--detach", "--no-checkout", path, ref], dir);
  const patterns = [...(repo.sparse ?? []).map((s) => "/" + s.replace(/\\/g, "/")), ...extraSparse.map(sparseEscape)];
  if (patterns.length) {
    await git(["sparse-checkout", "init", "--no-cone"], path);
    await git(["sparse-checkout", "set", "--no-cone", ...patterns], path);
  }
  await git(["checkout", "--detach", ref], path);
  return path;
}

/** A worktree of the repo at the PR's source commit, for one ticket. */
export async function ticketWorktree(repo: RepoConfig, ticketKey: string, commit: string, changedFiles: string[]): Promise<string> {
  await ensureClone(repo, false);
  await ensureCommit(repo, commit);
  return addWorktree(repo, resolve(wtRoot(ticketKey), repo.type), commit, repo.sparse ? changedFiles : []);
}

/** A worktree of a repo's default branch, read-only context for cross-repo lookups. */
export async function baseWorktree(repo: RepoConfig): Promise<string> {
  await ensureClone(repo, true);
  const dir = cloneDir(repo);
  const head = await git(["rev-parse", "origin/HEAD"], dir).catch(() => git(["rev-parse", "origin/stage"], dir));
  return addWorktree(repo, resolve(WORKSPACES_DIR, "_wt", "_base", repo.type), head, []);
}

export async function removeTicketWorktrees(ticketKey: string, repoList: RepoConfig[]): Promise<void> {
  for (const repo of repoList) {
    const p = resolve(wtRoot(ticketKey), repo.type);
    if (!existsSync(p)) continue;
    await runProc("git", [...GIT_BASE, "worktree", "remove", "--force", p], { cwd: cloneDir(repo) });
    rmSync(p, { recursive: true, force: true });
  }
  rmSync(wtRoot(ticketKey), { recursive: true, force: true });
}
