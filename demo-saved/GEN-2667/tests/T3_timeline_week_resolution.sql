-- AI-generated, review before relying on it
DECLARE @n nvarchar(100) = N'Weekly retests timeline across New Year';
DECLARE @d1 date = '20251217', @d2 date = '20260113';
DECLARE @fromId int, @toId int;

SELECT @fromId = MIN(ID) - 1, @toId = MAX(ID)
FROM dbo.TestSessions
WHERE Date_Time >= '20251217' AND Date_Time < '20260114';

IF @toId IS NULL
BEGIN
  SELECT @n AS TestName, 0 AS Passed, 'Cannot verify: no test sessions in 17-12-2025..13-01-2026' AS Detail;
  RETURN;
END

CREATE TABLE #act ([Date] nvarchar(50) COLLATE DATABASE_DEFAULT, Quantity int, Rate float);
CREATE TABLE #exp ([Date] nvarchar(50) COLLATE DATABASE_DEFAULT, Quantity int, Rate float);

BEGIN TRY
  EXEC dbo.IT_MergeOLTPandOLAP_RetestsTimeLine @fromId, @toId, 0;

  DECLARE @pl nvarchar(max), @pr nvarchar(max), @as nvarchar(max), @st nvarchar(max);
  SET @pl = STUFF((SELECT DISTINCT N',''' + REPLACE([Plant Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');
  SET @pr = STUFF((SELECT DISTINCT N',''' + REPLACE([Process Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');
  SET @as = STUFF((SELECT DISTINCT N',''' + REPLACE([Assembly Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');
  SET @st = STUFF((SELECT DISTINCT N',''' + REPLACE([Station Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');

  INSERT INTO #act
  EXEC dbo.OLAP_BI_RetestsTimeLine '17-12-2025', '13-01-2026', 'Week', @pl, @pr, @as, @st, 'Retests';

  ;WITH base AS (
    SELECT DATEADD(DAY, 3 - (DATEDIFF(DAY, '19000101', [Day]) % 7), [Day]) AS Thu, SN, [Process Name] p, [Assembly Name] a, [Station Name] s
    FROM dbo.OLAP_RetestsTimeLine
    WHERE [Day] BETWEEN @d1 AND @d2
      AND [Process Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Process' AND EntityID IS NOT NULL)
      AND [Plant Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Plant' AND EntityID IS NOT NULL)
      AND [Assembly Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Assy' AND EntityID IS NOT NULL)
      AND [Station Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Testing Station' AND EntityID IS NOT NULL)
  ), grp AS (
    SELECT CAST(YEAR(Thu) AS nvarchar(4)) + '-' + RIGHT('00' + CAST((DATEPART(DAYOFYEAR, Thu) - 1) / 7 + 1 AS nvarchar(2)), 2) AS wk, COUNT(*) AS c
    FROM base GROUP BY Thu, SN, p, a, s
  )
  INSERT INTO #exp
  SELECT wk, SUM(c - 1), ROUND(CAST(SUM(c - 1) AS float) / SUM(c) * 100, 2)
  FROM grp GROUP BY wk;

  DECLARE @keys nvarchar(max), @diff int, @total int, @detail nvarchar(max);
  SET @keys = STUFF((SELECT ',' + [Date] FROM #act ORDER BY [Date] FOR XML PATH('')), 1, 1, '');
  SELECT @diff = COUNT(*) FROM #act a FULL JOIN #exp e ON e.[Date] = a.[Date]
  WHERE a.[Date] IS NULL OR e.[Date] IS NULL AND a.Quantity <> 0 OR a.Quantity <> e.Quantity OR ABS(a.Rate - e.Rate) > 0.01;
  SELECT @total = ISNULL(SUM(Quantity), 0) FROM #exp;
  SET @detail = STUFF((SELECT '; ' + ISNULL(a.[Date], e.[Date]) + ' actual=' + ISNULL(CAST(a.Quantity AS varchar(12)), 'none') + ' expected=' + ISNULL(CAST(e.Quantity AS varchar(12)), 'none')
                       FROM #act a FULL JOIN #exp e ON e.[Date] = a.[Date] ORDER BY ISNULL(a.[Date], e.[Date]) FOR XML PATH('')), 1, 2, '');

  SELECT @n AS TestName,
         CASE WHEN @keys = '2025-51,2025-52,2026-01,2026-02,2026-03' AND @diff = 0 AND @total > 0 THEN 1 ELSE 0 END AS Passed,
         'keys=' + ISNULL(@keys, 'none') + ' (expected 2025-51..2026-03), differing weeks=' + CAST(@diff AS varchar(12)) + ', expected retests=' + CAST(@total AS varchar(12)) + '; ' + ISNULL(@detail, '') AS Detail;
END TRY
BEGIN CATCH
  SELECT @n AS TestName, 0 AS Passed, ERROR_MESSAGE() AS Detail;
END CATCH
