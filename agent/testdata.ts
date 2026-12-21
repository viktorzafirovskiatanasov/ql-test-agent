// Read-only snapshot of the test database for the prompt: real plants, processes, assemblies, a period with data,
// and whether the changed procedures exist there (so Claude does not invent parameter values).
import { sqlConfig } from "./config.js";
import { runProc } from "./proc.js";
import { sqlLogin, assertTestEnvironment } from "./run-sql.js";

async function query(database: string, sql: string): Promise<string> {
  const cfg = sqlConfig();
  assertTestEnvironment(cfg.server, database);
  const login = sqlLogin(cfg);
  const r = await runProc("sqlcmd", ["-S", cfg.server, ...login.args, "-d", database, "-h", "-1", "-W", "-s", "|", "-b", "-Q", `SET NOCOUNT ON; ${sql}`], { env: login.env, timeoutMs: 60_000 });
  if (r.code !== 0) return `(query failed: ${(r.stdout || r.stderr).trim().split("\n")[0]})`;
  return r.stdout.trim();
}

const cols = (db: string, table: string) =>
  query(db, `SELECT STUFF((SELECT ',' + COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='${table}' ORDER BY ORDINAL_POSITION FOR XML PATH('')),1,1,'')`);

/** Procedure names from changed file paths: the file name without extension. */
export function procedureNames(changedFiles: string[]): string[] {
  const names = changedFiles
    .filter((f) => f.toLowerCase().endsWith(".sql"))
    .map((f) => (f.split("/").pop() ?? "").replace(/\.sql$/i, ""))
    .filter((n) => /^[A-Za-z0-9_]+$/.test(n));
  return [...new Set(names)];
}

export async function testDataSnapshot(database: string, changedFiles: string[]): Promise<string> {
  const out: string[] = [`## Test database \`${database}\` on ${sqlConfig().server} (SQL Server 2016: no STRING_AGG, TRIM, CONCAT_WS)`];

  // Always connected to the allowed test database; shared tables are read with a cross-database name.
  for (const [db, table, top] of [
    [database, "Processes", 8],
    [database, "Assemblies", 8],
    [database, "ATEs", 5],
    ["QLGDB", "Plants", 8],
  ] as const) {
    const qualified = db === database ? `[${table}]` : `[${db}].dbo.[${table}]`;
    const c = await query(database, `SELECT STUFF((SELECT ',' + COLUMN_NAME FROM [${db}].INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='${table}' ORDER BY ORDINAL_POSITION FOR XML PATH('')),1,1,'')`);
    const wide = c.split(",").slice(0, 7).map((x) => `[${x}]`).join(",");
    out.push(`\n### ${db}.dbo.${table}\nColumns: ${c}\n\`\`\`\n${await query(database, `SELECT TOP ${top} ${wide} FROM ${qualified} ORDER BY 1 DESC`)}\n\`\`\``);
  }

  const c = await cols(database, "TestSessions");
  out.push(`\n### ${database}.dbo.TestSessions\nColumns: ${c}`);
  out.push(
    "Period with data (min, max, rows, rows in the 30 days before max):\n```\n" +
      (await query(
        database,
        "SELECT CONVERT(varchar(19),a.mn,120), CONVERT(varchar(19),a.mx,120), a.n, (SELECT COUNT(*) FROM TestSessions WHERE Date_Time >= DATEADD(day,-30,a.mx)) FROM (SELECT MIN(Date_Time) mn, MAX(Date_Time) mx, COUNT(*) n FROM TestSessions) a",
      )) +
      "\n```\nA test that needs data should use a period inside this range, not the current date.",
  );

  const procs = procedureNames(changedFiles);
  if (procs.length) {
    const defs = procs.slice(0, 30).map((p) => `ISNULL(OBJECT_DEFINITION(OBJECT_ID('dbo.${p}')),'')`).join("+");
    const tables = (await query(database, `DECLARE @d nvarchar(max)=${defs}; SELECT TOP 5 t.name FROM sys.tables t JOIN sys.columns c ON c.object_id=t.object_id AND c.name='Day' WHERE t.name LIKE 'OLAP[_]%' AND @d LIKE '%'+REPLACE(t.name,'_','[_]')+'%' ORDER BY t.name`)).split(/\r?\n/).filter((t) => /^OLAP_\w+$/.test(t));
    for (const t of tables) {
      out.push(`\n### ${database}.dbo.${t}\nColumns: ${await cols(database, t)}\nNewest months (month | rows):\n\`\`\`\n${await query(database, `SELECT TOP 8 CONVERT(char(7),[Day],120), COUNT(*) FROM dbo.[${t}] GROUP BY CONVERT(char(7),[Day],120) ORDER BY 1 DESC`)}\n\`\`\``);
    }
  }
  if (procs.length) {
    out.push("\n### Changed procedures in the test database");
    for (const p of procs.slice(0, 30)) {
      const exists = await query(database, `SELECT CASE WHEN OBJECT_ID('dbo.${p}','P') IS NOT NULL THEN 'exists' ELSE 'MISSING' END`);
      const params = exists === "exists" ? await query(database, `SELECT STUFF((SELECT ', ' + name + ' ' + TYPE_NAME(user_type_id) FROM sys.parameters WHERE object_id=OBJECT_ID('dbo.${p}') ORDER BY parameter_id FOR XML PATH('')),1,2,'')`) : "";
      out.push(`- \`${p}\`: ${exists}${params ? ` (${params})` : ""}`);
    }
  }
  return out.join("\n");
}
