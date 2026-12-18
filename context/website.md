# Website (`wwwroot`, WordPress multisite)

Read-only knowledge for the agent. Never modify the repo.

## Plugins (`wp-content\plugins\`)
- `ql-dashboard`: renders the dashboards.
  - A page is `/?did=<id>`. IDs differ per server, so never hard-code a `did`.
  - Drilling down to a level posts a form; there is no URL for it.
- `ql-ai-chat`: the AI chat widget. Its `tests\*.cjs` are existing Playwright tests: copy their style.

## Navigation
- Sidebar menu: `.sidebar nav > ul.nav > li`; submenus `ul.nav-sub > li`; items are `a` with the title as text.
- Open a dashboard by clicking its menu path (e.g. "My Dashboards > Assemblies"), not by URL.

## Login
The test site's normal WordPress login, with the test user from `.env` (`TEST_SITE_USER`, `TEST_SITE_PASSWORD`). Never print the password.

## Rules
- Test site only (`TEST_SITE_URL`). No production URLs anywhere.
- Don't submit forms that change data unless the ticket is about exactly that and `allowFormSubmitInWebTests` is true in settings.

## Other repos
CITM / QL-IT (`qlit_project\centralizeditmanagement`) is out of scope for the demo. Leave a hook for it.
