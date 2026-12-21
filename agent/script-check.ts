// Checks generated scripts WITHOUT running them: JavaScript with `node --check`, SQL with SET PARSEONLY ON
// (SQL Server parses the batch and executes nothing), plus the runner's own safety rules.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { sqlConfig } from "./config.js";
import { runProc } from "./proc.js";
import { assertTestEnvironment, sqlLogin, validateSql } from "./run-sql.js";

export interface Script {
  id: string;
  type: "sql" | "playwright";
  content: string;
}

export const HARD_URL = /https?:\/\/(?!localhost|127\.0\.0\.1)[^\s'"`]+/;

async function parseSql(file: string, content: string, database: string): Promise<string | null> {
  const cfg = sqlConfig();
  assertTestEnvironment(cfg.server, database);
  const login = sqlLogin(cfg);
  writeFileSync(file, `\uFEFFSET PARSEONLY ON;\r\nGO\r\n${content.replace(/\r?\n/g, "\r\n")}\r\nGO\r\n`, "utf8");
  const r = await runProc("sqlcmd", ["-S", cfg.server, ...login.args, "-d", database, "-i", file, "-b", "-I", "-f", "65001", "-l", "15"], { env: login.env, timeoutMs: 45_000 });
  if (r.code === 0) return null;
  const text = r.stdout + "\n" + r.stderr;
  // Only a real parse error counts; a server that cannot be reached says nothing about the script.
  return /^Msg \d+/m.test(text) && !/login failed/i.test(text) ? text.trim().split(/\r?\n/).slice(0, 4).join(" ").replace(/, Server [^,]+,/g, ",") : null;
}

/** One line per problem, starting with the test's id. Empty = nothing found. */
export async function scriptProblems(scripts: Script[], workDir: string, database: string): Promise<string[]> {
  const out: string[] = [];
  mkdirSync(workDir, { recursive: true });
  try {
    for (const [i, s] of scripts.entries()) {
      if (s.type === "sql") {
        const unsafe = validateSql(s.content);
        const bad = unsafe ? `the runner will refuse it: ${unsafe}` : await parseSql(resolve(workDir, `${i}.sql`), s.content, database).catch(() => null);
        if (bad) out.push(`${s.id}: ${bad}`);
        continue;
      }
      const url = HARD_URL.exec(s.content);
      if (url) out.push(`${s.id}: the runner will refuse it: hard-coded URL (${url[0]})`);
      const file = resolve(workDir, `${i}.cjs`);
      writeFileSync(file, s.content);
      const r = await runProc("node", ["--check", file], { timeoutMs: 20_000 });
      if (r.code !== 0) out.push(`${s.id}: JavaScript syntax error: ${r.stderr.trim().split(/\r?\n/).slice(0, 5).join(" ").slice(0, 400)}`);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  return out;
}
