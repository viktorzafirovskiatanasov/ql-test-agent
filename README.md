# QL Test Agent (proof of concept)

Turns Jira tickets in "Deploy to testing" into automated tests (T-SQL and Playwright) and shows them in a small desktop app. See `PLAN.md` for the full brief and milestones.

Status: **M0 (project setup)** done.

## Setup
1. Node.js 20+ and git installed.
2. `npm install`
3. Copy `.env.example` to `.env` and fill it in yourself (Jira, Bitbucket, test site). `.env` is git-ignored; never commit or print tokens.
4. Fill in the Bitbucket repo slugs in `config\repos.json`.
5. Claude: log in with your subscription (`claude`, then `/login`). Make sure `ANTHROPIC_API_KEY` is **not** set anywhere, or `claude -p` bills API usage. For unattended runs use `claude setup-token`.
6. SQL Server: `Get-Service *SQL*`; start with `Start-Service 'MSSQL$SQL2016'` if stopped.

## Commands
- `npm run check`: typecheck, lint, config and context sanity checks (no network, no Claude call).
- `npm run doctor`: same checks plus a real `claude -p` call.

## Rules (short)
Never touch the existing repos; the agent uses its own clones under `workspaces\`. Test environments only. DB tests always roll back. Jira is read-only unless `POST_TO_JIRA=true`.

## Claude CLI notes (v2.1.312)
Flags confirmed in `claude --help`: `-p`, `--output-format`, `--allowedTools`, `--disallowedTools`, `--append-system-prompt`, `--add-dir`, `--permission-mode`, `--max-budget-usd`. `--max-turns` is **not listed** in help, so M2 must verify it before relying on `CLAUDE_MAX_TURNS`, otherwise limit by timeout.
