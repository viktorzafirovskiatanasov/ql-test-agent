# QL Test Agent (proof of concept)

Turns Jira tickets that are deployed to the test server into automated tests (T-SQL and Playwright) written by Claude, runs them on test environments only,
and shows everything in a small desktop app. `PLAN.md` is the brief; `DEMO.md` is the script for the demo.

Status: milestones M0 to M6 are built. Open items are in "Known gaps" below.

```
agent\      Node.js + TypeScript service: jira, bitbucket, workspace (git), generate (claude -p), run-sql, run-web, store (SQLite), api
app\        Electron desktop app, a thin client of the API on 127.0.0.1
context\    what Claude must know about QualityLine's code (db, dashboards, website, test style)
prompts\    the instructions for the generation run
config\     repos.json, settings.json, demo.json
output\     one folder per ticket: tests.json, notes.md, tests\, run logs, screenshots   (git-ignored)
workspaces\ the agent's own clones and per-ticket worktrees                               (git-ignored)
demo-saved\ saved demo tickets and tests, the offline fallback
```

## Setup
1. Node.js 20+ (24 used), git, `sqlcmd`, Microsoft Edge. `npm install`.
2. Copy `.env.example` to `.env` and fill it in yourself. `.env` is git-ignored; tokens are never printed, stored in git config or sent to Claude.
   - **Jira:** `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` (Atlassian account > Security > API tokens).
   - **Bitbucket:** `BITBUCKET_WORKSPACE` and `BITBUCKET_TOKEN`, an API token created for **Bitbucket** with read scopes (repository, pull request).
     It is sent as a Bearer token. `BITBUCKET_USERNAME` is not needed.
3. `config\repos.json`: Bitbucket repo slug, type (`db`, `dashboards`, `website`, `citm`) and clone folder. Big repos can have `"sparse": [paths]`.
4. `config\settings.json`: the Jira statuses that count as deployed (`deployedStatuses`), the SQL servers and databases that may be used, and the hosts of the test site(s). Anything else is refused.
5. Claude: log in with your subscription. **`ANTHROPIC_API_KEY` must not be set** (generation refuses to run if it is).
   For a database on another machine (the test server), set `SQL_SERVER`, `SQL_USER` and `SQL_PASSWORD` in `.env`. With both empty the Windows login is used. The test server is shared: prefer a login with few rights.
6. SQL Server: `Get-Service *SQL*`; `Start-Service 'MSSQL$SQL2016'` if it is stopped. Windows login; `sqlcmd -E` is used.

## Commands
| Command | |
|---|---|
| `npm run check` | typecheck, lint, config checks, offline unit checks of the safety rules |
| `npm run doctor` | the same, plus a real `claude -p` call |
| `npm run tickets [KEY ...]` | find tickets and their PRs, classify the change (db, dashboards, website, other) |
| `npm run generate KEY [-- --force]` | Claude reads the change and writes tests into `output\KEY\` (cached by PR commit) |
| `npm run test KEY [KEY/T1 ...]` | run the stored tests and print pass/fail |
| `npm run serve` | the local API on `127.0.0.1:%API_PORT%` |
| `npm run app` | the desktop app (starts the API itself if it is not running) |
| `npm run demo -- [--fresh] [--saved] [--save] [--no-run]` | reset and prepare the demo |
| `npm run selftest:web` | check the Playwright runner against a local mock page |

## How the safety rules are enforced
- **Own clones only.** Code is read from `workspaces\` (partial clones, a worktree per ticket at the PR commit). The existing repos are never touched. The Bitbucket token is passed per git command and is not written to `.git\config`.
- **Claude is boxed in.** `claude -p --tools Read,Grep,Glob --permission-mode dontAsk --max-turns N`, in the ticket's worktree, with the other repos added read-only. No Bash, no Write, no network. It returns the tests as JSON and the agent writes the files into `output\<KEY>\`. Secrets are removed from its environment.
- **Write early, run after deployment.** Tickets in `waitingStatuses` ("Deploy to testing server") get tests and manual steps; tests run only in `deployedStatuses` ("QA on testing server"). The status is read from Jira at that moment; if Jira cannot be reached, nothing starts.
- **Automatic writing.** While the API runs, it checks Jira every `checkJiraMinutes` and writes tests for waiting tickets that have none or whose pull request changed, one at a time, at most 2 failed tries per commit. Turn it off with `"autoGenerate": false`. It uses the Claude subscription: each ticket takes two Claude runs (write, then review).
- **Checked before saving.** Scripts are parsed, not executed (`node --check`, `SET PARSEONLY ON`). Remaining problems are listed in the notes. A test that lacks its data is "Inconclusive", not a failure.
- **Test environments only.** SQL: server and database must be in `allowedSqlServers` / `allowedSqlDatabases`. Website: `TEST_SITE_URL`'s host must be in `allowedTestSiteHosts`, and a generated test with a hard-coded URL is refused.
- **Database tests never change data.** The runner adds `SET XACT_ABORT ON; BEGIN TRAN; ...; ROLLBACK;` itself, with a time limit. A static guard also refuses scripts that write to real tables, commit, use `GO`, `USE` or `xp_cmdshell`. The run records total row counts before and after (they matched in every run so far).
- **Jira is read only.** `POST_TO_JIRA` is off and nothing in the code posts a comment yet.
- **Test site sign-in.** The site e-mails a code at every login, so a person signs in with the "Sign in to test site" button and types the code in the browser window. Only the site's cookies are kept, in `data\site-session.json` (git-ignored); whoever has that file is signed in as that person until it expires, so treat it like a password. Settings has a button to delete it. Without a valid sign-in, website tests are "Inconclusive". With a test user that gets no code, set `"testSiteLogin": "password"`.
- **The API** listens on `127.0.0.1` only, checks `Host` and `Origin`, needs an `X-QL-Agent` header for any change, and only serves files inside `output\<KEY>\`.
- **Generated tests are drafts.** Every test file starts with "AI-generated, review before relying on it" and the app says so on every page.

## Notes
- The local SQL Server is **2016**: no `STRING_AGG`, `TRIM`, `CONCAT_WS`. The generation prompt says so.
- `sqlcmd` defaults to `QUOTED_IDENTIFIER OFF`; the runner passes `-I`.
- Without a reachable Jira, tickets come from Bitbucket PRs (branch name contains the key) and `config\tickets.local.json` (see the `.example`). `Claude` then has the PR text instead of the Jira text and says so in its notes.
- Windows: the repos keep their line endings; nothing is rewritten in the clones. Generated `.sql` files are saved with CRLF.

## Known gaps
- **Jira credentials are rejected (HTTP 401)** for `https://quality-line.atlassian.net`. Create a new classic API token for the account `JIRA_EMAIL` and put it in `.env`; until then the ticket text is missing and tickets are found through Bitbucket.
- Website tests were generated for a real PR and the runner was verified against a local mock site, but they have **not been run against the real test site** (`TEST_SITE_*` and `allowedTestSiteHosts` are not set).
- Posting results to Jira (`POST_TO_JIRA=true`) is not implemented. CITM / QL-IT is out of scope; `type: "citm"` is a hook only.
- SQL tests that call a procedure that is not deployed in the test database fail by design (red). Deploying changes to the test database is manual.
