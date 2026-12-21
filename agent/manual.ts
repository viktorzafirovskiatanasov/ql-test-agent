// The parts of a generation that are for people: manual test steps for QA and the ticket coverage list.

export interface ManualTest {
  title: string;
  covers: string;
  preparation: string[];
  steps: { action: string; expected: string }[];
}

export interface CoverageLine {
  requirement: string;
  coveredBy: string[];
  reason: string;
}

export interface ManualFile {
  manualTests: ManualTest[];
  coverage: CoverageLine[];
}

/** Ticket lines that claim a test that does not exist, or that nothing covers and nobody explains. */
export function coverageProblems(coverage: CoverageLine[], testIds: string[], manualCount: number): string[] {
  const known = new Set([...testIds, ...Array.from({ length: manualCount }, (_, i) => `M${i + 1}`)]);
  const out: string[] = [];
  if (coverage.length === 0) out.push("The coverage list is empty.");
  for (const c of coverage) {
    const unknown = c.coveredBy.filter((id) => !known.has(id));
    if (unknown.length) out.push(`"${c.requirement}" refers to ${unknown.join(", ")}, which does not exist.`);
    if (c.coveredBy.length === 0 && !c.reason.trim()) out.push(`"${c.requirement}" is not covered and no reason is given.`);
  }
  return out;
}

/** The manual steps as a document for QA (also in the zip). */
export function manualMarkdown(key: string, summary: string, m: ManualFile): string {
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const out = [`# Manual test steps: ${key} ${summary}`, "", "AI-generated, review before relying on it. For the test site only."];
  m.manualTests.forEach((t, i) => {
    out.push("", `## M${i + 1}. ${t.title}`, "", `Checks: ${t.covers}`);
    if (t.preparation.length) out.push("", "Prepare:", ...t.preparation.map((p) => `- ${p}`));
    out.push("", "| # | Do this | You should see |", "|---|---|---|", ...t.steps.map((s, n) => `| ${n + 1} | ${cell(s.action)} | ${cell(s.expected)} |`));
  });
  out.push("", "## Ticket coverage", "", "| Ticket says | Checked by |", "|---|---|", ...m.coverage.map((c) => `| ${cell(c.requirement)} | ${c.coveredBy.join(", ") || `Not checked: ${cell(c.reason)}`} |`), "");
  return out.join("\n");
}
