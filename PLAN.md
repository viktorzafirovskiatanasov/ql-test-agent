# QL Test Agent: build plan (proof of concept)

This is a brief for Claude Code. Read all of it before you start, then build it milestone by milestone. After each milestone, stop, show what works and wait for Viktor to say "continue".

## 1. What we are building

An AI agent that turns Jira tickets into automated tests, plus a small desktop app to see and run them.

1. It finds the Jira tickets whose status is **"Deploy to testing"**.
2. For each one it finds the **Bitbucket pull request(s)** linked to it, and reads the ticket text and the PR diff.
3. **Claude** looks at the change together with QualityLine's code, decides what to test, and writes the tests.
4. The tests run against **test environments only**, and the results are stored.
5. A **desktop app** shows the tickets, their tests and pass/fail. You can run them again and open or download the scripts.

It is a proof of concept for a demo. It should work well on 2–5 real tickets, not be production-hardened.

### The demo story (what has to work at the end)
> Open the app → it lists the tickets in "Deploy to testing" → pick one (a stored-procedure or dashboard change) → it shows the tests Claude wrote and why → press Run → the tests run on the local test database and go green or red → open the generated script. Then the same for a website ticket (a Playwright test that opens the page on the test site).

## 2. Hard rules

- **Separate project.** Everything lives in a new folder and its own git repo (suggested `C:\ql\ai\ql-test-agent`). **Never modify** the existing repos (`C:\ql\DB pull`, `C:\ql\dashboards`, `C:\Quality-Line\QualityLineWebsite\preinstalledwp\wwwroot`, `C:\ql\qlit_project\centralizeditmanagement`, `C:\ql\ai\ql_ai_chatbot`). The agent reads code from **its own clones** under `workspaces\`, never from those working folders, because Viktor works in them.
- **Claude through Viktor's plan, not the paid API.** Call Claude Code headless (`claude -p ...`) logged in with his Claude subscription. Make sure `ANTHROPIC_API_KEY` is **not** set anywhere: if it is set, `claude -p` uses it and bills API usage. For unattended runs, `claude setup-token` makes a long-lived subscription token. Check that the flags you use exist in the installed version (`claude --help`) before relying on them.
- **Secrets only in `.env`.** Jira and Bitbucket tokens and the test-site user go in `.env`, git-ignored, which Viktor fills in himself. Commit an `.env.example` with no values. Never print a token in logs, the app or Jira comments.
- **Test environments only.** The database is the local SQL Server (`localhost\SQL2016`, Windows login; databases `training` and `scanfil` hold test data only) and the site is a test site (URL from `.env`). Refuse to run against anything else. No production server names or URLs anywhere in config defaults.
- **Database tests never change data.** Every T-SQL test runs inside `BEGIN TRAN ... ROLLBACK`, with a time limit. The generated tests may only read, and may call stored procedures inside the rolled-back transaction. The runner adds the transaction itself; it never trusts the generated script to do it.
- **Jira is read-only by default.** Posting a comment on a ticket is behind `POST_TO_JIRA=false`, so the demo never surprises the team. When it is on, comment only on the ticket being processed.
- **The agent's Claude runs are boxed in.** Give the `claude -p` runs only the tools they need: read, search and list files in the workspace, and write only into `output\<ticket>\`. No git push, no network calls, no running anything except, if needed, read-only `sqlcmd` checks against the test database.
- **Generated tests are drafts.** The app labels them "AI-generated, review before relying on it".

## 3. Context: QualityLine's code (what Claude must know)

Put this knowledge in `context\*.md` files in **this** project, never in the existing repos, and pass the relevant ones to every generation run (in the prompt, or with `--append-system-prompt` if available).

**DB repo** (`DB pull`, SQL Server, a Visual Studio database project)
- Stored procedures live under `database\VisualStudioDatabaseProject\QLGDB\QLGDB\dbo\...`.
- The general version is in `QLGDB_and_Customer_Creation\QLGDB_and_Customers\`. Customer-specific versions of the same procedure are in `Specific Customer\<customer>\` (for example `scanfil`, `recall`) and can differ: extra parameters, filters.
- Procedures are often built as dynamic SQL (`SET @Query = '...'; EXEC(@Query)`), with list parameters passed as quoted, comma-separated strings (`'''A'',''B'''`) and `SET DATEFORMAT dmy`.
- Customer databases hold the data (`TestSessions`, `Processes`, `ATEs`, `Assemblies`, `Tests`, `OLAP_*` tables). `QLGDB` holds shared things (`Plants`, `BI_*` dashboard metadata).

**Dashboards repo** (`dashboards\dashboardsmenus`)
- `Dashboards\core\<area>\...\*.json` is one dashboard per file: `dashboard_data` (Name, DisplayName) and `qltcs` (the charts).
- Each chart has `qltc_data.chart` (title, type, `drilldown` = the target dashboard's Name, `params` as a PHP-serialized string with the help text) and `qltc_data.query`. In `query`, `data.Content` is the call, e.g. `EXEC [OLAP_BI_FailedSerialsPerAssembly] @timeframefrom, @timeframeto, @plants, @processes, @assembly, @ate`, and `data.Columns` lists the expected result columns. `params` is the list of filter parameters (Name, Type, DefaultValues, Visibility, ...).
- `Dashboards\<Customer>\...` are customer variants. `Menus\<server>\BI_MENU_EXPORT.json` are the menus per server.
- **Cross-repo link:** a dashboard chart calls a procedure by name. A ticket that changes a procedure should be tested both on its own and through the dashboard charts that call it (same parameters, the columns they expect).

**Website** (`wwwroot`, WordPress multisite)
- QualityLine's plugins are in `wp-content\plugins\`.
  - `ql-dashboard` renders the dashboards. A page is `/?did=<id>`, and IDs differ per server. Drilling down to a level posts a form; there is no URL for it.
  - `ql-ai-chat` is the AI chat widget. Its `tests\*.cjs` files are existing Playwright tests: copy their style.
- The sidebar menu is `.sidebar nav > ul.nav > li`, submenus `ul.nav-sub > li`, items `a` with the title as text. Open a dashboard by clicking its menu path ("My Dashboards > Assemblies"), not by a hard-coded `did`.
- Login: the test site's normal WordPress login, with a **test user** from `.env`.

**CITM / QL-IT** (`qlit_project\centralizeditmanagement`): out of scope for the demo. Leave a hook for it.

**Bitbucket repos:** map each Bitbucket repo slug to a type and a clone folder in `config\repos.json`, e.g. `{ "slug": "...", "type": "db" | "dashboards" | "website" | "citm", "clone": "workspaces\\db" }`. Viktor fills in the slugs.

## 4. Architecture

Everything runs on Viktor's Windows PC for the demo. The parts are split so the server half can later move to a real server without changes to the app.

```
ql-test-agent\
  agent\        Node.js + TypeScript service (the "server" half)
    jira.ts        find tickets (JQL), read ticket fields, optional comment
    bitbucket.ts   find the PRs of a ticket, get the diff and changed files
    workspace.ts   keep read-only clones under workspaces\, check out the PR's commit
    generate.ts    build the prompt, run `claude -p`, read back the tests it wrote
    run-sql.ts     run T-SQL tests (rolled back) on the local SQL Server
    run-web.ts     run Playwright tests on the test site
    store.ts       SQLite: tickets, PRs, tests, runs, results
    api.ts         local HTTP API on 127.0.0.1 for the app
  app\          Electron desktop app (thin client of the API)
  context\      db.md, dashboards.md, website.md (section 3), test-style.md
  prompts\      generate-tests.md (the instructions for Claude)
  config\       repos.json, settings.json
  output\       one folder per ticket: tests, Claude's notes, run logs, screenshots
  workspaces\   the agent's own repo clones (git-ignored)
  .env.example
  README.md
