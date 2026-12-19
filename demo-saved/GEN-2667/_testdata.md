## Test database `training` on localhost\SQL2016 (SQL Server 2016: no STRING_AGG, TRIM, CONCAT_WS)

### training.dbo.Processes
Columns: ID,Name,Description,Group,ProcessOrder,PlantID,ParentProcess
```
47|Programming Process|Programming Process|Programming Process|10|325685|NULL
46|SMT CH|SMT CH|SMT CH|10|325680|NULL
45|FCT|FCT|FCT|10|325680|NULL
43|CPK|CPK|CPK|10|337791|NULL
42|Repairs|Repairs|Repairs|10|337786|NULL
41|Placement|Placement|Placement|10|337781|NULL
40|AOI|AOI|AOI|10|337786|NULL
39|FCT|FCT|FCT|10|337781|NULL
```

### training.dbo.Assemblies
Columns: ID,Name,PN,Description,Date_Time,CustomerID,SNFormat,WOSNFormat,Opportunities,Properties,StandardTime,StandardTimeNotes
```
1420|Results NA|Results NA|Results NA|2021-12-13 13:47:51.87|1211|NULL
1419|StDev zero|StDev zero|StDev zero|2021-12-13 13:47:45.72|1211|NULL
1418|CP/CPK zero|CP/CPK zero|CP/CPK zero|2021-12-13 13:47:39.22|1211|NULL
1417|65VSF4-PCBA-M01_cs-Ess-BOTTOM|65VSF4-PCBA-M01_cs-Ess-BOTTOM|65VSF4-PCBA-M01_cs-Ess-BOTTOM|2021-04-14 10:25:17.00|1211|NULL
1416|65VSF4-PCBA-M01_cs_PROTO_SL|65VSF4-PCBA-M01_cs_PROTO_SL|65VSF4-PCBA-M01_cs_PROTO_SL|2021-04-13 14:08:56.00|1211|NULL
1415|Z234d00c020|Z234d00c020|Z234d00c020|2021-04-13 12:11:39.00|1211|NULL
1414|65VSF4-PCBA-M01_ps_PROTO_SL|65VSF4-PCBA-M01_ps_PROTO_SL|65VSF4-PCBA-M01_ps_PROTO_SL|2021-04-13 11:51:15.00|1211|NULL
1413|Z234d00-020_cs|Z234d00-020_cs|Z234d00-020_cs|2021-04-13 10:09:45.00|1211|NULL
```

### training.dbo.ATEs
Columns: ID,Name,Description,CustomerID,Active,DiQTY,DiFY,Note,Autocreated,Username
```
1140|Codex Manual Test Station|Local manual testing seed|1|1|NULL|NULL
130|CPK|CPK|1|1|NULL|NULL
129|O1M2-X3s|O1M2-X3s|1211|1|NULL|NULL
128|O1M1-X4is|O1M1-X4is|1211|1|NULL|NULL
127|O1M1_X4|O1M1_X4|1211|1|NULL|NULL
```

### QLGDB.dbo.Plants
Columns: ID,Name,Plant_Description,CompanyID
```
337791|CPK|CPK|27854
337790|Default Plant|Default Plant|27854
337789|Auto-Created plant|Auto-Created plant|27854
337788|Routing testing|Routing testing|27854
337787|test|test|27854
337786|Demo Manual Testing|Demo Manual Testing|27854
337785|safenet|safenet|27854
337784|Tony factory |Tony factory |27854
```

### training.dbo.TestSessions
Columns: ID,SN,Status,AssemblyID,Date_Time,ProcessID,Slot,UserID,AteID
Period with data (min, max, rows, rows in the 30 days before max):
```
2025-07-01 00:00:00|2026-12-31 23:23:04|825662|64195
```
A test that needs data should use a period inside this range, not the current date.

### Changed procedures in the test database
- `IT_MergeOLTPandOLAP_RetestsTimeLine`: exists (@from_tsid int, @to_tsid int, @need_to_truncate bit)
- `OLAP_BI_FailedSerialsPerTest_Retests_Optimized`: exists (@From nvarchar, @To nvarchar, @Plants nvarchar, @Processes nvarchar, @ate_assy nvarchar, @Test nvarchar, @Slots nvarchar)
- `OLAP_BI_RetestedSerials`: exists (@from nvarchar, @to nvarchar, @processes nvarchar, @assemblies nvarchar, @ates nvarchar)
- `OLAP_BI_RetestsTimeLine`: exists (@from nvarchar, @to nvarchar, @resolution nvarchar, @plants nvarchar, @processes nvarchar, @assemblies nvarchar, @ates nvarchar, @output nvarchar)
- `OLAP_BI_RetestedSerials_WO`: MISSING