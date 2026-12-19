-- AI-generated, review before relying on it
DECLARE @n nvarchar(100) = N'Merge includes AOI sessions';
DECLARE @to int, @from int, @expected int, @missing int;

SELECT @to = MAX(ts.ID)
FROM dbo.TestSessions ts
INNER JOIN dbo.Processes p ON p.ID = ts.ProcessID
INNER JOIN QLGDB.dbo.Plants pl ON pl.ID = p.PlantID
INNER JOIN dbo.Assemblies a ON a.ID = ts.AssemblyID
INNER JOIN dbo.ATEs t ON t.ID = ts.AteID
WHERE p.[Name] = 'AOI';

IF @to IS NULL
BEGIN
  SELECT @n AS TestName, 0 AS Passed, 'Cannot verify: no AOI test sessions in this database' AS Detail;
  RETURN;
END
SET @from = @to - 3000;

BEGIN TRY
  EXEC dbo.IT_MergeOLTPandOLAP_RetestsTimeLine @from, @to, 0;

  SELECT @expected = COUNT(*),
         @missing = SUM(CASE WHEN o.ID IS NULL THEN 1 ELSE 0 END)
  FROM dbo.TestSessions ts
  INNER JOIN dbo.Processes p ON p.ID = ts.ProcessID
  INNER JOIN QLGDB.dbo.Plants pl ON pl.ID = p.PlantID
  INNER JOIN dbo.Assemblies a ON a.ID = ts.AssemblyID
  INNER JOIN dbo.ATEs t ON t.ID = ts.AteID
  LEFT JOIN dbo.OLAP_RetestsTimeLine o ON o.ID = ts.ID
  WHERE ts.ID > @from AND ts.ID <= @to
    AND p.[Name] = 'AOI'
    AND ts.SN NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'SN' AND EntityID IS NOT NULL)
    AND pl.[Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Plant' AND EntityID IS NOT NULL)
    AND p.[Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Process' AND EntityID IS NOT NULL)
    AND a.[Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Assy' AND EntityID IS NOT NULL)
    AND t.[Name] NOT IN (SELECT EntityID FROM dbo.Exclude WHERE EntityType = 'Testing station' AND EntityID IS NOT NULL);

  SELECT @n AS TestName,
         CASE WHEN @expected > 0 AND @missing = 0 THEN 1 ELSE 0 END AS Passed,
         'ID range ' + CAST(@from AS varchar(12)) + '-' + CAST(@to AS varchar(12)) + ': eligible AOI sessions=' + CAST(@expected AS varchar(12)) + ', missing from OLAP_RetestsTimeLine=' + CAST(ISNULL(@missing, 0) AS varchar(12)) + ' (expected 0)' AS Detail;
END TRY
BEGIN CATCH
  SELECT @n AS TestName, 0 AS Passed, ERROR_MESSAGE() AS Detail;
END CATCH