```

- **Language:** Node.js with TypeScript, because the team already uses Node (the AI chatbot backend), it has good Jira and Bitbucket HTTP clients, `mssql`/`tedious` for SQL Server, and Playwright.
- **Database store:** SQLite, a single file, enough for a demo.
- **SQL Server access:** Windows (integrated) login to `localhost\SQL2016`. With `mssql`, use the `msnodesqlv8` driver for integrated auth, or shell out to `sqlcmd -E`. Pick whichever works on this PC and say which.
- **The app talks only to `127.0.0.1:<port>`.** It holds no tokens and no database connection. Later the API moves to a server and the app points at it.

## 5. How each step works

### 5.1 Find tickets (Jira Cloud)
- JQL from settings, default `status = "Deploy to testing" ORDER BY updated DESC`, read with the Jira Cloud REST API (email + API token, basic auth).
- Read: key, summary, description (convert Atlassian Document Format to plain text), acceptance-criteria field if the site has one, components, labels and the linked development info.

### 5.2 Find the PRs (Bitbucket Cloud)
- First try: Jira's development information for the ticket, i.e. the linked PRs. That API is not officially documented, so be ready for it to fail.
- Fallback, and the reliable path: search the configured Bitbucket repos for PRs whose **source branch name contains the ticket key** (branches are named like `CAI-6`, `GEN-2617-...`).
- For each PR: title, description, source and destination branch, commit, the diff and the list of changed files.
- Auth: check the current Bitbucket Cloud way (API token with read scopes, or app password where the workspace still allows it). Read-only scopes only.

### 5.3 Prepare the code
- Keep a clone per repo under `workspaces\`. Fetch, then check out the PR's source commit in a separate git worktree per ticket, so tickets don't clash. Delete the worktree when done.
- Classify the change by the changed paths: `db` (`.sql` under the DB project), `dashboards` (dashboard JSON), `website` (`wp-content\...`), `citm`, or `other` (skipped, and the app says why).

### 5.4 Generate the tests (Claude)
Run Claude Code headless, once per ticket, in the ticket's worktree folder, with:
- **Input:** the ticket text, the PR description, the diff, the list of changed files, the relevant `context\*.md`, `context\test-style.md` and the output format below.
- **Task:** work out **what the ticket says should now be true**, not only what the code does (tests written from the diff alone just confirm the code, bugs included). Read the changed files and the code around them; for a procedure, find the dashboards that call it and their expected columns and parameters. Then write the tests.
- **Output** in `output\<ticket>\`:
  - `tests.json`: one entry per test, `{ id, type: "sql" | "playwright", title, why, file, expects }`, where `why` is one sentence linking the test to the ticket;
  - the test files themselves;
  - `notes.md`: what it understood, what it could not test and why, and any doubts.
- Limit the run (turns or time) and capture Claude's output and exit code into the run log.

### 5.5 Test style (put this in `context\test-style.md`)
- **SQL (procedure or dashboard ticket):**
  - **Signature:** the procedure exists, with the parameters the ticket and the calling dashboards need.
  - **Real call:** run it with parameters taken from the dashboards' defaults or chosen from the test data (real plants, processes, assemblies in `training`/`scanfil`, and a period that has data). It must not error.
  - **Shape:** the result columns match what the calling dashboard charts list in `Columns`.
  - **Behaviour:** the specific thing the ticket changed (a new filter, a fixed bug, a new column), checked with a query that should now give the expected answer.
  - **Edges:** empty period, an "all" filter, a value with a quote in it (dynamic SQL), if relevant.
  - Each test is one `.sql` file that ends by `SELECT`ing a result row: `TestName, Passed (1/0), Detail`. The runner reads that row.
- **Dashboard JSON only:** valid JSON; each `EXEC` names a procedure that exists in the DB repo and in the test database; every parameter in the call exists in the chart's `params`; `Columns` matches the procedure's result.
- **Website:**
  - A Playwright test in the style of `ql-ai-chat\tests\*.cjs`: log in as the test user, open the page **through the menu path**, check the changed element or behaviour, and check that there are no console errors.
  - Save a screenshot.
  - Use the test site only, and don't submit forms that change data unless the ticket is about exactly that and Viktor allows it in settings.

### 5.6 Run the tests
- **SQL runner:** for each `.sql` test, open a connection to the configured test database and run `SET XACT_ABORT ON; BEGIN TRAN; <test>; ROLLBACK;` with a timeout (default 120 s). Read the result row, and store pass/fail, the detail, the duration and any error.
- **Web runner:** run Playwright (Chromium) headless, with screenshots and the console log stored per run.
- Every run is stored with when it ran, who pressed Run, and each test's result.

### 5.7 The desktop app (Electron)
- **Ticket list:** key, summary, status, change type, number of tests, last result (green, red or not run).
- **Ticket page:** the ticket text, the PR link(s), Claude's `notes.md`, the tests (title, why, file), and buttons for **Run all**, **Run one**, **Regenerate**, **Open file** and **Download all** (zip).
- **Run history:** per test, with the error text and screenshots.
- **Settings:** shows the API address and status only. Tokens are never shown or edited in the app (they're in `.env`).
- Clearly label every test "AI-generated, review before relying on it".

## 6. Milestones (stop after each, show it working)

- **M0, project setup.** Folder, git repo, TypeScript, lint, `.env.example`, `README.md` with setup steps, and `context\*.md` written from section 3. Check: `npm run check` passes, and `claude -p "say hi"` works with the subscription and no API key set.
- **M1, Jira and Bitbucket, read only.** `npm run tickets` lists the tickets in "Deploy to testing" with their PRs, changed files and change type. Nothing is written anywhere. Check: Viktor confirms 2–3 tickets look right.
- **M2, generating tests for DB and dashboard tickets.** `npm run generate <KEY>` makes `output\<KEY>\` with `tests.json`, the `.sql` files and `notes.md`. Check: Viktor reads them for 2 real tickets.
- **M3, the SQL runner.** `npm run test <KEY>` runs the tests rolled back on `training` (or `scanfil`) and stores the results. Check: every test gives a clear pass or fail. A deliberately wrong test fails with a readable reason. No data changed (row counts the same before and after).
- **M4, the API and the desktop app.** The app shows tickets, tests and results, and **Run** works from the app.
- **M5, website tests.** Generation and running for a website ticket with Playwright on the test site, with screenshots in the app.
- **M6, demo polish.** `npm run demo` resets the demo data and processes the chosen tickets. Write a one-page `DEMO.md` with the script to follow on stage and the fallbacks (e.g. pre-generated output if Claude is slow or the plan limit is reached).

## 7. Configuration (`.env.example`)
```
JIRA_BASE_URL=https://<company>.atlassian.net
JIRA_EMAIL=
JIRA_API_TOKEN=
JIRA_JQL=status = "Deploy to testing" ORDER BY updated DESC
BITBUCKET_WORKSPACE=
BITBUCKET_USERNAME=
BITBUCKET_TOKEN=
SQL_SERVER=localhost\SQL2016
SQL_DATABASE=training
SQL_TIMEOUT_SECONDS=120
TEST_SITE_URL=
TEST_SITE_USER=
TEST_SITE_PASSWORD=
POST_TO_JIRA=false
API_PORT=4310
CLAUDE_MAX_TURNS=40
```

## 8. Known things to watch
- **SQL Server.** The local `SQL2016` instance must be running (`Get-Service *SQL*`, `Start-Service 'MSSQL$SQL2016'`). Say so clearly when the connection fails.
- **Plan limits.** Pro has a 5-hour usage limit. Cache everything: generation runs only on demand or when the PR's commit changes, never on every refresh.
- **Big PRs.** Cap the diff sent in the prompt and let Claude read the rest of the files itself.
- **Customer-specific procedures.** If both a general and a `Specific Customer\...` version changed, test the one that matches the test database (e.g. `scanfil`), and note it.
- **Windows paths and line endings.** The repos are on Windows. Keep CRLF as it is, and don't rewrite files in the clones.

## 9. After the demo (not now)
Move the agent and API to a server (credentials only there; the app points at it), add CITM, a QL-IT page, nightly re-runs, and comparing a local model on the same tickets.
