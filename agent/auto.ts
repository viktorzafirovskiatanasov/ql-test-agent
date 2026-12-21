// Automatic generation: while the API runs, look at Jira every few minutes and write tests and manual steps for
// tickets that wait for deployment. One ticket at a time. It never runs a test.
import { redact, settings } from "./config.js";
import { isWaiting } from "./deploy.js";
import { commitsOf, usablePrs } from "./generate.js";
import { failedGenerations, getPrs, getTests, lastGeneration, lastOkGeneration, listTickets } from "./store.js";
import { syncState, syncTickets } from "./sync.js";

const MAX_FAILED_TRIES = 2;
const STALE_RUNNING_MS = 60 * 60_000;

export const autoState: { enabled: boolean; minutes: number; lastCheck: string | null; message: string } = {
  enabled: false,
  minutes: 10,
  lastCheck: null,
  message: "not started",
};

/** A closed app leaves its generation as "running": it counts only while that process still exists. */
function stillRunning(row: Record<string, unknown> | undefined): boolean {
  if (row?.status !== "running" || Date.now() - Date.parse(String(row.started_at)) > STALE_RUNNING_MS) return false;
  if (!row.pid) return true;
  try {
    process.kill(Number(row.pid), 0); // signal 0 only asks whether the process exists
    return true;
  } catch {
    return false;
  }
}

export interface AutoFacts {
  waiting: boolean;
  hasUsableChange: boolean;
  testCount: number;
  commits: string;
  lastOkCommits: string | null;
  failedTries: number;
  inProgress: boolean;
}

/** Write tests when there are none or the pull request changed; give up after a few failures on the same commits. */
export function needsGeneration(f: AutoFacts): boolean {
  if (!f.waiting || !f.hasUsableChange || f.inProgress || f.failedTries >= MAX_FAILED_TRIES) return false;
  return f.testCount === 0 || f.lastOkCommits !== f.commits;
}

export function factsFor(key: string, status: string): AutoFacts {
  const prs = usablePrs(getPrs(key));
  const commits = commitsOf(prs);
  const last = lastGeneration(key);
  const ok = lastOkGeneration(key);
  return {
    waiting: isWaiting(status),
    hasUsableChange: prs.some((p) => ["db", "dashboards", "website"].includes(p.repoType) && p.files.length > 0),
    testCount: getTests(key).length,
    commits,
    lastOkCommits: ok ? String(ok.commits) : null,
    failedTries: failedGenerations(key, commits),
    // Also true when another process (a second API, the command line) is busy with this ticket.
    inProgress: stillRunning(last),
  };
}

/** `generate` starts the work as a normal job, so the app shows it, and resolves when it is finished. */
export function startAuto(generate: (key: string) => Promise<void>): void {
  const s = settings();
  autoState.enabled = s.autoGenerate ?? false;
  autoState.minutes = Math.max(1, s.checkJiraMinutes ?? 10);
  if (!autoState.enabled) {
    autoState.message = "off (settings.json autoGenerate)";
    return;
  }
  let busy = false;
  const tick = async () => {
    if (busy || syncState.syncing) return;
    busy = true;
    try {
      autoState.message = "checking Jira";
      const { jiraError } = await syncTickets();
      autoState.lastCheck = new Date().toISOString();
      if (jiraError) {
        autoState.message = `Jira cannot be reached: ${jiraError}`;
        return;
      }
      const todo = listTickets().filter((t) => needsGeneration(factsFor(t.key, t.status))).map((t) => t.key);
      for (const key of todo) {
        const t = listTickets().find((x) => x.key === key);
        if (!t || !needsGeneration(factsFor(key, t.status))) continue;
        autoState.message = `writing tests for ${key}`;
        await generate(key);
      }
      autoState.message = todo.length ? `last round: ${todo.join(", ")}` : "nothing to do";
    } catch (e) {
      autoState.message = `failed: ${redact((e as Error).message)}`;
    } finally {
      busy = false;
    }
  };
  setTimeout(tick, 5000);
  setInterval(tick, autoState.minutes * 60_000);
}
