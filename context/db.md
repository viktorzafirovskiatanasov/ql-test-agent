# DB repo (`DB pull`, SQL Server, Visual Studio database project)

Read-only knowledge for the agent. Never modify the repo.

## Where things live
- Stored procedures: `database\VisualStudioDatabaseProject\QLGDB\QLGDB\dbo\...`
- General version: `QLGDB_and_Customer_Creation\QLGDB_and_Customers\`
- Customer-specific versions of the same procedure: `Specific Customer\<customer>\` (for example `scanfil`, `recall`). They can differ from the general one: extra parameters, filters.
- If both a general and a customer version changed, test the one that matches the test database (e.g. database `scanfilatlanta` ↔ the Scanfil customer folder) and say so in `notes.md`.

## How procedures are written
- Often dynamic SQL: `SET @Query = '...'; EXEC(@Query)`.
- List parameters arrive as quoted, comma-separated strings: `'''A'',''B'''`.
- `SET DATEFORMAT dmy` is used, so date literals are day-month-year.
- Quotes inside values matter (dynamic SQL): test a value containing `'`.

## SQL Server version
The local test instance is SQL Server 2016: no `STRING_AGG`, `TRIM`, `CONCAT_WS`. Use `FOR XML PATH` for string aggregation.

## Data
- Customer databases hold the data: `TestSessions`, `Processes`, `ATEs`, `Assemblies`, `Tests`, `OLAP_*` tables.
- `QLGDB` holds shared things: `Plants`, `BI_*` dashboard metadata.
- Local test databases: `training` and `scanfilatlanta` on `localhost\SQL2016` (test data only).

## Rules for tests
- Read only. Procedures may be called; the runner wraps everything in `BEGIN TRAN ... ROLLBACK`.
- Never `INSERT`/`UPDATE`/`DELETE`/`DROP`/`TRUNCATE`/`ALTER` on real tables, never `COMMIT`.
- Pick parameter values from data that exists in the test database, with a period that has data.
