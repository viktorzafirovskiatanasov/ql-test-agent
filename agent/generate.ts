// Generates tests for one ticket by running Claude Code headless (`claude -p`) on the owner's subscription.
// Claude only gets Read/Grep/Glob and returns the tests as JSON; this code writes the files into output\<KEY>\.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pullRequestDiff } from "./bitbucket.js";
import { claudeMaxTurns, OUTPUT_DIR, redact, repos, sqlConfig, ROOT, type RepoConfig } from "./config.js";
import { assertCanGenerate, isWaiting } from "./deploy.js";
import { coverageProblems, manualMarkdown, type CoverageLine, type ManualTest } from "./manual.js";
import { runProc } from "./proc.js";
import { scriptProblems } from "./script-check.js";
import { finishGeneration, getPrs, getTicket, lastOkGeneration, replaceTests, startGeneration, type StoredPr, type StoredTest } from "./store.js";
import { testDataSnapshot } from "./testdata.js";
import { baseWorktree, removeTicketWorktrees, ticketWorktree } from "./workspace.js";

const SCHEMA = {
  type: "object",
  required: ["notes", "tests", "manualTests", "coverage"],
  properties: {
    notes: { type: "string" },
    tests: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "type", "title", "why", "expects", "filename", "content"],
        properties: {
          id: { type: "string" },
          type: { type: "string", enum: ["sql", "playwright"] },
          title: { type: "string" },
          why: { type: "string" },
          expects: { type: "string" },
          filename: { type: "string" },
          content: { type: "string" },
        },
      },
    },
    manualTests: {
      type: "array",
      items: {
        type: "object",
        required: ["title", "covers", "preparation", "steps"],
        properties: {
          title: { type: "string" },
          covers: { type: "string" },
          preparation: { type: "array", items: { type: "string" } },
          steps: {
            type: "array",
            items: { type: "object", required: ["action", "expected"], properties: { action: { type: "string" }, expected: { type: "string" } } },
          },
        },
      },
    },
    coverage: {
      type: "array",
      items: {
        type: "object",
        required: ["requirement", "coveredBy", "reason"],
        properties: { requirement: { type: "string" }, coveredBy: { type: "array", items: { type: "string" } }, reason: { type: "string" } },
      },
    },
  },
};

const running = new Set<string>();
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

/** Declined and superseded pull requests are not part of the change. */
export const usablePrs = (prs: StoredPr[]): StoredPr[] => prs.filter((p) => !/^(DECLINED|SUPERSEDED)$/i.test(p.state));
export const commitsOf = (prs: StoredPr[]): string => prs.map((p) => `${p.repoSlug}@${p.commit}`).sort().join(",");

export const ticketOutputDir = (key: string) => resolve(OUTPUT_DIR, key);

/** Cap a unified diff: each file's part is cut to a share of the budget, big files are listed as cut. */
export function capDiff(diff: string, maxChars: number): string {
  if (diff.length <= maxChars) return diff;
  const parts = diff.split(/^(?=diff --git )/m);
  const per = Math.max(1500, Math.floor(maxChars / Math.max(parts.length, 1)));
  let out = "";
  const cut: string[] = [];
  for (const p of parts) {
    if (p.length <= per) out += p;
    else {
      out += p.slice(0, per) + "\n[... diff of this file cut ...]\n";
      cut.push((/^diff --git a\/(\S+)/.exec(p)?.[1] ?? "?"));
    }
  }
  return out.slice(0, maxChars + 2000) + (cut.length ? `\n\n(Diffs cut for: ${cut.slice(0, 20).join(", ")}. Read these files in the worktree.)` : "");
}

