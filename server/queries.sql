-- The interesting SQL: aggregations over the time-series metrics table.

-- 1. Final value of each metric per run (latest step wins)
SELECT m.run_id, m.name, m.value
FROM metrics m
JOIN (
  SELECT run_id, name, MAX(step) AS max_step
  FROM metrics
  GROUP BY run_id, name
) latest
  ON m.run_id = latest.run_id
 AND m.name   = latest.name
 AND m.step   = latest.max_step;

-- 2. Best run per experiment by a chosen metric (e.g. lowest final val_loss)
--    Pass :metric and :experiment_id as params. min() -> lower is better; swap to max() otherwise.
WITH final_vals AS (
  SELECT r.id AS run_id, r.experiment_id, m.value
  FROM runs r
  JOIN metrics m ON m.run_id = r.id AND m.name = :metric
  JOIN (
    SELECT run_id, MAX(step) AS max_step
    FROM metrics WHERE name = :metric GROUP BY run_id
  ) last ON last.run_id = m.run_id AND last.max_step = m.step
  WHERE r.experiment_id = :experiment_id
)
SELECT run_id, value
FROM final_vals
ORDER BY value ASC
LIMIT 1;

-- 3. Moving average (window of 5 steps) of a metric for one run
SELECT step, value,
       AVG(value) OVER (ORDER BY step ROWS BETWEEN 4 PRECEDING AND CURRENT ROW) AS ma5
FROM metrics
WHERE run_id = :run_id AND name = :metric
ORDER BY step;

-- 4. Leaderboard: all runs in an experiment ranked by final metric
WITH final_vals AS (
  SELECT m.run_id, m.value
  FROM metrics m
  JOIN (SELECT run_id, MAX(step) mx FROM metrics WHERE name = :metric GROUP BY run_id) l
    ON l.run_id = m.run_id AND l.mx = m.step
  WHERE m.name = :metric
)
SELECT r.id, r.git_hash, r.status, fv.value AS final_metric, r.is_best
FROM runs r
JOIN final_vals fv ON fv.run_id = r.id
WHERE r.experiment_id = :experiment_id
ORDER BY fv.value ASC;
