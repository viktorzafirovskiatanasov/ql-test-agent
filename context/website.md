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
The runner provides the login. Never write your own and never use a user name or password in a test. Put this line in the test
(`base` is `TEST_SITE_URL` without the trailing slash) and call `await login(page)` once, before anything else on the page:

```js
const login = page => require(process.env.QL_LOGIN_HELPER)(page, base);
```

- It leaves the page on `base + '/'`, signed in. It reuses a real person's sign-in, so never log out and never change the profile.
- The user is QualityLine staff and may be a super admin. If the test needs another role, check it and answer INCONCLUSIVE.
- Without a login, every page and action URL of a company site answers 302 to `/sign-in/` (theme `qualityline-child/functions.php`), before plugin code on `init` runs. The main site `/` has no such redirect. For an anonymous check, use a new browser context without `login`.

## Rules
- Test site only (`TEST_SITE_URL`). No production URLs anywhere.
- Don't submit forms that change data unless the ticket is about exactly that and `allowFormSubmitInWebTests` is true in settings.

## Other repos
CITM / QL-IT (`qlit_project\centralizeditmanagement`) is out of scope for the demo. Leave a hook for it.