function promptFor(args: {
  key: string;
  ticket: NonNullable<ReturnType<typeof getTicket>>;
  prs: StoredPr[];
  diffs: string[];
  dirs: { label: string; path: string }[];
  testData: string;
  database: string;
  hasWeb: boolean;
}): string {
  const { ticket: t } = args;
  const parts: string[] = [read("prompts/generate-tests.md"), "\n---\n# Background: QualityLine's code\n"];
  const types = new Set(args.prs.map((p) => p.repoType));
  if (types.has("db") || types.has("dashboards")) parts.push(read("context/db.md"), read("context/dashboards.md"));
  if (types.has("website")) parts.push(read("context/website.md"));
  parts.push(read("context/test-style.md"));

  parts.push(`\n---\n# The ticket: ${t.key}\n**Summary:** ${t.summary}\n**Status:** ${t.status}`);
  if (t.components.length) parts.push(`**Components:** ${t.components.join(", ")}`);
  if (t.labels.length) parts.push(`**Labels:** ${t.labels.join(", ")}`);
  parts.push(`\n## Description\n${t.description || "(no description in Jira; rely on the pull request text)"}`);
  if (t.acceptanceCriteria) parts.push(`\n## Acceptance criteria\n${t.acceptanceCriteria}`);

  parts.push("\n# Pull requests");
  args.prs.forEach((p, i) => {
    parts.push(`\n## PR ${p.repoSlug}#${p.prId} (${p.repoType}) ${p.title}\n${p.sourceBranch} -> ${p.destBranch}, commit ${p.commit.slice(0, 10)}\n\n${p.description || "(no description)"}\n\n### Changed files (${p.files.length})\n${p.files.map((f) => "- " + f).join("\n")}\n\n### Diff\n\`\`\`diff\n${args.diffs[i] ?? ""}\n\`\`\``);
  });

  parts.push("\n# Where the code is (read-only)\nYour working directory is the first folder. Use these paths with Read, Grep and Glob:");
  for (const d of args.dirs) parts.push(`- ${d.label}: ${d.path}`);
  parts.push("The PR folders are checked out at the PR's source commit (the state after the change). Base folders are the default branch.");

  if (args.testData) parts.push(`\n# Test data\n${args.hasWeb ? "This is the database of the test environment. Website tests may use these names to know what to look for.\n" : ""}SQL tests run on database \`${args.database}\`.\n\n${args.testData}`);
  if (isWaiting(t.status)) parts.push("\n# Not deployed yet\nThis change is not on the test server yet. The tests run after the deployment. The snapshot above was taken before it: changed procedures may be missing or have the old parameters there. Write for the state after the change, and take parameters from the code.");
  if (args.hasWeb) parts.push("\n# Website tests\nWebsite tests run against the test site given by TEST_SITE_URL with the test user; do not assume data that is not in the snapshot.");

  return parts.join("\n");
}

function safeName(name: string, ext: ".sql" | ".cjs"): string {
  const base = basename(name).replace(/[^A-Za-z0-9._-]/g, "_");
  return base.toLowerCase().endsWith(ext) ? base : base.replace(/\.[^.]*$/, "") + ext;
}

export interface GenerateResult {
  status: "ok" | "cached" | "failed";
  tests: number;
  message: string;
}

