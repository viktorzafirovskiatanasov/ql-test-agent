// Runs the stored tests of a ticket and stores the results.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { sqlConfig } from "./config.js";
import { assertDeployed } from "./deploy.js";
import { ticketOutputDir } from "./generate.js";
import { runSqlTest, totalRows } from "./run-sql.js";
import { runWebTest } from "./run-web.js";
import { finishRun, getTest, getTests, saveResult, startRun } from "./store.js";

export interface RunSummary {
  runId: number;
  total: number;
  passed: number;
  failed: number;
  inconclusive: number;
  rowsBefore: number | null;
  rowsAfter: number | null;
  dataUnchanged: boolean | null;
}

const busy = new Set<string>();

/**
 * A test that could not check anything (no data, wrong kind of test user) is neither a pass nor a bug.
 * Tests say so by starting their message with INCONCLUSIVE (older ones: "NOT VERIFIED").
 */
export function verdict(passed: boolean, detail: string, error: string): boolean | null {
  if (passed) return true;
  const word = /^\s*(?:\w*Error(?: \[\w+\])?:\s*)?(INCONCLUSIVE|NOT VERIFIED)\b/i;
  return word.test(error) || (!error && word.test(detail)) ? null : false;
}

export async function runTicketTests(key: string, opts: { testIds?: string[]; triggeredBy?: string } = {}): Promise<RunSummary> {
  if (busy.has(key)) throw new Error("a run is already in progress for this ticket");
  busy.add(key);
  try {
    let tests = getTests(key);
    if (opts.testIds?.length) tests = tests.filter((t) => opts.testIds?.includes(t.id));
    if (tests.length === 0) throw new Error(`no tests for ${key}: generate them first`);
    await assertDeployed(key);

    const db = sqlConfig().database;
    const runId = startRun(key, opts.triggeredBy ?? "cli", db);
    const outDir = ticketOutputDir(key);
    const scratch = resolve(outDir, "_run", String(runId));
    mkdirSync(scratch, { recursive: true });

    const hasSql = tests.some((t) => t.type === "sql");
    const rowsBefore = hasSql ? await totalRows(db).catch(() => null) : null;

    let passed = 0;
    let inconclusive = 0;
    const save = (id: string, ok: boolean, detail: string, error: string, ms: number, shot = "") => {
      const v = verdict(ok, detail, error);
      saveResult(runId, id, v, detail, error, ms, shot);
      if (v) passed++;
      if (v === null) inconclusive++;
    };
    for (const t of tests) {
      const stem = t.id.split("/")[1] ?? t.id;
      const file = resolve(outDir, t.file);
      try {
        if (t.type === "sql") {
          const r = await runSqlTest(file, resolve(scratch, `${stem}.wrapped.sql`), db);
          save(t.id, r.passed && !r.error, r.detail, r.error, r.durationMs);
        } else {
          const r = await runWebTest(file, resolve(scratch, "shots", stem));
          save(t.id, r.passed, r.detail, r.error, r.durationMs, r.screenshot);
        }
      } catch (e) {
        // Configuration problems (server not allowed, site not set, SQL Server down) become a readable failure.
        saveResult(runId, t.id, false, "", (e as Error).message, 0);
      }
    }

    const rowsAfter = hasSql ? await totalRows(db).catch(() => null) : null;
    finishRun(runId);
    const summary: RunSummary = {
      runId,
      total: tests.length,
      passed,
      failed: tests.length - passed - inconclusive,
      inconclusive,
      rowsBefore,
      rowsAfter,
      dataUnchanged: rowsBefore === null || rowsAfter === null ? null : rowsBefore === rowsAfter,
    };
    writeFileSync(resolve(scratch, "summary.json"), JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    busy.delete(key);
  }
}

export function testById(id: string) {
  return getTest(id);
}
