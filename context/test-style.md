# Test style

All generated tests are drafts: "AI-generated, review before relying on it".

Write tests for **what the ticket says should now be true**, not only for what the code does.

## SQL (procedure or dashboard ticket)
- **Signature:** the procedure exists, with the parameters the ticket and the calling dashboards need.
- **Real call:** run it with parameters from the dashboards' defaults or chosen from the test data (real plants, processes, assemblies in `training`/`scanfilatlanta`, a period that has data). It must not error.
- **Shape:** result columns match the calling charts' `Columns`.
- **Behaviour:** the specific thing the ticket changed (new filter, fixed bug, new column), checked with a query that should now give the expected answer.
- **Edges (if relevant):** empty period, an "all" filter, a value with a quote in it.
- One `.sql` file per test. It must end by selecting exactly one result row: `TestName, Passed (1/0), Detail`. The runner reads that row.
- Read only. The runner adds `SET XACT_ABORT ON; BEGIN TRAN; ... ROLLBACK;` itself. Do not add your own transaction control.

## Dashboard JSON only
Valid JSON; each `EXEC` names an existing procedure (repo and test database); every call parameter exists in the chart's `params`; `Columns` matches the procedure's result.

## Website
- Playwright test in the style of `ql-ai-chat\tests\*.cjs`.
- Log in as the test user, open the page through the menu path, check the changed element or behaviour, check there are no console errors, save a screenshot.
- Test site only; no data-changing form submits.

## Output format (in `output\<ticket>\`)
- `tests.json`: array of `{ id, type: "sql" | "playwright", title, why, file, expects }`. `why` is one sentence linking the test to the ticket.
- The test files.
- `notes.md`: what you understood, what you could not test and why, any doubts.