export async function generateTests(key: string, opts: { force?: boolean; log?: (m: string) => void } = {}): Promise<GenerateResult> {
  const log = opts.log ?? ((m: string) => console.log(m));
  if (running.has(key)) return { status: "failed", tests: 0, message: "generation already running for this ticket" };
  running.add(key);
  const prs = usablePrs(getPrs(key));
  const commits = commitsOf(prs);
  const genId = startGeneration(key, commits);
  const outDir = ticketOutputDir(key);
  const repoList = repos();
  const fail = (error: string, exit: number | null = null): GenerateResult => {
    finishGeneration(genId, "failed", exit, error, 0);
    return { status: "failed", tests: 0, message: error };
  };
  try {
    if (process.env.ANTHROPIC_API_KEY) return fail("ANTHROPIC_API_KEY is set: claude -p would bill API usage. Unset it.");
    if (!getTicket(key)) return fail(`ticket ${key} is not known: run "npm run tickets" first`);
    if (prs.length === 0) return fail(`no pull request found for ${key} (branch name must contain the ticket key)`);
    await assertCanGenerate(key);
    const ticket = getTicket(key) as NonNullable<ReturnType<typeof getTicket>>; // with the status just read

    const prev = lastOkGeneration(key);
    if (!opts.force && prev && prev.commits === commits && existsSync(resolve(outDir, "tests.json"))) {
      finishGeneration(genId, "ok", 0, "cached (same commits)", Number(prev.test_count ?? 0));
      return { status: "cached", tests: Number(prev.test_count ?? 0), message: "same PR commits as the last run: nothing to do (use Regenerate to force)" };
    }

    const relevant = prs.filter((p) => ["db", "dashboards", "website"].includes(p.repoType) && p.files.length);
    if (relevant.length === 0) return fail("the change is not in a repo type that tests can be generated for (db, dashboards, website)");

    mkdirSync(outDir, { recursive: true });
    log(`[${key}] preparing worktrees`);
    const dirs: { label: string; path: string }[] = [];
    for (const p of prs) {
      const repo = repoList.find((r) => r.slug === p.repoSlug) as RepoConfig;
      if (!repo) continue;
      dirs.push({ label: `PR ${p.repoSlug} (${p.repoType})`, path: await ticketWorktree(repo, key, p.commit, p.files) });
    }
    const have = new Set(prs.map((p) => p.repoType));
    const wantBase: string[] = [];
    if (have.has("db") && !have.has("dashboards")) wantBase.push("dashboards");
    if (have.has("dashboards") && !have.has("db")) wantBase.push("db");
    for (const type of wantBase) {
      const repo = repoList.find((r) => r.type === type);
      if (repo) dirs.push({ label: `base ${repo.slug} (${type}, default branch)`, path: await baseWorktree(repo) });
    }

    const settingsMax = Number(JSON.parse(read("config/settings.json")).maxDiffChars ?? 60000);
    const diffs: string[] = [];
    for (const p of prs) {
      const repo = repoList.find((r) => r.slug === p.repoSlug) as RepoConfig;
      const raw = repo ? await pullRequestDiff(repo, p.prId).catch((e) => `(diff not available: ${(e as Error).message})`) : "";
      diffs.push(capDiff(raw, Math.floor(settingsMax / prs.length)));
    }

    const database = sqlConfig().database;
    const testData = await testDataSnapshot(database, prs.flatMap((p) => p.files));
    if (testData) writeFileSync(resolve(outDir, "_testdata.md"), testData);

    const prompt = promptFor({ key, ticket, prs, diffs, dirs, testData, database, hasWeb: have.has("website") });
    writeFileSync(resolve(outDir, "_prompt.md"), redact(prompt));

    const env = { ...process.env };
    for (const k of ["JIRA_API_TOKEN", "BITBUCKET_TOKEN", "TEST_SITE_PASSWORD", "SQL_PASSWORD", "SQLCMDPASSWORD", "ANTHROPIC_API_KEY"]) delete env[k];
    const cliArgs = [
      "-p",
      "--tools", "Read,Grep,Glob",
      "--permission-mode", "dontAsk",
      "--no-session-persistence",
      "--max-turns", String(claudeMaxTurns()),
      "--output-format", "json",
      "--json-schema", JSON.stringify(SCHEMA),
      ...dirs.slice(1).flatMap((d) => ["--add-dir", d.path]),
    ];
    const timeoutMin = Number(process.env.CLAUDE_TIMEOUT_MINUTES || 25);
    const runs: Record<string, unknown>[] = [];
    const ask = async (text: string): Promise<{ answer?: Answer; error: string; code: number | null }> => {
      const started = Date.now();
      const r = await runProc("claude", cliArgs, { cwd: dirs[0]?.path, input: text, timeoutMs: timeoutMin * 60_000, env });
      const logObj: Record<string, unknown> = { exitCode: r.code, timedOut: r.timedOut, seconds: Math.round((Date.now() - started) / 1000), stderr: r.stderr.slice(-2000) };
      let parsed: { result?: string; structured_output?: Answer; is_error?: boolean; subtype?: string; num_turns?: number; total_cost_usd?: number } = {};
      try {
        parsed = JSON.parse(r.stdout);
        Object.assign(logObj, { subtype: parsed.subtype, isError: parsed.is_error, turns: parsed.num_turns, costUsdListPrice: parsed.total_cost_usd });
      } catch {
        logObj.stdout = r.stdout.slice(-2000);
      }
      runs.push(logObj);
      writeFileSync(resolve(outDir, "claude-run.json"), JSON.stringify(runs, null, 2));
      if (r.timedOut) return { error: `Claude did not finish in ${timeoutMin} minutes`, code: r.code };
      const a = parsed.structured_output;
      if (r.code !== 0 || !a || !Array.isArray(a.tests) || !Array.isArray(a.manualTests) || !Array.isArray(a.coverage)) {
        const why = parsed.subtype === "error_max_turns" ? `Claude hit the ${claudeMaxTurns()}-turn limit (raise CLAUDE_MAX_TURNS)` : parsed.result?.slice(0, 300) || r.stderr.slice(0, 300) || "no structured result";
        return { error: `Claude run failed: ${redact(why)}`, code: r.code };
      }
      a.tests.forEach((t, i) => (t.id = String(t.id || `T${i + 1}`).replace(/[^A-Za-z0-9_-]/g, "")));
      return { answer: a, error: "", code: r.code };
    };
    const problemsOf = async (a: Answer) => [
      ...(await scriptProblems(a.tests, resolve(outDir, "_check"), database)),
      ...coverageProblems(a.coverage, a.tests.map((t) => t.id), a.manualTests.length),
    ];

    log(`[${key}] 1/2 writing tests and manual steps (max ${claudeMaxTurns()} turns, ${timeoutMin} min limit)`);
    const draft = await ask(`${prompt}\n\nNow write the tests and the manual tests. Answer with the JSON only.`);
    if (!draft.answer) return fail(draft.error, draft.code);
    let out = draft.answer;
    let problems = await problemsOf(out);

    log(`[${key}] 2/2 reviewing ${out.tests.length} test(s) against the ticket`);
    const found = problems.length ? problems.map((p) => `- ${p}`).join("\n") : "(none)";
    const review = await ask(`${prompt}\n\n---\n${read("prompts/review-tests.md")}\n## Problems found by the checker\n${found}\n\n## The draft\n\`\`\`json\n${JSON.stringify(out, null, 1)}\n\`\`\`\n\nAnswer with the complete corrected JSON only.`);
    const warnings: string[] = [];
    if (review.answer && (review.answer.tests.length > 0 || out.tests.length === 0)) {
      const after = await problemsOf(review.answer);
      if (after.length <= problems.length) {
        out = review.answer;
        problems = after;
      } else warnings.push("The second review pass made the scripts worse, so the first draft was kept.");
    } else warnings.push(`The second review pass did not finish, so this is the first draft. ${review.error}`);
    warnings.push(...problems);

    // Write the tests. Only plain file names, only inside output\<KEY>\tests\.
    const testsDir = resolve(outDir, "tests");
    rmSync(testsDir, { recursive: true, force: true });
    mkdirSync(testsDir, { recursive: true });
    const stored: StoredTest[] = [];
    const entries: Record<string, unknown>[] = [];
    for (const [i, t] of out.tests.entries()) {
      const id = `${key}/${t.id || `T${i + 1}`}`;
      const file = `tests/${safeName(t.filename, t.type === "sql" ? ".sql" : ".cjs")}`;
      let content = t.content;
      if (t.type === "sql") {
        content = content.replace(/\r?\n/g, "\r\n");
      }
      writeFileSync(resolve(outDir, file), content);
      stored.push({ id, ticketKey: key, type: t.type, title: t.title, why: t.why, file, expects: t.expects });
      entries.push({ id: id.split("/")[1], type: t.type, title: t.title, why: t.why, file, expects: t.expects });
    }
    writeFileSync(resolve(outDir, "tests.json"), JSON.stringify(entries, null, 2));
    const notes = `${out.notes.trim()}\n${warnings.length ? `\n## Checks by the agent\n${warnings.map((w) => `- ${w}`).join("\n")}\n` : ""}`;
    writeFileSync(resolve(outDir, "notes.md"), notes);
    const people = { manualTests: out.manualTests, coverage: out.coverage };
    writeFileSync(resolve(outDir, "manual.json"), JSON.stringify(people, null, 2));
    writeFileSync(resolve(outDir, "manual-steps.md"), manualMarkdown(key, ticket.summary, people));
    replaceTests(key, stored);
    finishGeneration(genId, "ok", 0, null, stored.length);
    log(`[${key}] ${stored.length} test(s) written to output\\${key}`);
    return { status: "ok", tests: stored.length, message: `${stored.length} test(s) and ${out.manualTests.length} manual test(s) written` };
  } catch (e) {
    return fail(redact((e as Error).message));
  } finally {
    running.delete(key);
    await removeTicketWorktrees(key, repoList).catch(() => undefined);
  }
}

interface Answer {
  notes: string;
  tests: Test[];
  manualTests: ManualTest[];
  coverage: CoverageLine[];
}

interface Test {
  id: string;
  type: "sql" | "playwright";
  title: string;
  why: string;
  expects: string;
  filename: string;
  content: string;
}
