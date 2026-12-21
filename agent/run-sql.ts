// Runs T-SQL tests on the local test SQL Server, always inside BEGIN TRAN ... ROLLBACK, with a time limit.
// The runner adds the transaction itself and never trusts a script to do it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { settings, sqlConfig } from "./config.js";
import { runProc } from "./proc.js";

export interface SqlTestResult {
  testName: string;
  passed: boolean;
  detail: string;
  error: string;
  durationMs: number;
}

/** Refuses anything that is not an allowed local test server and database. */
export function assertTestEnvironment(server: string, database: string): void {
  const s = settings();
  if (!s.allowedSqlServers.some((x) => x.toLowerCase() === server.toLowerCase())) {
    throw new Error(`Refusing to run: SQL server "${server}" is not in allowedSqlServers (config/settings.json).`);
  }
  if (!s.allowedSqlDatabases.some((x) => x.toLowerCase() === database.toLowerCase())) {
    throw new Error(`Refusing to run: database "${database}" is not in allowedSqlDatabases (config/settings.json).`);
  }
}

function stripCommentsAndStrings(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\r\n]*/g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
}

/**
 * Static guard for generated tests: reads and procedure calls only. Writes are allowed only to
 * temp tables (#x) and table variables (@x). Returns the reason a script is unsafe, or null.
 * This is a first line of defence; the rolled-back transaction is the real one.
 */
