// `npm run test <KEY> [TESTID]`: run the stored tests of a ticket (SQL rolled back) and print the results.
import { runTicketTests } from "./run-tests.js";
import { runHistory } from "./store.js";

const key = process.argv[2]?.toUpperCase();
if (!key) {
  console.error("usage: npm run test <KEY> [KEY/T1 ...]");
  process.exit(2);
}
const ids = process.argv.slice(3);
const s = await runTicketTests(key, { testIds: ids.length ? ids : undefined, triggeredBy: "cli" }).catch((e: Error) => {
  console.error(`Not run: ${e.message}`);
  process.exit(1);
});
const run = runHistory(key)[0] as { results: Record<string, unknown>[] };
for (const r of run.results) {
  const mark = r.passed === 1 ? "PASS" : r.passed === null ? "????" : "FAIL";
  console.log(`${mark}  ${String(r.test_id).padEnd(14)} ${String(r.title ?? "").slice(0, 60)}  (${r.duration_ms} ms)`);
  if (r.detail) console.log(`      ${String(r.detail).slice(0, 300)}`);
  if (r.error) console.log(`      ERROR: ${String(r.error).slice(0, 300)}`);
}
console.log(`\n${s.passed}/${s.total} passed${s.inconclusive ? `, ${s.inconclusive} inconclusive (????)` : ""}. Rows in test database before/after: ${s.rowsBefore ?? "n/a"} / ${s.rowsAfter ?? "n/a"}${s.dataUnchanged === false ? "  <-- DIFFERENT" : s.dataUnchanged ? " (unchanged)" : ""}`);
process.exit(s.failed ? 1 : 0);
