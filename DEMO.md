# Demo script (one page)

**Story:** Open the app, see the tickets in "Deploy to testing", pick one, see the tests Claude wrote and why, press Run, see green or
red on the local test database, open the generated script. Then the same for a website ticket.

## Before you go on stage (5 minutes, the day before and again 30 minutes before)

1. `npm run check`: must pass.
2. SQL Server is up: `Get-Service 'MSSQL$SQL2016'` says Running (`Start-Service 'MSSQL$SQL2016'` if not).
3. `ANTHROPIC_API_KEY` is **not** set (the Settings page says "subscription"). `claude -p "hi"` answers (`npm run doctor`).
4. To run tests, a demo ticket must be in the Jira status "QA on testing server" (deployed) and Jira must be reachable. Tests are written from "Deploy to testing server" on, automatically while the app is open.
   Pick the demo tickets in `config\demo.json` (now `GEN-2667` a DB and dashboard ticket, `GEN-2679` a website ticket).
5. **Prepare the data once, online:** `npm run demo -- --save`
   - looks up the tickets and their pull requests, reuses `output\<KEY>` if it exists or asks Claude to generate it (a few minutes each),
     runs the SQL tests, and copies the result to `demo-saved\` (this is the fallback, keep it in git).
   - `npm run demo -- --fresh` throws the generated output away and asks Claude again.
6. For a **green** SQL result, the local test database must contain the change. The tests check what the ticket says should be true, so on a
   database that still has the old procedures they correctly go **red** (for example "dbo.OLAP_BI_RetestedSerials has no @plants parameter").
   Deploy the PR's procedures to `training` yourself before the demo if you want green, then run the tests again. The agent never deploys or changes data.
7. For the website ticket: set `TEST_SITE_URL`, `TEST_SITE_USER`, `TEST_SITE_PASSWORD` in `.env` and add the test site's host
   (for example `test.example.com`) to `allowedTestSiteHosts` in `config\settings.json`. Use a site administrator that is not a super admin
   for `GEN-2679` (see its notes). Check the test once with `npm run test GEN-2679`.
8. Open the app once: `npm run app` (it starts the API by itself). Close it. Open it again right before the demo.

## On stage

1. `npm run demo -- --no-run` (10 s): resets the app and loads the prepared tickets, tests and notes. Then `npm run app`.
2. **Ticket list.** "These are the tickets in Deploy to testing. Last result is 'not run' because we just reset." (Point at change type: db + dashboards, website.)
3. Open **GEN-2667**. Show the pull requests (one in the DB repo, one in the dashboards repo) and **Claude's notes**:
   what it understood the ticket to mean, and its doubts about the code. Stress that it tests what the ticket says should be true, not only what the code does.
4. Scroll to the tests: each has a **why** that ties it to the ticket and an **expected** result. Press **View script** on one (T2: ISO week keys across New Year).
5. Press **Run all**. It takes a few seconds. Say: every test runs inside a transaction that is always rolled back, so no data changes.
   Show the results: green or red, with a readable reason. A red one is a good story ("it found that the change is not deployed here").
6. **Open file** on a test: the script opens in the editor. **Download all** gives a zip.
7. Open **GEN-2679** (website): the Playwright tests, the notes, and the point where Claude found that the code contradicts one line of the ticket.
   Press **Run all**: the browser test runs on the test site, results and screenshot appear in the app.
8. **Settings** page: show that no tokens are in the app, only status.

## If something goes wrong

| Problem | Do this |
|---|---|
| Claude is slow, or the plan limit is reached ("usage limit") | You do not need Claude on stage: the tests are already generated. If you must regenerate, wait for the 5-hour window, or use the saved copy below. |
| No network, Jira or Bitbucket down | `npm run demo -- --saved --no-run`: restores tickets, PRs, notes and tests from `demo-saved\` with no network and no Claude. You can show them, but not run them: a run needs Jira to confirm the deployment. |
| Jira says "not reachable" in the app | Expected while the Jira token is invalid: tickets come from Bitbucket PRs and `config\tickets.local.json`. Add a ticket by typing its key in the app and pressing Refresh. |
| SQL Server not running | The result says so: start it with `Start-Service 'MSSQL$SQL2016'` and press Run again. |
| The app says "API offline" | `npm run serve` in a terminal. |
| The website test cannot run | Use the screenshot and result from the rehearsal (`output\GEN-2679\_run\`), or show the generated script and notes only. |
| Everything is red and you wanted green | Deploy the PR's procedures to the test database (step 6 above) and press Run again. |

## Commands

| Command | What it does |
|---|---|
| `npm run tickets [KEY]` | list tickets and their PRs (read only) |
| `npm run generate KEY [-- --force]` | Claude writes the tests into `output\KEY` |
| `npm run test KEY` | run the tests (SQL rolled back), print results |
| `npm run serve` / `npm run app` | the API / the desktop app |
| `npm run demo -- [--fresh] [--saved] [--save] [--no-run]` | reset and prepare the demo |
| `npm run selftest:web` | check the browser runner on a local mock page |
