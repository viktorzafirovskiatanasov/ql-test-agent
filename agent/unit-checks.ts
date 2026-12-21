// Offline checks of the safety-critical pure functions. Part of `npm run check` (no network, no SQL Server, no Claude).
import assert from "node:assert/strict";
import { needsGeneration, type AutoFacts } from "./auto.js";
import { classifyFile } from "./classify.js";
import { isDeployed } from "./deploy.js";
import { capDiff } from "./generate.js";
import { adfToText } from "./jira.js";
import { coverageProblems } from "./manual.js";
import { parseResultRow, sqlLogin, validateSql } from "./run-sql.js";
import { verdict } from "./run-tests.js";
import { siteBase } from "./run-web.js";
import { sessionExpiry } from "./site-session.js";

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
  "EXEC('COMMIT TRAN; DELETE FROM dbo.Assemblies');",
  "EXEC('EXEC master..xp_cmdshell ''dir''');",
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

// Deployment gate: only the deployed status passes, not the one that waits for deployment.
const deployed = ["QA on testing server"];
assert.equal(isDeployed("QA on testing server", deployed), true);
assert.equal(isDeployed(" qa on  Testing server", deployed), true);
for (const s of ["Deploy to testing server", "In Review", "(Jira not reachable)", ""]) assert.equal(isDeployed(s, deployed), false, `must not count as deployed: ${s}`);

// The site address loses its query string, so test paths can be appended.
assert.equal(siteBase(new URL("https://test.example.com/training/?did=1#x")), "https://test.example.com/training/");
assert.equal(siteBase(new URL("http://127.0.0.1:4399")), "http://127.0.0.1:4399/");

// SQL login: the password is never a command-line argument, and half a login is refused.
const sqlLog = sqlLogin({ user: "u", password: "secret-pw" });
assert.ok(sqlLog.args.includes("-N") && !sqlLog.args.join(" ").includes("secret-pw") && sqlLog.env.SQLCMDPASSWORD === "secret-pw");
assert.deepEqual(sqlLogin({ user: "", password: "" }).args, ["-E"]);
assert.throws(() => sqlLogin({ user: "u", password: "" }));

// Automatic writing: only waiting tickets, only when needed, and not forever.
const facts: AutoFacts = { waiting: true, hasUsableChange: true, testCount: 0, commits: "a@1", lastOkCommits: null, failedTries: 0, inProgress: false };
assert.equal(needsGeneration(facts), true);
assert.equal(needsGeneration({ ...facts, testCount: 3, lastOkCommits: "a@1" }), false);
assert.equal(needsGeneration({ ...facts, testCount: 3, lastOkCommits: "a@0" }), true);
for (const no of [{ waiting: false }, { hasUsableChange: false }, { failedTries: 2 }, { inProgress: true }]) assert.equal(needsGeneration({ ...facts, ...no }), false);

// Missing data is inconclusive; everything else that does not pass is a failure.
assert.equal(verdict(true, "ok", ""), true);
assert.equal(verdict(false, "INCONCLUSIVE: no rows", ""), null);
assert.equal(verdict(false, "", "AssertionError [ERR_ASSERTION]: NOT VERIFIED: the test user is a super admin"), null);
assert.equal(verdict(false, "", "Error: INCONCLUSIVE: no plants"), null);
assert.equal(verdict(false, "expected 4, got 2", ""), false);
assert.equal(verdict(false, "INCONCLUSIVE: x", "Timed out after 120s"), false);

// Ticket coverage.
assert.deepEqual(coverageProblems([{ requirement: "a", coveredBy: ["T1", "M1"], reason: "" }, { requirement: "b", coveredBy: [], reason: "needs a second login" }], ["T1"], 1), []);
assert.equal(coverageProblems([{ requirement: "a", coveredBy: ["T9"], reason: "" }, { requirement: "b", coveredBy: [], reason: "" }], ["T1"], 0).length, 2);

// The end of a saved sign-in comes from the WordPress cookie.
assert.equal(sessionExpiry([{ name: "wordpress_logged_in_x", value: "someone%7C1800000000%7Ctoken%7Chash" }]), new Date(1800000000 * 1000).toISOString());
assert.equal(sessionExpiry([{ name: "other", value: "1" }]), null);

console.log("unit checks passed");
