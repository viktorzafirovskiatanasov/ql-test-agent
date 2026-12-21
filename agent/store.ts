// SQLite store: tickets, PRs, tests, generations, runs, results. One file, enough for a demo.
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { ChangeType } from "./classify.js";

mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/agent.sqlite");
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS tickets (
  key TEXT PRIMARY KEY, summary TEXT, status TEXT, description TEXT, acceptance TEXT,
  components TEXT, labels TEXT, url TEXT, source TEXT, change_types TEXT, synced_at TEXT
);
CREATE TABLE IF NOT EXISTS prs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_key TEXT, repo_slug TEXT, repo_type TEXT, pr_id INTEGER,
  title TEXT, description TEXT, state TEXT, url TEXT, source_branch TEXT, dest_branch TEXT,
  commit_hash TEXT, files TEXT, UNIQUE (ticket_key, repo_slug, pr_id)
);
CREATE TABLE IF NOT EXISTS tests (
  id TEXT PRIMARY KEY, ticket_key TEXT, type TEXT, title TEXT, why TEXT, file TEXT, expects TEXT, generated_at TEXT
);
CREATE TABLE IF NOT EXISTS generations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_key TEXT, commits TEXT, started_at TEXT, finished_at TEXT,
  status TEXT, exit_code INTEGER, error TEXT, test_count INTEGER
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_key TEXT, started_at TEXT, finished_at TEXT, triggered_by TEXT, database_name TEXT
);
CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER, test_id TEXT, passed INTEGER, detail TEXT, error TEXT,
  duration_ms INTEGER, screenshot TEXT
);
`);

if (!(db.prepare("PRAGMA table_info(generations)").all() as { name: string }[]).some((c) => c.name === "pid")) db.exec("ALTER TABLE generations ADD COLUMN pid INTEGER");

export type Row = Record<string, unknown>;
const now = () => new Date().toISOString();

function all(sql: string, ...p: (string | number | null)[]): Row[] {
  return db.prepare(sql).all(...p) as Row[];
}
function one(sql: string, ...p: (string | number | null)[]): Row | undefined {
  return db.prepare(sql).get(...p) as Row | undefined;
}
function run(sql: string, ...p: (string | number | null)[]) {
  return db.prepare(sql).run(...p);
}

export interface StoredTicket {
  key: string;
  summary: string;
  status: string;
  description: string;
  acceptanceCriteria: string;
  components: string[];
  labels: string[];
  url: string;
  source: "jira" | "local";
}

export function saveTicket(t: StoredTicket, changeTypes: ChangeType[]): void {
  run(
    `INSERT INTO tickets (key, summary, status, description, acceptance, components, labels, url, source, change_types, synced_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(key) DO UPDATE SET summary=excluded.summary, status=excluded.status, description=excluded.description,
       acceptance=excluded.acceptance, components=excluded.components, labels=excluded.labels, url=excluded.url,
       source=excluded.source, change_types=excluded.change_types, synced_at=excluded.synced_at`,
    t.key, t.summary, t.status, t.description, t.acceptanceCriteria, JSON.stringify(t.components), JSON.stringify(t.labels),
    t.url, t.source, JSON.stringify(changeTypes), now(),
  );
}

export function setTicketStatus(key: string, status: string): void {
  run("UPDATE tickets SET status = ? WHERE key = ?", status, key);
}

export interface StoredPr {
  ticketKey: string;
  repoSlug: string;
  repoType: string;
  prId: number;
  title: string;
  description: string;
  state: string;
  url: string;
  sourceBranch: string;
  destBranch: string;
  commit: string;
  files: string[];
}

export function savePr(p: StoredPr): void {
  run(
    `INSERT INTO prs (ticket_key, repo_slug, repo_type, pr_id, title, description, state, url, source_branch, dest_branch, commit_hash, files)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(ticket_key, repo_slug, pr_id) DO UPDATE SET title=excluded.title, description=excluded.description, state=excluded.state,
       url=excluded.url, source_branch=excluded.source_branch, dest_branch=excluded.dest_branch, commit_hash=excluded.commit_hash, files=excluded.files`,
    p.ticketKey, p.repoSlug, p.repoType, p.prId, p.title, p.description, p.state, p.url, p.sourceBranch, p.destBranch, p.commit, JSON.stringify(p.files),
  );
}

export function getPrs(ticketKey: string): StoredPr[] {
  return all("SELECT * FROM prs WHERE ticket_key = ? ORDER BY id", ticketKey).map((r) => ({
    ticketKey: String(r.ticket_key),
    repoSlug: String(r.repo_slug),
    repoType: String(r.repo_type),
    prId: Number(r.pr_id),
    title: String(r.title),
    description: String(r.description ?? ""),
    state: String(r.state),
    url: String(r.url),
    sourceBranch: String(r.source_branch),
    destBranch: String(r.dest_branch),
    commit: String(r.commit_hash),
    files: JSON.parse(String(r.files)) as string[],
  }));
}

export function getTicket(key: string): StoredTicket | undefined {
  const r = one("SELECT * FROM tickets WHERE key = ?", key);
  return r && rowToTicket(r);
}

function rowToTicket(r: Row): StoredTicket {
  return {
    key: String(r.key),
    summary: String(r.summary ?? ""),
    status: String(r.status ?? ""),
    description: String(r.description ?? ""),
    acceptanceCriteria: String(r.acceptance ?? ""),
    components: JSON.parse(String(r.components ?? "[]")) as string[],
    labels: JSON.parse(String(r.labels ?? "[]")) as string[],
    url: String(r.url ?? ""),
    source: r.source === "local" ? "local" : "jira",
  };
}

/** Ticket list with PR count, test count and last result for the app. */
export function listTickets() {
  return all("SELECT * FROM tickets ORDER BY key").map((r) => {
    const key = String(r.key);
    const tests = Number(one("SELECT COUNT(*) AS n FROM tests WHERE ticket_key = ?", key)?.n ?? 0);
    return {
      ...rowToTicket(r),
      changeTypes: JSON.parse(String(r.change_types ?? "[]")) as string[],
      prCount: Number(one("SELECT COUNT(*) AS n FROM prs WHERE ticket_key = ?", key)?.n ?? 0),
      testCount: tests,
      lastResult: lastResult(key, tests),
    };
  });
}

export type Verdict = "green" | "red" | "inconclusive" | "not run";

/** From the latest result of each test. passed is 1, 0, or null for inconclusive. */
export function lastResult(ticketKey: string, testCount?: number): Verdict {
  const rows = all(
    `SELECT r.passed FROM results r JOIN tests t ON t.id = r.test_id
     WHERE t.ticket_key = ? AND r.id = (SELECT MAX(id) FROM results WHERE test_id = r.test_id)`,
    ticketKey,
  );
  const total = testCount ?? Number(one("SELECT COUNT(*) AS n FROM tests WHERE ticket_key = ?", ticketKey)?.n ?? 0);
  if (rows.length === 0 || total === 0) return "not run";
  if (rows.some((x) => x.passed === 0)) return "red";
  if (rows.length < total) return "not run";
  return rows.every((x) => x.passed === 1) ? "green" : "inconclusive";
}

export interface StoredTest {
  id: string;
  ticketKey: string;
  type: "sql" | "playwright";
  title: string;
  why: string;
  file: string;
  expects: string;
}

export function replaceTests(ticketKey: string, tests: StoredTest[]): void {
  const ids = all("SELECT id FROM tests WHERE ticket_key = ?", ticketKey).map((r) => String(r.id));
  for (const id of ids) {
    run("DELETE FROM results WHERE test_id = ?", id);
    run("DELETE FROM tests WHERE id = ?", id);
  }
  for (const t of tests) {
    run("INSERT INTO tests (id, ticket_key, type, title, why, file, expects, generated_at) VALUES (?,?,?,?,?,?,?,?)", t.id, t.ticketKey, t.type, t.title, t.why, t.file, t.expects, now());
  }
}

export function getTests(ticketKey: string): (StoredTest & { latest: Row | null })[] {
  return all("SELECT * FROM tests WHERE ticket_key = ? ORDER BY id", ticketKey).map((r) => ({
    id: String(r.id),
    ticketKey,
    type: r.type as "sql" | "playwright",
    title: String(r.title),
    why: String(r.why),
    file: String(r.file),
    expects: String(r.expects ?? ""),
    latest: one("SELECT * FROM results WHERE test_id = ? ORDER BY id DESC LIMIT 1", String(r.id)) ?? null,
  }));
}

export function getTest(id: string): StoredTest | undefined {
  const r = one("SELECT * FROM tests WHERE id = ?", id);
  return r && { id: String(r.id), ticketKey: String(r.ticket_key), type: r.type as "sql" | "playwright", title: String(r.title), why: String(r.why), file: String(r.file), expects: String(r.expects ?? "") };
}

export function startGeneration(ticketKey: string, commits: string): number {
  return Number(run("INSERT INTO generations (ticket_key, commits, started_at, status, pid) VALUES (?,?,?, 'running', ?)", ticketKey, commits, now(), process.pid).lastInsertRowid);
}
export function finishGeneration(id: number, status: "ok" | "failed", exitCode: number | null, error: string | null, testCount: number): void {
  run("UPDATE generations SET finished_at=?, status=?, exit_code=?, error=?, test_count=? WHERE id=?", now(), status, exitCode, error, testCount, id);
}
export function lastGeneration(ticketKey: string): Row | undefined {
  return one("SELECT * FROM generations WHERE ticket_key = ? ORDER BY id DESC LIMIT 1", ticketKey);
}
/** How often generation failed for exactly these commits. */
export function failedGenerations(ticketKey: string, commits: string): number {
  return Number(one("SELECT COUNT(*) AS n FROM generations WHERE ticket_key = ? AND commits = ? AND status = 'failed'", ticketKey, commits)?.n ?? 0);
}
export function lastOkGeneration(ticketKey: string): Row | undefined {
  return one("SELECT * FROM generations WHERE ticket_key = ? AND status = 'ok' ORDER BY id DESC LIMIT 1", ticketKey);
}

export function startRun(ticketKey: string, triggeredBy: string, databaseName: string): number {
  return Number(run("INSERT INTO runs (ticket_key, started_at, triggered_by, database_name) VALUES (?,?,?,?)", ticketKey, now(), triggeredBy, databaseName).lastInsertRowid);
}
export function finishRun(id: number): void {
  run("UPDATE runs SET finished_at = ? WHERE id = ?", now(), id);
}
export function saveResult(runId: number, testId: string, passed: boolean | null, detail: string, error: string, durationMs: number, screenshot = ""): void {
  run("INSERT INTO results (run_id, test_id, passed, detail, error, duration_ms, screenshot) VALUES (?,?,?,?,?,?,?)", runId, testId, passed === null ? null : passed ? 1 : 0, detail, error, durationMs, screenshot);
}

export function runHistory(ticketKey: string): Row[] {
  const runs = all("SELECT * FROM runs WHERE ticket_key = ? ORDER BY id DESC LIMIT 20", ticketKey);
  return runs.map((r) => ({
    ...r,
    results: all("SELECT r.*, t.title, t.type FROM results r LEFT JOIN tests t ON t.id = r.test_id WHERE r.run_id = ? ORDER BY r.id", Number(r.id)),
  }));
}

/** Demo reset: forget everything the agent produced (not the clones). */
export function resetAll(): void {
  for (const t of ["results", "runs", "tests", "generations", "prs", "tickets"]) run(`DELETE FROM ${t}`);
}
