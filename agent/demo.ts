// `npm run demo [-- --fresh | --saved | --save | --no-run]`
//   (default)  reset the app's data, look up the demo tickets, reuse generated output where it exists
//              (generate where it does not), then run the SQL tests.
//   --fresh    also throw away the generated output and ask Claude again.
//   --saved    offline fallback: no Jira, Bitbucket or Claude. Restore the tickets and tests from demo-saved\.
//   --save     after processing, copy the result to demo-saved\ (committed to git, used by --saved).
//   --no-run   prepare everything but do not run the tests (so the audience presses Run in the app).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, OUTPUT_DIR } from "./config.js";
import { generateTests } from "./generate.js";
import { runTicketTests } from "./run-tests.js";
import { finishGeneration, getPrs, getTests, listTickets, replaceTests, resetAll, saveTicket, savePr, startGeneration, type StoredPr, type StoredTest, type StoredTicket } from "./store.js";
import { syncTickets } from "./sync.js";

const args = new Set(process.argv.slice(2));
const keys = (JSON.parse(readFileSync("config/demo.json", "utf8")) as { tickets: string[] }).tickets;
const SAVED = resolve(ROOT, "demo-saved");

interface TestEntry {
  id: string;
  type: "sql" | "playwright";
  title: string;
  why: string;
  file: string;
  expects: string;
}

/** Load tests from output\<KEY>\tests.json into the store (no Claude call). */
function importTests(key: string, commitsFrom: StoredPr[]): number {
  const file = resolve(OUTPUT_DIR, key, "tests.json");
  if (!existsSync(file)) return 0;
  const entries = JSON.parse(readFileSync(file, "utf8")) as TestEntry[];
  const stored: StoredTest[] = entries.map((e) => ({ id: `${key}/${e.id}`, ticketKey: key, type: e.type, title: e.title, why: e.why, file: e.file, expects: e.expects }));
  replaceTests(key, stored);
  const commits = commitsFrom.map((p) => `${p.repoSlug}@${p.commit}`).sort().join(",");
  const id = startGeneration(key, commits);
  finishGeneration(id, "ok", 0, "imported from existing output", stored.length);
  return stored.length;
}

function restoreSaved(key: string): boolean {
  const dir = resolve(SAVED, key);
  const metaFile = resolve(dir, "_meta.json");
  if (!existsSync(metaFile)) return false;
  const meta = JSON.parse(readFileSync(metaFile, "utf8")) as { ticket: StoredTicket; changeTypes: never[]; prs: StoredPr[] };
  saveTicket(meta.ticket, meta.changeTypes);
  for (const p of meta.prs) savePr(p);
  rmSync(resolve(OUTPUT_DIR, key), { recursive: true, force: true });
  cpSync(dir, resolve(OUTPUT_DIR, key), { recursive: true, filter: (src) => !src.endsWith("_meta.json") });
  importTests(key, meta.prs);
  return true;
}

function saveSnapshot(key: string): void {
  const t = listTickets().find((x) => x.key === key);
  if (!t) return;
  const dir = resolve(SAVED, key);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of ["tests.json", "notes.md", "manual.json", "manual-steps.md", "tests", "_testdata.md"]) {
    if (existsSync(resolve(OUTPUT_DIR, key, f))) cpSync(resolve(OUTPUT_DIR, key, f), resolve(dir, f), { recursive: true });
  }
  const { changeTypes, ...ticket } = t;
  const clean = { key: ticket.key, summary: ticket.summary, status: ticket.status, description: ticket.description, acceptanceCriteria: ticket.acceptanceCriteria, components: ticket.components, labels: ticket.labels, url: ticket.url, source: ticket.source };
  writeFileSync(resolve(dir, "_meta.json"), JSON.stringify({ ticket: clean, changeTypes, prs: getPrs(key) }, null, 2));
}

console.log(`Demo tickets: ${keys.join(", ")}\n`);
resetAll();

if (args.has("--saved")) {
  for (const k of keys) console.log(`${k}: ${restoreSaved(k) ? "restored from demo-saved" : "NO saved copy (run the demo online with --save first)"}`);
} else {
  if (args.has("--fresh")) for (const k of keys) rmSync(resolve(OUTPUT_DIR, k), { recursive: true, force: true });
  const { jiraError } = await syncTickets(keys);
  if (jiraError) console.log(`(Jira not reachable: ${jiraError}. Using Bitbucket and config/tickets.local.json.)\n`);
  for (const k of keys) {
    const prs = getPrs(k);
    if (existsSync(resolve(OUTPUT_DIR, k, "tests.json"))) {
      console.log(`${k}: ${importTests(k, prs)} test(s) loaded from existing output`);
      continue;
    }
    console.log(`${k}: generating with Claude (a few minutes)...`);
    const r = await generateTests(k, { force: true });
    console.log(`${k}: ${r.status} - ${r.message}`);
    if (r.status === "failed" && restoreSaved(k)) console.log(`${k}: fell back to the saved copy in demo-saved`);
  }
}

if (!args.has("--no-run")) {
  const webReady = Boolean(process.env.TEST_SITE_URL?.trim());
  for (const k of keys) {
    const ids = getTests(k).filter((t) => t.type === "sql" || webReady).map((t) => t.id);
    if (!ids.length) {
      console.log(`${k}: nothing to run${webReady ? "" : " (website tests need TEST_SITE_URL)"}`);
      continue;
    }
    const s = await runTicketTests(k, { testIds: ids, triggeredBy: "demo" }).catch((e: Error) => e);
    if (s instanceof Error) {
      console.log(`${k}: not run - ${s.message}`);
      continue;
    }
    console.log(`${k}: ${s.passed}/${s.total} passed (database rows before/after: ${s.rowsBefore ?? "n/a"} / ${s.rowsAfter ?? "n/a"})`);
  }
}

if (args.has("--save")) {
  for (const k of keys) saveSnapshot(k);
  console.log("\nSaved to demo-saved\\ (commit it to keep the fallback).");
}
console.log("\nDone. Start the app with:  npm run serve   and   npm run app");
