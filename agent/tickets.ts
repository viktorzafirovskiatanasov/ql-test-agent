// `npm run tickets [KEY ...]`: list tickets in "Deploy to testing" with their PRs, changed files and change type.
// Read only towards Jira and Bitbucket; the result is cached in data/agent.sqlite for the app.
import { classifyChange } from "./classify.js";
import { getPrs, listTickets } from "./store.js";
import { syncTickets } from "./sync.js";

const extra = process.argv.slice(2).filter((a) => /^[A-Z][A-Z0-9]+-\d+$/i.test(a)).map((a) => a.toUpperCase());
const { count, jiraError } = await syncTickets(extra);
if (jiraError) console.log(`! Jira: ${jiraError}\n  Showing local tickets (config/tickets.local.json) and any keys given on the command line.\n`);
console.log(`${count} ticket(s)\n`);

for (const t of listTickets()) {
  const prs = getPrs(t.key);
  const types = classifyChange(prs.flatMap((p) => p.files.map((path) => ({ path, repoType: p.repoType as never }))));
  console.log(`${t.key}  [${t.status}]  ${t.summary}   (${t.source})`);
  if (t.url) console.log(`  ${t.url}`);
  console.log(`  change type: ${prs.length ? types.join(", ") : "no PR found"}`);
  if (t.components.length || t.labels.length) console.log(`  components: ${t.components.join(", ") || "-"}  labels: ${t.labels.join(", ") || "-"}`);
  if (t.acceptanceCriteria) console.log(`  acceptance criteria: ${t.acceptanceCriteria.split("\n")[0]}...`);
  const d = t.description.replace(/\s+/g, " ");
  console.log(`  description: ${d ? d.slice(0, 160) + (d.length > 160 ? "..." : "") : "(none)"}`);
  for (const p of prs) {
    console.log(`  PR ${p.repoSlug}#${p.prId} [${p.state}] ${p.sourceBranch} -> ${p.destBranch}  ${p.title}`);
    console.log(`     ${p.url}`);
    for (const f of p.files.slice(0, 12)) console.log(`     - ${f}`);
    if (p.files.length > 12) console.log(`     ... and ${p.files.length - 12} more`);
  }
  console.log();
}
