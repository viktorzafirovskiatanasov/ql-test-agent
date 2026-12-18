// Runs the stored tests of a ticket and stores the results.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { sqlConfig } from "./config.js";
import { ticketOutputDir } from "./generate.js";
import { runSqlTest, totalRows } from "./run-sql.js";
import { runWebTest } from "./run-web.js";
import { finishRun, getTest, getTests, saveResult, startRun } from "./store.js";

export interface RunSummary {
  runId: number;
  total: number;
  passed: number;
  failed: number;
  rowsBefore: number | null;
  rowsAfter: number | null;
  dataUnchanged: boolean | null;
}

const busy = new Set<string>();

export async function runTicketTests(key: string, opts: { testIds?: string[]; triggeredBy?: string } = {}): Promise<RunSummary> {
  if (busy.has(key)) throw new Error("a run is already in progress for this ticket");
  busy.add(key);
  try {
    let tests = getTests(key);
    if (opts.testIds?.length) tests = tests.filter((t) => opts.testIds?.includes(t.id));
    if (tests.length === 0) throw new Error(`no tests for ${key}: generate them first`);

    const db = sqlConfig().database;
    const runId = startRun(key, opts.triggeredBy ?? "cli", db);
    const outDir = ticketOutputDir(key);
    const scratch = resolve(outDir, "_run", String(runId));
    mkdirSync(scratch, { recursive: true });

    const hasSql = tests.some((t) => t.type === "sql");
    const rowsBefore = hasSql ? await totalRows(db).catch(() => null) : null;

    let passed = 0;
    for (const t of tests) {
      const stem = t.id.split("/")[1] ?? t.id;
      const file = resolve(outDir, t.file);
      try {
        if (t.type === "sql") {
          const r = await runSqlTest(file, resolve(scratch, `${stem}.wrapped.sql`), db);
          saveResult(runId, t.id, r.passed && !r.error, r.detail, r.error, r.durationMs);
          if (r.passed && !r.error) passed++;
        } else {
          const r = await runWebTest(file, resolve(scratch, "shots", stem));
          saveResult(runId, t.id, r.passed, r.detail, r.error, r.durationMs, r.screenshot);
          if (r.passed) passed++;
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
      failed: tests.length - passed,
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
