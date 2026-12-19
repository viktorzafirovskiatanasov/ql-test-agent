-- AI-generated, review before relying on it
DECLARE @n nvarchar(100) = N'Retested Serials plant filter';
IF NOT EXISTS (SELECT 1 FROM sys.parameters WHERE object_id = OBJECT_ID('dbo.OLAP_BI_RetestedSerials') AND name = '@plants')
BEGIN
  SELECT @n AS TestName, 0 AS Passed, 'dbo.OLAP_BI_RetestedSerials has no @plants parameter; the dashboard call with 6 arguments will fail (change missing or not deployed)' AS Detail;
  RETURN;
END

DECLARE @d1 date, @d2 date;
SELECT @d2 = MAX([Day]) FROM dbo.OLAP_RetestsTimeLine WHERE [Day] <= '20261231';
SET @d1 = DATEADD(DAY, -30, @d2);
IF @d2 IS NULL
BEGIN
  SELECT @n AS TestName, 0 AS Passed, 'Cannot verify: OLAP_RetestsTimeLine is empty' AS Detail;
  RETURN;
END

SELECT DISTINCT SN, [Plant Name] pl, [Process Name] pr, ID
INTO #b
FROM dbo.OLAP_RetestsTimeLine
WHERE [Day] BETWEEN @d1 AND @d2
  AND [Process Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Process' AND EntityID IS NOT NULL)
  AND [Assembly Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Assy' AND EntityID IS NOT NULL)
  AND [Station Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Testing Station' AND EntityID IS NOT NULL)
  AND SN NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'SN' AND EntityID IS NOT NULL);

DECLARE @plant nvarchar(255);
SELECT TOP (1) @plant = x.pl
FROM (SELECT pl, SN, pr FROM #b GROUP BY pl, SN, pr HAVING COUNT(SN) >= 2) x
GROUP BY x.pl ORDER BY COUNT(*) DESC;
IF @plant IS NULL
BEGIN
  SELECT @n AS TestName, 0 AS Passed, 'Cannot verify: no retested serials in the last 30 days of data' AS Detail;
  RETURN;
END

DECLARE @f nvarchar(25) = CONVERT(nvarchar(10), @d1, 105), @t nvarchar(25) = CONVERT(nvarchar(10), @d2, 105);
DECLARE @pr nvarchar(max), @as nvarchar(max), @st nvarchar(max), @pl nvarchar(max) = N'''' + REPLACE(@plant, '''', '''''') + N'''';
SET @pr = STUFF((SELECT DISTINCT N',''' + REPLACE([Process Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');
SET @as = STUFF((SELECT DISTINCT N',''' + REPLACE([Assembly Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');
SET @st = STUFF((SELECT DISTINCT N',''' + REPLACE([Station Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');

CREATE TABLE #one (SN nvarchar(255) COLLATE DATABASE_DEFAULT, pr nvarchar(255) COLLATE DATABASE_DEFAULT);
CREATE TABLE #none (SN nvarchar(255), pr nvarchar(255));
CREATE TABLE #all (SN nvarchar(255), pr nvarchar(255));

BEGIN TRY
  INSERT INTO #one EXEC dbo.OLAP_BI_RetestedSerials @f, @t, @pr, @as, @st, @pl;
  INSERT INTO #none EXEC dbo.OLAP_BI_RetestedSerials @f, @t, @pr, @as, @st, N'''__ql_no_such_plant__''';
  INSERT INTO #all EXEC dbo.OLAP_BI_RetestedSerials @f, @t, @pr, @as, @st;

  DECLARE @exp int, @expAll int, @act int, @extra int, @cNone int, @cAll int;
  SELECT @exp = COUNT(*) FROM (SELECT SN, pr FROM #b WHERE pl = @plant GROUP BY SN, pr HAVING COUNT(SN) >= 2) x;
  SELECT @expAll = COUNT(*) FROM (SELECT SN, pr FROM #b GROUP BY SN, pr HAVING COUNT(SN) >= 2) x;
  SELECT @act = COUNT(*) FROM #one;
  SELECT @extra = COUNT(*) FROM (SELECT SN, pr FROM #one EXCEPT SELECT SN, pr FROM #b WHERE pl = @plant GROUP BY SN, pr HAVING COUNT(SN) >= 2) x;
  SELECT @cNone = COUNT(*) FROM #none;
  SELECT @cAll = COUNT(*) FROM #all;

  SELECT @n AS TestName,
         CASE WHEN @act = @exp AND @extra = 0 AND @cNone = 0 AND @cAll = @expAll THEN 1 ELSE 0 END AS Passed,
         'plant=' + @plant + ', ' + @f + '..' + @t + ': one plant actual=' + CAST(@act AS varchar(12)) + ' expected=' + CAST(@exp AS varchar(12)) + ', unexpected rows=' + CAST(@extra AS varchar(12)) + ', unknown plant=' + CAST(@cNone AS varchar(12)) + ' (expected 0), no plant arg=' + CAST(@cAll AS varchar(12)) + ' expected=' + CAST(@expAll AS varchar(12)) AS Detail;
END TRY
BEGIN CATCH
  SELECT @n AS TestName, 0 AS Passed, ERROR_MESSAGE() AS Detail;
END CATCH
