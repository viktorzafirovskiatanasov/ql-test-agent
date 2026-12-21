// Sanity checks for setup. `npm run check` runs the cheap ones; `npm run doctor` also calls Claude.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const problems: string[] = [];

if (process.env.ANTHROPIC_API_KEY) {
  problems.push("ANTHROPIC_API_KEY is set: `claude -p` would bill API usage. Unset it.");
}

for (const f of ["config/repos.json", "config/settings.json", ".env.example"]) {
  if (!existsSync(f)) problems.push(`missing ${f}`);
}
for (const f of ["config/repos.json", "config/settings.json"]) {
  if (!existsSync(f)) continue;
  try {
    JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    problems.push(`${f} is not valid JSON: ${(e as Error).message}`);
  }
}
for (const f of ["db.md", "dashboards.md", "website.md", "test-style.md"]) {
  if (!existsSync(`context/${f}`)) problems.push(`missing context/${f}`);
}

// .env.example must never carry values for secrets.
if (existsSync(".env.example")) {
  for (const line of readFileSync(".env.example", "utf8").split(/\r?\n/)) {
    const m = /^(JIRA_API_TOKEN|BITBUCKET_TOKEN|TEST_SITE_PASSWORD|SQL_PASSWORD)=(.+)$/.exec(line);
    if (m) problems.push(`.env.example has a value for ${m[1]}`);
  }
}

if (process.argv.includes("--claude")) {
  const r = spawnSync("claude", ["-p", "Reply with the single word: hi"], {
    encoding: "utf8",
    shell: true,
  });
  if (r.status !== 0) problems.push(`claude -p failed: ${(r.stderr || r.stdout).trim()}`);
  else console.log(`claude -p says: ${r.stdout.trim()}`);
}

if (problems.length) {
  console.error(problems.map((p) => `- ${p}`).join("\n"));
  process.exit(1);
}
console.log("environment checks passed");
