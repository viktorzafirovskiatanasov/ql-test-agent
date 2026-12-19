-- AI-generated, review before relying on it
DECLARE @n nvarchar(100) = N'Merge writes ISO week keys across New Year';
DECLARE @from int, @to int, @rows int, @bad int, @sample nvarchar(200);

SELECT @from = MIN(x.ID) - 1, @to = MAX(x.ID)
FROM (SELECT TOP (3000) ID FROM dbo.TestSessions
      WHERE Date_Time >= '20251229' AND Date_Time < '20260105'
      ORDER BY ID) x;

IF @to IS NULL
BEGIN
  SELECT @n AS TestName, 0 AS Passed, 'Cannot verify: no test sessions between 29-12-2025 and 04-01-2026' AS Detail;
  RETURN;
END
IF @to - @from > 50000 SET @to = @from + 50000;

BEGIN TRY
  EXEC dbo.IT_MergeOLTPandOLAP_RetestsTimeLine @from, @to, 0;

  SELECT @rows = COUNT(*),
         @bad = SUM(CASE WHEN ISNULL(o.[Week], '') <> '2026-01' THEN 1 ELSE 0 END),
         @sample = MAX(CASE WHEN ISNULL(o.[Week], '') <> '2026-01' THEN CONVERT(varchar(10), o.[Day], 120) + ' stored as ' + ISNULL(o.[Week], 'NULL') END)
  FROM dbo.OLAP_RetestsTimeLine o
  WHERE o.ID > @from AND o.ID <= @to
    AND o.[Day] >= '20251229' AND o.[Day] < '20260105';

  SELECT @n AS TestName,
         CASE WHEN @rows > 0 AND @bad = 0 THEN 1 ELSE 0 END AS Passed,
         'rows checked=' + CAST(@rows AS varchar(12)) + ', wrong week key=' + CAST(ISNULL(@bad, 0) AS varchar(12)) + ' (expected 0, key 2026-01)' + ISNULL('; example: ' + @sample, '') AS Detail;
END TRY
BEGIN CATCH
  SELECT @n AS TestName, 0 AS Passed, ERROR_MESSAGE() AS Detail;
END CATCH