export function validateSql(sql: string): string | null {
  const s = stripCommentsAndStrings(sql);
  // Dynamic SQL hides in strings. These would escape the rolled-back transaction, so they are refused there too.
  if (/\bxp_\w+|\bsp_(configure|OA\w+|addlinkedserver|addsrvrolemember)\b|\b(OPENROWSET|OPENDATASOURCE|OPENQUERY|RECONFIGURE)\b|\bCOMMIT\s+TRAN/i.test(sql.replace(/\/\*[\s\S]*?\*\/|--[^\r\n]*/g, " "))) {
    return "uses a forbidden statement (also checked inside strings)";
  }
  if (/^\s*GO\s*$/im.test(s)) return "contains GO (batch separator); a test must be one batch";
  if (/\b(COMMIT|ROLLBACK)\b/i.test(s)) return "contains COMMIT/ROLLBACK; the runner controls the transaction";
  if (/\b(BEGIN|SAVE)\s+TRAN(SACTION)?\b/i.test(s)) return "contains its own transaction; the runner adds it";
  if (/^\s*USE\s+/im.test(s)) return "contains USE; the runner picks the database";
  if (/\b(xp_cmdshell|OPENROWSET|OPENDATASOURCE|OPENQUERY|sp_configure|sp_addlinkedserver|sp_OACreate|BULK\s+INSERT|BACKUP|RESTORE|SHUTDOWN|RECONFIGURE|DBCC|GRANT|REVOKE|DENY)\b/i.test(s)) {
    return "uses a forbidden statement";
  }
  const write = /\b(INSERT(?:\s+INTO)?|UPDATE|DELETE(?:\s+FROM)?|MERGE(?:\s+INTO)?|TRUNCATE\s+TABLE|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|CREATE\s+TABLE|ALTER\s+TABLE)\s+([^\s(;,]+)/gi;
  for (const m of s.matchAll(write)) {
    const target = (m[2] ?? "").replace(/^\[/, "");
    if (!target.startsWith("#") && !target.startsWith("@")) return `writes to "${m[2]}" (only #temp tables and @table variables may be changed)`;
  }
  if (/\b(CREATE|ALTER|DROP)\s+(?!TABLE\b)(PROC|PROCEDURE|VIEW|FUNCTION|INDEX|TRIGGER|DATABASE|SCHEMA|LOGIN|USER|TYPE|SEQUENCE)\b/i.test(s)) {
    return "creates, alters or drops a database object";
  }
  for (const m of s.matchAll(/\bINTO\s+([^\s(;,]+)/gi)) {
    const t = m[1] ?? "";
    if (!t.startsWith("#") && !t.startsWith("@")) return `SELECT ... INTO ${t} (only #temp tables allowed)`;
  }
  return null;
}

/**
 * Login arguments for sqlcmd. A SQL login always uses an encrypted connection (-N; -C accepts the test server's
 * self-signed certificate). The password goes through the environment, never on the command line.
 */
export function sqlLogin(cfg: { user: string; password: string }): { args: string[]; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of ["SQL_PASSWORD", "SQLCMDPASSWORD", "JIRA_API_TOKEN", "BITBUCKET_TOKEN", "TEST_SITE_PASSWORD"]) delete env[k];
  if (!cfg.user && !cfg.password) return { args: ["-E"], env };
  if (!cfg.user || !cfg.password) throw new Error("SQL_USER and SQL_PASSWORD must both be filled in .env (or both be empty for the Windows login).");
  return { args: ["-U", cfg.user, "-N", "-C"], env: { ...env, SQLCMDPASSWORD: cfg.password } };
}

function sqlcmdArgs(server: string, login: string[], database: string, file: string, timeoutSeconds: number): string[] {
  // -b: non-zero exit on error. -y 0: no truncation of long values. -f: UTF-8 in and out. -t: query timeout.
  // -I: QUOTED_IDENTIFIER ON (sqlcmd's default is OFF, which indexed views and many procedures reject).
  return ["-S", server, ...login, "-d", database, "-i", file, "-b", "-I", "-y", "0", "-s", "\t", "-f", "65001", "-t", String(timeoutSeconds)];
}

function connectionHint(text: string): string {
  if (/login failed/i.test(text)) return `SQL Server refused the login: check SQL_USER and SQL_PASSWORD in .env. Details: ${text.trim().split("\n").slice(0, 2).join(" ")}`;
  if (!/^(localhost|\.|\(local\)|127\.0\.0\.1)/i.test(sqlConfig().server) && /login timeout|could not open a connection|server was not found|network-related|Named Pipes|TCP Provider/i.test(text)) {
    return `Cannot connect to SQL Server ${sqlConfig().server}. Details: ${text.trim().split("\n")[0]}`;
  }
  if (/login timeout|could not open a connection|server was not found|network-related|Named Pipes|TCP Provider/i.test(text)) {
    return `Cannot connect to SQL Server. Is the instance running? In PowerShell: Get-Service *SQL* ; Start-Service 'MSSQL$SQL2016'. Details: ${text.trim().split("\n")[0]}`;
  }
  return text.trim();
}

/**
 * Parses the result row (TestName, Passed, Detail). With `-y 0` sqlcmd prints no header, so the row is the
 * last line of the form "name TAB 0|1 TAB detail".
 */
export function parseResultRow(output: string): { testName: string; passed: boolean; detail: string } | null {
  const lines = output.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^(.*?)\t\s*([01])\s*\t(.*)$/.exec(lines[i] ?? "");
    if (m) return { testName: (m[1] ?? "").trim(), passed: m[2] === "1", detail: (m[3] ?? "").trim() };
  }
  return null;
}

export async function runSqlTest(testFile: string, scratchFile: string, database = sqlConfig().database): Promise<SqlTestResult> {
  const cfg = sqlConfig();
  assertTestEnvironment(cfg.server, database);
  const started = Date.now();
  const sql = readFileSync(testFile, "utf8");
  const unsafe = validateSql(sql);
  if (unsafe) return { testName: "", passed: false, detail: "", error: `Blocked, not run: ${unsafe}`, durationMs: 0 };

  const wrapped = `SET NOCOUNT ON;\nSET XACT_ABORT ON;\nSET LOCK_TIMEOUT 30000;\nBEGIN TRAN;\n${sql}\n;\nROLLBACK;\n`;
  mkdirSync(dirname(scratchFile), { recursive: true });
  writeFileSync(scratchFile, "﻿" + wrapped, "utf8");

  const login = sqlLogin(cfg);
  const r = await runProc("sqlcmd", sqlcmdArgs(cfg.server, login.args, database, scratchFile, cfg.timeoutSeconds), { env: login.env, timeoutMs: (cfg.timeoutSeconds + 15) * 1000 });
  const durationMs = Date.now() - started;
  if (r.timedOut) return { testName: "", passed: false, detail: "", error: `Timed out after ${cfg.timeoutSeconds}s (transaction rolled back)`, durationMs };
  if (/^Timeout expired/m.test(r.stdout)) return { testName: "", passed: false, detail: "", error: `Timed out after ${cfg.timeoutSeconds}s (transaction rolled back)`, durationMs };
  const row = parseResultRow(r.stdout);
  if (r.code !== 0) {
    // "Msg 208, Level 16 ..." is followed by the readable message on the next line.
    const lines = (r.stdout + "\n" + r.stderr).split(/\r?\n/);
    const msgs = lines.flatMap((l, i) => (/^Msg \d+/.test(l.trim()) ? [l.replace(/, Server .*?,/, ","), lines[i + 1] ?? ""] : /^Sqlcmd:/.test(l.trim()) ? [l] : []));
    return { testName: row?.testName ?? "", passed: false, detail: row?.detail ?? "", error: connectionHint(msgs.join("\n") || r.stderr || r.stdout), durationMs };
  }
  if (!row) return { testName: "", passed: false, detail: "", error: "The test did not return a result row (TestName, Passed, Detail).", durationMs };
  return { ...row, error: "", durationMs };
}

/** Total rows in all user tables of a database, to show that a run changed no data. */
export async function totalRows(database = sqlConfig().database): Promise<number> {
  const cfg = sqlConfig();
  assertTestEnvironment(cfg.server, database);
  const login = sqlLogin(cfg);
  const q = "SET NOCOUNT ON; SELECT SUM(CAST(row_count AS bigint)) FROM sys.dm_db_partition_stats WHERE index_id IN (0,1) AND OBJECTPROPERTY(object_id,'IsUserTable') = 1";
  const r = await runProc("sqlcmd", ["-S", cfg.server, ...login.args, "-d", database, "-h", "-1", "-W", "-b", "-Q", q], { env: login.env, timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(connectionHint(r.stdout || r.stderr));
  return Number(r.stdout.trim().split(/\s+/)[0]);
}
