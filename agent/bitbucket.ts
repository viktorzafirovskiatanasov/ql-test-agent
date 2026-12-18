// Read-only Bitbucket Cloud client (needs read scopes only).
import { basicAuth, bitbucketConfig, type RepoConfig } from "./config.js";

const API = "https://api.bitbucket.org/2.0";

export interface PullRequest {
  repo: RepoConfig;
  id: number;
  title: string;
  description: string;
  state: string;
  url: string;
  sourceBranch: string;
  destinationBranch: string;
  sourceCommit: string;
  changedFiles: string[];
}

async function bbGet(url: string, accept = "application/json"): Promise<Response> {
  const c = bitbucketConfig();
  const res = await fetch(url.startsWith("http") ? url : API + url, {
    headers: { Authorization: basicAuth(c.username, c.token), Accept: accept },
  });
  if (!res.ok) {
    const hint = res.status === 401 ? " (check BITBUCKET_USERNAME and BITBUCKET_TOKEN)" : res.status === 404 ? " (check BITBUCKET_WORKSPACE and the repo slug)" : "";
    throw new Error(`Bitbucket GET ${(url.split("?")[0] ?? url).replace(API, "")} failed: HTTP ${res.status}${hint}`);
  }
  return res;
}

async function pages<T>(url: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = url;
  while (next) {
    const body = (await (await bbGet(next)).json()) as { values: T[]; next?: string };
    out.push(...body.values);
    next = body.next;
  }
  return out;
}

interface RawPr {
  id: number;
  title: string;
  description?: string;
  state: string;
  links: { html: { href: string } };
  source: { branch: { name: string }; commit?: { hash: string } };
  destination: { branch: { name: string } };
}

function repoPath(repo: RepoConfig): string {
  return `/repositories/${bitbucketConfig().workspace}/${repo.slug}`;
}

async function changedFiles(repo: RepoConfig, prId: number): Promise<string[]> {
  const stats = await pages<{ new?: { path: string } | null; old?: { path: string } | null }>(
    `${repoPath(repo)}/pullrequests/${prId}/diffstat?pagelen=100`,
  );
  return stats.map((s) => (s.new ?? s.old)?.path ?? "").filter(Boolean);
}

/** PRs in one repo whose source branch name contains the ticket key (any state). */
export async function findPullRequests(repo: RepoConfig, ticketKey: string): Promise<PullRequest[]> {
  const q = new URLSearchParams({ q: `source.branch.name ~ "${ticketKey}"`, pagelen: "50" });
  for (const s of ["OPEN", "MERGED", "DECLINED", "SUPERSEDED"]) q.append("state", s);
  const raw = await pages<RawPr>(`${repoPath(repo)}/pullrequests?${q}`);
  const out: PullRequest[] = [];
  for (const p of raw) {
    // "~" is a substring match: keep CAI-6 but not CAI-60.
    if (!new RegExp(`(^|[^A-Za-z0-9])${ticketKey}([^0-9]|$)`, "i").test(p.source.branch.name)) continue;
    out.push({
      repo,
      id: p.id,
      title: p.title,
      description: p.description ?? "",
      state: p.state,
      url: p.links.html.href,
      sourceBranch: p.source.branch.name,
      destinationBranch: p.destination.branch.name,
      sourceCommit: p.source.commit?.hash ?? "",
      changedFiles: await changedFiles(repo, p.id),
    });
  }
  return out;
}

/** Raw unified diff of a PR (used by generation in M2). */
export async function pullRequestDiff(repo: RepoConfig, prId: number): Promise<string> {
  return (await bbGet(`${repoPath(repo)}/pullrequests/${prId}/diff`, "text/plain")).text();
}
