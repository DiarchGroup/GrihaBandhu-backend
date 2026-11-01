-- READ ONLY; PostgreSQL 16+ is required for pg_input_is_valid.
-- Aggregate output only: no prompts, names, raw timestamps, identifiers or binary keys.
-- No cleanup, constraint validation, type conversion or production execution is authorized here.
BEGIN TRANSACTION READ ONLY;

SELECT count(*) AS orphan_message_count
FROM planner_messages AS message
LEFT JOIN planner_sessions AS session ON session.id = message.session_id
WHERE session.id IS NULL;

WITH legacy_dates AS (
  SELECT 'planner_sessions'::text AS source, created_at FROM planner_sessions
  UNION ALL SELECT 'planner_messages', created_at FROM planner_messages
  UNION ALL SELECT 'planner_images', created_at FROM planner_images
)
SELECT source,
  count(*) AS total_rows,
  count(*) FILTER (WHERE btrim(created_at) = '') AS empty_rows,
  count(*) FILTER (WHERE NOT pg_input_is_valid(created_at, 'timestamp with time zone')) AS invalid_rows,
  count(*) FILTER (WHERE created_at !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$') AS noncanonical_or_missing_zone_rows
FROM legacy_dates GROUP BY source ORDER BY source;

SELECT count(*) AS duplicate_timestamp_groups FROM (
  SELECT session_id, created_at FROM planner_messages
  GROUP BY session_id, created_at HAVING count(*) > 1
) AS duplicate_message_times;

ROLLBACK;
