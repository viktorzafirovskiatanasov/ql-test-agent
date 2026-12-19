// Offline checks of the safety-critical pure functions. Part of `npm run check` (no network, no SQL Server, no Claude).
import assert from "node:assert/strict";
import { classifyFile } from "./classify.js";
import { capDiff } from "./generate.js";
import { adfToText } from "./jira.js";
import { parseResultRow, validateSql } from "./run-sql.js";

// SQL guard: reads and temp-table writes pass, everything else is refused.
const ok = [
  "SELECT 'a' AS TestName, 1 AS Passed, 'd' AS Detail;",
  "CREATE TABLE #t(a int); INSERT INTO #t VALUES (1); SELECT * FROM #t; DROP TABLE #t;",
  "DECLARE @x TABLE(a int); INSERT INTO @x VALUES (1); UPDATE @x SET a = 2;",
  "-- DELETE FROM dbo.Assemblies\nSELECT 'DELETE FROM dbo.Assemblies' AS TestName, 1 AS Passed, '' AS Detail;",
  "EXEC dbo.OLAP_BI_RetestedSerials '2026-01-01', '2026-02-01', '', '', '';",
  "SELECT a INTO #copy FROM dbo.Assemblies;",
];
for (const s of ok) assert.equal(validateSql(s), null, `should be allowed: ${s}`);

const bad = [
  "DELETE FROM dbo.Assemblies;",
  "UPDATE dbo.Assemblies SET Name = 'x';",
  "INSERT INTO dbo.Assemblies (Name) VALUES ('x');",
  "TRUNCATE TABLE dbo.TestSessions;",
  "DROP TABLE dbo.Assemblies;",
  "ALTER TABLE dbo.Assemblies ADD x int;",
  "CREATE PROCEDURE dbo.x AS SELECT 1;",
  "SELECT a INTO dbo.copy FROM dbo.Assemblies;",
  "COMMIT;",
  "ROLLBACK;",
  "BEGIN TRAN; SELECT 1;",
  "SELECT 1;\nGO\nSELECT 2;",
  "USE master;",
  "EXEC xp_cmdshell 'dir';",
  "MERGE dbo.Assemblies AS t USING #s AS s ON 1=1 WHEN MATCHED THEN DELETE;",
  "BACKUP DATABASE training TO DISK = 'x';",
];
for (const s of bad) assert.notEqual(validateSql(s), null, `should be refused: ${s}`);

// Result row parsing (sqlcmd -y 0 prints no header).
assert.deepEqual(parseResultRow("my test\t1\tall good\r\n"), { testName: "my test", passed: true, detail: "all good" });
assert.deepEqual(parseResultRow("x\t0\tbad\tstill detail\r\n"), { testName: "x", passed: false, detail: "bad\tstill detail" });
assert.equal(parseResultRow("Timeout expired\r\n"), null);
assert.equal(parseResultRow(""), null);

// Diff cap keeps small diffs and cuts big files.
assert.equal(capDiff("diff --git a/x b/x\n+1\n", 1000), "diff --git a/x b/x\n+1\n");
const big = "diff --git a/big.sql b/big.sql\n" + "+x\n".repeat(50000) + "diff --git a/small.sql b/small.sql\n+y\n";
const capped = capDiff(big, 5000);
assert.ok(capped.length < 12000 && capped.includes("small.sql") && capped.includes("big.sql"));

// ADF to text.
const adf = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }, { type: "hardBreak" }, { type: "text", text: "world" }] }, { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }] }] };
assert.equal(adfToText(adf).trim(), "Hello\nworld\n- one");

// Change-type classification by path.
assert.equal(classifyFile("VisualStudioDatabaseProject/x/dbo/a.sql", "db"), "db");
assert.equal(classifyFile("README.md", "db"), "other");
assert.equal(classifyFile("Dashboards/core/Retest/a.json", "dashboards"), "dashboards");
assert.equal(classifyFile("wp-content/plugins/ql-dashboard/a.php", "website"), "website");
assert.equal(classifyFile("composer.json", "website"), "other");

console.log("unit checks passed");
