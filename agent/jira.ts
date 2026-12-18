// Read-only Jira Cloud client. Never writes (comments are added in a later milestone, behind POST_TO_JIRA).
import { basicAuth, jiraConfig } from "./config.js";

export interface Ticket {
  key: string;
  id: string;
  summary: string;
  status: string;
  description: string;
  acceptanceCriteria: string;
  components: string[];
  labels: string[];
  url: string;
}

interface AdfNode {
  type?: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
}

/** Atlassian Document Format to plain text. */
export function adfToText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  const n = node as AdfNode;
  const kids = (n.content ?? []).map(adfToText);
  switch (n.type) {
    case "text":
      return n.text ?? "";
    case "hardBreak":
      return "\n";
    case "mention":
      return String(n.attrs?.text ?? "");
    case "inlineCard":
      return String(n.attrs?.url ?? "");
    case "listItem":
      return "- " + kids.join("").trim() + "\n";
    case "paragraph":
    case "heading":
      return kids.join("") + "\n";
    case "codeBlock":
      return "```\n" + kids.join("") + "\n```\n";
    case "tableRow":
      return kids.join(" | ") + "\n";
    default:
      return kids.join("");
  }
}

async function jiraGet<T>(path: string): Promise<T> {
  const c = jiraConfig();
  const res = await fetch(c.baseUrl + path, {
    headers: { Authorization: basicAuth(c.email, c.token), Accept: "application/json" },
  });
  if (!res.ok) {
    const hint = res.status === 401 ? " (check JIRA_EMAIL and JIRA_API_TOKEN)" : "";
    throw new Error(`Jira GET ${path.split("?")[0]} failed: HTTP ${res.status}${hint}`);
  }
  return (await res.json()) as T;
}

let acFieldId: string | null | undefined;
/** Finds a custom field whose name looks like "Acceptance criteria", if the site has one. */
async function acceptanceField(): Promise<string | null> {
  if (acFieldId !== undefined) return acFieldId;
  try {
    const fields = await jiraGet<{ id: string; name: string }[]>("/rest/api/3/field");
    acFieldId = fields.find((f) => /acceptance/i.test(f.name))?.id ?? null;
  } catch {
    acFieldId = null;
  }
  return acFieldId;
}

interface RawIssue {
  id: string;
  key: string;
  fields: Record<string, unknown> & {
    summary?: string;
    status?: { name?: string };
    description?: unknown;
    components?: { name: string }[];
    labels?: string[];
  };
}

function toTicket(i: RawIssue, ac: string | null): Ticket {
  return {
    key: i.key,
    id: i.id,
    summary: i.fields.summary ?? "",
    status: i.fields.status?.name ?? "",
    description: adfToText(i.fields.description).trim(),
    acceptanceCriteria: ac ? adfToText(i.fields[ac]).trim() : "",
    components: (i.fields.components ?? []).map((c) => c.name),
    labels: i.fields.labels ?? [],
    url: `${jiraConfig().baseUrl}/browse/${i.key}`,
  };
}

/** Throws unless the credentials are accepted (an unauthenticated search answers 200 with no issues). */
export async function checkAuth(): Promise<string> {
  const me = await jiraGet<{ displayName?: string }>("/rest/api/3/myself");
  return me.displayName ?? "";
}

export async function findTickets(): Promise<Ticket[]> {
  await checkAuth();
  const ac = await acceptanceField();
  const fields = ["summary", "status", "description", "components", "labels", ...(ac ? [ac] : [])];
  const out: Ticket[] = [];
  let nextPageToken: string | undefined;
  do {
    const q = new URLSearchParams({ jql: jiraConfig().jql, fields: fields.join(","), maxResults: "50" });
    if (nextPageToken) q.set("nextPageToken", nextPageToken);
    const page = await jiraGet<{ issues: RawIssue[]; nextPageToken?: string }>(`/rest/api/3/search/jql?${q}`);
    out.push(...page.issues.map((i) => toTicket(i, ac)));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  return out;
}

export async function getTicket(key: string): Promise<Ticket> {
  const ac = await acceptanceField();
  const fields = ["summary", "status", "description", "components", "labels", ...(ac ? [ac] : [])];
  const issue = await jiraGet<RawIssue>(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=${fields.join(",")}`);
  return toTicket(issue, ac);
}

export interface DevPr {
  url: string;
  title: string;
  repoName: string;
  sourceBranch: string;
}

/**
 * Jira's development information (linked PRs). Undocumented API: returns [] on any failure,
 * the caller falls back to searching Bitbucket by branch name.
 */
export async function linkedPullRequests(issueId: string): Promise<DevPr[]> {
  try {
    const d = await jiraGet<{
      detail?: { pullRequests?: { url: string; name: string; source?: { branch?: string; url?: string }; repositoryName?: string }[] }[];
    }>(`/rest/dev-status/latest/issue/detail?issueId=${issueId}&applicationType=bitbucket&dataType=pullrequest`);
    return (d.detail ?? []).flatMap((x) => x.pullRequests ?? []).map((p) => ({
      url: p.url,
      title: p.name,
      repoName: p.repositoryName ?? "",
      sourceBranch: p.source?.branch ?? "",
    }));
  } catch {
    return [];
  }
}
