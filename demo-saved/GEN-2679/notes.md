**AI-generated, review before relying on it.** Nothing was run; these tests come from reading the code.

## Check this first: the code contradicts a ticket bullet
- **Ticket bullet:** "Keep delete, move and send command actions in Production Line for **super admins only**".
- **Code:** `productionlines.class.php` now shows delete, up/down and send to **any site administrator** (`QLHelpers::isSiteAdmin()`). The `ajaxProdLine` guard also lets site administrators run `pdel`, `adel`, `procdel`, `ateorder`, `changeplant` and `send_ts_msg`.
- **What stays super admin only:** just `UPDATEALLCUSTOMERS` and `CHANGESERVER`.
- **Possible explanation:** the title, "Show Production Line settings menu to administrators", may mean the opening to site admins is intended and the bullet is stale. Jira was not reachable to confirm.
- **T3 follows the bullet**, so it should fail on this code if the test user is a site administrator. Ask the developer or ticket owner which is right.

## What I understood
Action URLs are refused for anonymous visitors and non-members, user management needs a site admin and a form token, site admins get the Production Line settings menu, and the SQL injection holes are closed. Normal use by members and admins must still work.

## Coverage
| Test | Checks |
|---|---|
| T1 | Anonymous action URLs: sign-in redirect on the company site, `0` on the main site |
| T2 | Settings menu works for an administrator; super-admin-only commands |
| T3 | Delete, move and send hidden from non-super admins (ticket bullet) |
| T4 | Manage Users forms and delete script carry the token; role choices |
| T5 | SQL injection in the work order export |
| T6 | SQL injection in the assembly list |

## What the test user and site need
- The user should be a **site administrator but not a super admin**, on a **subsite**, not the main site. On the main site the guard refuses everyone except super admins.
- With a super admin, T3 cannot check the restriction. It then fails with "NOT VERIFIED" instead of passing.
- T2 needs at least one plant. T5 needs at least one work order, and T6 at least one assembly.

## Not tested
- **Logged-in users who are not members of the site:** needs a second login.
- **Subscriber restrictions** (Production Line and user management refused): needs a subscriber login.
- **Cross-company plant, station, process and employee checks** (Production Line, Maintenance, Qualification): needs a second company's IDs, and a failing check would change shared data.
- **Server-side token refusal, role limit on add user and CSV, and role changes for other-site users or super admins:** testing them means sending requests that would change users if the fix were broken.
- **Delete, move and send on the server:** same reason.
- **"Log denied requests":** no access to the log.
- **SQL tests:** none, because no stored procedure or dashboard changed.

## Other observations (not tested)
- `sendrevise` is left out of T1, because it may act on its mere presence if the guard were broken.
- The guard works from a fixed list of parameter names (`QLHelpers::$actionParams`), so any new action parameter must be added to it.
- The CSV path accepts `administrator` or `user` as roles, which matches the role limit.
