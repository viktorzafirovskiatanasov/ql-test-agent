**AI-generated, review before relying on it.** None of these tests has been run.

### What the ticket should now mean
1. AOI sessions are included in the retests timeline merge.
2. The stored week key and the timeline's week key are the same ISO year and week, including around New Year.
3. The Slots filter applies to Failed Units by Test.
4. The Plants filter applies to Retested Serials.
5. Test labels read `Test` or `Test: Subtest`, and results have a stable order.
6. The dashboards have corrected drilldowns, date-aware station lists and help text.

### Coverage
- T1, T2: merge (AOI, ISO week keys).
- T3: weekly timeline across the year boundary.
- T4: Retested Serials plant filter, called the way the dashboard calls it.
- T5, T6: Failed Units by Test (rows, labels, order, slot filter).
- T7: website smoke test of the Retests page.

### Before reading results
- The snapshot of `training` shows `OLAP_BI_RetestedSerials` **without `@plants`**, so the change may not be deployed there. If so, T4 will fail, and the other tests would be running old code.
- T1 to T3 run the real merge procedure, which writes to `OLAP_RetestsTimeLine` inside the runner's rollback. It may be slow and can lock that table while it runs.
- T5 and T6 cannot capture the procedure's output with `INSERT ... EXEC`, because the procedure already uses it internally. They run the deployed procedure body as dynamic SQL, with only that internal insert rewritten. If the definition is not readable or has a different shape, they fail and say so.
- The general procedure versions are assumed for `training`.

### Doubts about the code (worth checking with the developer)
- **Sessions with a NULL slot:** the new slot filter drops them, even when "All" slots is selected. The Pareto chart does not filter by slot, so its count and the drilldown can disagree. T5 catches this only if the data it picks has NULL slots.
- **Old data:** existing week values are corrected only for sessions the merge processes again. AOI sessions below the merge's last processed ID are not added. Customers probably need a full rebuild or backfill.
- **NULL `SubtestName`:** the label `TestName + ': ' + SubtestName` becomes NULL.
- **Deployment order:** the dashboards now pass `@plants`. A customer database with the old procedure would get a "too many arguments" error.

### Not tested
- `OLAP_BI_RetestedSerials_WO` is missing from `training`.
- Customer versions (Scanfil, Google, Flex, Emerson, TDK Lambda, Technosert, Scanfil Atlanta) were not tested. Their diffs were only partly reviewed.
- The date-aware Testing Stations list, the drilldown clicks on chart bars, the Result File help text and the "Custom" resolution have no test.
