// Finds tickets and their PRs and stores them. Read only towards Jira and Bitbucket.
import { existsSync, readFileSync } from "node:fs";
import { findPullRequests, type PullRequest } from "./bitbucket.js";
import { classifyChange, type ChangeType } from "./classify.js";
import { redact, repos } from "./config.js";
import { findTickets, getTicket as jiraGetTicket } from "./jira.js";
import { getTicket, listTickets, savePr, saveTicket, setTicketStatus, type StoredTicket } from "./store.js";

const LOCAL_FILE = "config/tickets.local.json";

/**
 * Tickets typed in by hand (config/tickets.local.json). Used when Jira cannot be reached,
 * and to add a ticket that is not in the JQL.
 */
function localTickets(): StoredTicket[] {
  if (!existsSync(LOCAL_FILE)) return [];
  const raw = JSON.parse(readFileSync(LOCAL_FILE, "utf8")) as { tickets?: Partial<StoredTicket>[] };
  return (raw.tickets ?? [])
    .filter((t) => t.key)
    .map((t) => ({
      key: t.key as string,
      summary: t.summary ?? "",
      status: t.status ?? "Deploy to testing",
      description: t.description ?? "",
      acceptanceCriteria: t.acceptanceCriteria ?? "",
      components: t.components ?? [],
      labels: t.labels ?? [],
      url: t.url ?? "",
      source: "local" as const,
    }));
}

export const syncState: { jiraError: string | null; lastSync: string | null; syncing: boolean } = { jiraError: null, lastSync: null, syncing: false };

function fromPr(key: string, prs: PullRequest[]): StoredTicket {
  const first = prs[0];
  return {
    key,
    summary: (first?.title ?? key).replace(new RegExp(`^${key}[\\s:—-]*`, "i"), "").trim() || key,
    status: "(Jira not reachable)",
    description: first?.description ?? "",
    acceptanceCriteria: "",
    components: [],
    labels: [],
    url: "",
    source: "local",
  };
}

async function prsFor(key: string): Promise<PullRequest[]> {
  const out: PullRequest[] = [];
  for (const repo of repos()) out.push(...(await findPullRequests(repo, key)));
  return out;
}

async function store(t: StoredTicket, prs: PullRequest[]): Promise<void> {
  const types = prs.length ? classifyChange(prs.flatMap((p) => p.changedFiles.map((path) => ({ path, repoType: p.repo.type })))) : [];
  saveTicket(t, types);
  for (const p of prs) {
    savePr({
      ticketKey: t.key,
      repoSlug: p.repo.slug,
      repoType: p.repo.type,
      prId: p.id,
      title: p.title,
      description: p.description,
      state: p.state,
      url: p.url,
      sourceBranch: p.sourceBranch,
      destBranch: p.destinationBranch,
      commit: p.sourceCommit,
      files: p.changedFiles,
    });
  }
}

/** Refresh the ticket list from Jira (JQL) plus local tickets plus any extra keys. */
export async function syncTickets(extraKeys: string[] = []): Promise<{ count: number; jiraError: string | null }> {
  syncState.syncing = true;
  try {
    const found = new Map<string, StoredTicket>();
    let jiraError: string | null = null;
    try {
      for (const t of await findTickets()) found.set(t.key, { ...t, acceptanceCriteria: t.acceptanceCriteria, source: "jira" });
    } catch (e) {
      jiraError = redact((e as Error).message);
    }
    for (const t of localTickets()) if (!found.has(t.key)) found.set(t.key, t);
    for (const k of extraKeys) {
      if (found.has(k)) continue;
      try {
        found.set(k, { ...(await jiraGetTicket(k)), source: "jira" });
      } catch {
        // resolved from its PRs below
      }
    }
    const wanted = new Set([...found.keys(), ...extraKeys]);
    for (const key of wanted) {
      const prs = await prsFor(key);
      // Keep what Jira told us earlier: the pull request text must not replace it when Jira is down.
      const known = getTicket(key);
      await store(found.get(key) ?? (known?.source === "jira" ? known : fromPr(key, prs)), prs);
    }
    // Tickets stored earlier that the JQL no longer returns: they moved on, so refresh their status.
    if (!jiraError) {
      for (const t of listTickets()) {
        if (wanted.has(t.key)) continue;
        try {
          const j = await jiraGetTicket(t.key);
          if (t.source === "jira") setTicketStatus(t.key, j.status);
          else saveTicket({ ...j, source: "jira" }, t.changeTypes as ChangeType[]);
        } catch {
          // not in Jira, or not visible: keep the stored ticket
        }
      }
    }
    syncState.jiraError = jiraError;
    syncState.lastSync = new Date().toISOString();
    return { count: wanted.size, jiraError };
  } finally {
    syncState.syncing = false;
  }
}
