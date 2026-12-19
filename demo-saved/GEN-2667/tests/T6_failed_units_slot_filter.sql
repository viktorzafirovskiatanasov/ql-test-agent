-- AI-generated, review before relying on it
SET NOCOUNT ON;
DECLARE @n nvarchar(100) = N'Failed Units by Test: slot filter';
DECLARE @d1 date, @d2 date;
SELECT @d2 = MAX([Day]) FROM dbo.OLAP_RetestsTimeLine WHERE [Day] <= '20261231';
SET @d1 = DATEADD(DAY, -90, @d2);

SELECT [Station Name] st, [Assembly Name] asy, SN
INTO #r
FROM dbo.OLAP_RetestsTimeLine
WHERE [Day] BETWEEN @d1 AND @d2
GROUP BY [Station Name], [Assembly Name], SN, [Process Name]
HAVING COUNT(ID) > 1;

DECLARE @ate nvarchar(255), @assy nvarchar(255), @slot int, @ateId int, @assyId int;
SELECT TOP (1) @ate = r.st, @assy = r.asy, @slot = d.Slot
FROM #r r
INNER JOIN dbo.OLAP_TestsDetails_Optimized d ON d.SN = r.SN
WHERE d.[Date] BETWEEN @d1 AND @d2 AND d.[Test Session Status] = 0 AND d.[Test Status] = 0 AND d.Slot IS NOT NULL
  AND d.Station = (SELECT TOP (1) ID FROM dbo.ATEs WHERE Name = r.st)
  AND d.Assembly = (SELECT TOP (1) ID FROM dbo.Assemblies WHERE Name = r.asy)
  AND CHARINDEX(' / ', r.st) = 0 AND CHARINDEX('''', r.st + r.asy) = 0
GROUP BY r.st, r.asy, d.Slot
ORDER BY COUNT(*) DESC;

IF @ate IS NULL
BEGIN
  SELECT @n AS TestName, 0 AS Passed, 'Cannot verify: no retested unit with a failed test and a slot value in the last 90 days of data' AS Detail;
  RETURN;
END
SELECT TOP (1) @ateId = ID FROM dbo.ATEs WHERE Name = @ate;
SELECT TOP (1) @assyId = ID FROM dbo.Assemblies WHERE Name = @assy;

SELECT MIN([Test Session ID]) sid
INTO #fs
FROM dbo.OLAP_TestsDetails_Optimized
WHERE [Date] BETWEEN @d1 AND @d2 AND Station = @ateId AND Assembly = @assyId AND [Test Session Status] = 0 AND Slot = @slot
  AND SN IN (SELECT SN FROM #r WHERE st = @ate AND asy = @assy)
GROUP BY SN, [Process];

SELECT f.sid, MIN(d.[Test ID]) tid
INTO #ft
FROM #fs f INNER JOIN dbo.OLAP_TestsDetails_Optimized d ON d.[Test Session ID] = f.sid
WHERE d.[Test Status] = 0 AND d.Slot = @slot
GROUP BY f.sid;

DECLARE @test nvarchar(max), @exp int;
SELECT TOP (1) @test = CASE WHEN t.SubtestName = 'na' THEN t.TestName ELSE t.TestName + ': ' + t.SubtestName END
FROM #ft f INNER JOIN dbo.Tests t ON t.ID = f.tid
WHERE t.SubtestName IS NOT NULL
GROUP BY t.TestName, t.SubtestName
ORDER BY COUNT(*) DESC;

SELECT @exp = COUNT(*)
FROM #ft f
INNER JOIN dbo.OLAP_TestsDetails_Optimized d ON d.[Test Session ID] = f.sid AND d.[Test ID] = f.tid AND d.Slot = @slot
INNER JOIN dbo.Tests t ON t.ID = f.tid
WHERE CASE WHEN t.SubtestName = 'na' THEN t.TestName ELSE t.TestName + ': ' + t.SubtestName END = @test;

DECLARE @f nvarchar(25) = CONVERT(nvarchar(10), @d1, 105), @t nvarchar(25) = CONVERT(nvarchar(10), @d2, 105);
DECLARE @pl nvarchar(max), @pr nvarchar(max), @sl nvarchar(max), @aa nvarchar(max) = @ate + N' / ' + @assy;
SET @pl = STUFF((SELECT DISTINCT N',''' + REPLACE([Plant Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');
SET @pr = STUFF((SELECT DISTINCT N',''' + REPLACE([Process Name], '''', '''''') + N'''' FROM dbo.OLAP_RetestsTimeLine WHERE [Day] BETWEEN @d1 AND @d2 FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 1, '');
SET @sl = N'''' + CAST(@slot AS nvarchar(20)) + N'''';

CREATE TABLE #res ([No] bigint, SN nvarchar(400), [Date] datetime2(2), Result nvarchar(400), LL nvarchar(400), HL nvarchar(400), MU nvarchar(400), TestName nvarchar(max));
CREATE TABLE #none ([No] bigint, SN nvarchar(400), [Date] datetime2(2), Result nvarchar(400), LL nvarchar(400), HL nvarchar(400), MU nvarchar(400), TestName nvarchar(max));

BEGIN TRY
  DECLARE @def nvarchar(max) = OBJECT_DEFINITION(OBJECT_ID('dbo.OLAP_BI_FailedSerialsPerTest_Retests_Optimized'));
  IF @def IS NULL OR CHARINDEX('SET NOCOUNT ON', @def) = 0 OR CHARINDEX('INSERT #sns', @def) = 0 OR CHARINDEX('EXEC (@query);', @def) = 0
  BEGIN
    SELECT @n AS TestName, 0 AS Passed, 'Cannot verify: procedure missing, not readable, or its text differs from what the test harness expects' AS Detail;
    RETURN;
  END
  SET @def = N'BEGIN ' + SUBSTRING(@def, CHARINDEX('SET NOCOUNT ON', @def), LEN(@def));
  SET @def = REPLACE(@def, N'INSERT #sns', N'');
  SET @def = REPLACE(@def, N'EXEC (@query);', N'SET @query = N''INSERT #sns '' + @query; EXEC (@query);');
  DECLARE @sig nvarchar(400) = N'@From nvarchar(25), @To nvarchar(25), @Plants nvarchar(max), @Processes nvarchar(max), @ate_assy nvarchar(max), @Test nvarchar(max), @Slots nvarchar(max)';

  INSERT INTO #res EXEC sys.sp_executesql @def, @sig, @f, @t, @pl, @pr, @aa, @test, @sl;
  INSERT INTO #none EXEC sys.sp_executesql @def, @sig, @f, @t, @pl, @pr, @aa, @test, N'''999999''';

  DECLARE @act int, @cNone int;
  SELECT @act = COUNT(*) FROM #res;
  SELECT @cNone = COUNT(*) FROM #none;

  SELECT @n AS TestName,
         CASE WHEN @exp > 0 AND @act = @exp AND @cNone = 0 THEN 1 ELSE 0 END AS Passed,
         LEFT(@aa + ', slot=' + CAST(@slot AS varchar(12)) + ', test=' + ISNULL(@test, 'none') + ': rows actual=' + CAST(@act AS varchar(12)) + ' expected=' + CAST(@exp AS varchar(12)) + ', nonexistent slot rows=' + CAST(@cNone AS varchar(12)) + ' (expected 0)', 1000) AS Detail;
END TRY
BEGIN CATCH
  SELECT @n AS TestName, 0 AS Passed, ERROR_MESSAGE() AS Detail;
END CATCH
