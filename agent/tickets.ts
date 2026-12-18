// `npm run tickets`: list tickets in "Deploy to testing" with their PRs, changed files and change type. Read only.
import { findPullRequests, type PullRequest } from "./bitbucket.js";
import { classifyChange } from "./classify.js";
import { repos } from "./config.js";
import { findTickets, linkedPullRequests } from "./jira.js";

const repoList = repos();
const tickets = await findTickets();
console.log(`${tickets.length} ticket(s) found\n`);

for (const t of tickets) {
  const prs: PullRequest[] = [];
  for (const repo of repoList) prs.push(...(await findPullRequests(repo, t.key)));
  const linked = await linkedPullRequests(t.id);

  const types = classifyChange(prs.flatMap((p) => p.changedFiles.map((path) => ({ path, repoType: p.repo.type }))));
  console.log(`${t.key}  [${t.status}]  ${t.summary}`);
  console.log(`  ${t.url}`);
  console.log(`  change type: ${prs.length ? types.join(", ") : "no PR found"}`);
  if (t.components.length || t.labels.length) console.log(`  components: ${t.components.join(", ") || "-"}  labels: ${t.labels.join(", ") || "-"}`);
  if (t.acceptanceCriteria) console.log(`  acceptance criteria: ${t.acceptanceCriteria.split("\n")[0]}...`);
  console.log(`  description: ${t.description ? t.description.slice(0, 160).replace(/\s+/g, " ") + (t.description.length > 160 ? "..." : "") : "(none)"}`);
  for (const p of prs) {
    console.log(`  PR ${p.repo.slug}#${p.id} [${p.state}] ${p.sourceBranch} -> ${p.destinationBranch}  ${p.title}`);
    console.log(`     ${p.url}`);
    for (const f of p.changedFiles.slice(0, 15)) console.log(`     - ${f}`);
    if (p.changedFiles.length > 15) console.log(`     ... and ${p.changedFiles.length - 15} more`);
  }
  if (linked.length) {
    const found = new Set(prs.map((p) => p.url));
    const extra = linked.filter((l) => !found.has(l.url));
    console.log(`  Jira dev info: ${linked.length} linked PR(s)${extra.length ? `, not in configured repos: ${extra.map((e) => e.url).join(", ")}` : ""}`);
  }
  console.log();
}
