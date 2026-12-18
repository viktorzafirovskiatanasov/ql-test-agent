# Dashboards repo (`dashboards\dashboardsmenus`)

Read-only knowledge for the agent. Never modify the repo.

## Layout
- `Dashboards\core\<area>\...\*.json`: one dashboard per file.
  - `dashboard_data`: `Name`, `DisplayName`.
  - `qltcs`: the charts.
- `Dashboards\<Customer>\...`: customer variants.
- `Menus\<server>\BI_MENU_EXPORT.json`: menus per server.

## A chart
- `qltc_data.chart`: title, type, `drilldown` (the target dashboard's `Name`), `params` (a PHP-serialized string with the help text).
- `qltc_data.query`:
  - `data.Content` is the call, e.g. `EXEC [OLAP_BI_FailedSerialsPerAssembly] @timeframefrom, @timeframeto, @plants, @processes, @assembly, @ate`.
  - `data.Columns` lists the expected result columns.
  - `params` is the list of filter parameters (Name, Type, DefaultValues, Visibility, ...).

## Cross-repo link
A chart calls a procedure by name. A ticket that changes a procedure should be tested on its own **and** through the charts that call it: same parameters (use the dashboard's `DefaultValues`), and the result columns they expect in `Columns`.

## Dashboard-JSON-only checks
- The JSON is valid.
- Each `EXEC` names a procedure that exists in the DB repo and in the test database.
- Every parameter used in the call exists in the chart's `params`.
- `Columns` matches the procedure's result.
