-- Export the entries a terminal review of Home story grouping judges on real news: the last 7
-- days of ONE Miniflux user, as a single JSON array (one row, one column, '[]' when empty) with
-- keys id, feed_id, published_at, title, source (feed title) and site (feed site_url), ordered
-- by entry id. `scripts/story-calibration-review.js` reads that array from a file kept OUTSIDE
-- this repository.
--
-- Read only: one SELECT, no psql meta-commands, no writes. The output is private reading data
-- (real titles): do not commit it, do not paste it into issues. Run it against your own
-- Miniflux database, for example:
--   psql "$MINIFLUX_DATABASE_URL" -v ON_ERROR_STOP=1 -t -A -f scripts/story-calibration-export.sql > ~/story-check/entries.json
WITH period_entries AS (
  -- Entries of the last 7 days, not in the future, not removed. `status` is cast to text so
  -- newer Miniflux versions without the 'removed' enum value still work.
  SELECT e.id, e.feed_id, e.user_id, e.published_at, e.title
  FROM entries e
  WHERE e.published_at >= now() - interval '7 days'
    AND e.published_at <= now()
    AND e.status::text <> 'removed'
),
chosen_user AS (
  -- The one user with the most entries in the period (tie: lowest id). Two users subscribed to
  -- the same feed would otherwise look like two sources.
  SELECT user_id
  FROM period_entries
  GROUP BY user_id
  ORDER BY count(*) DESC, user_id ASC
  LIMIT 1
)
SELECT COALESCE(
  json_agg(
    json_build_object(
      'id', e.id,
      'feed_id', e.feed_id,
      'published_at', e.published_at,
      'title', e.title,
      'source', f.title,
      'site', f.site_url
    ) ORDER BY e.id
  ),
  '[]'::json
) AS entries
FROM entries e
JOIN feeds f ON f.id = e.feed_id
JOIN categories c ON c.id = f.category_id
CROSS JOIN chosen_user u
WHERE e.user_id = u.user_id
  AND e.published_at >= now() - interval '7 days'
  AND e.published_at <= now()
  AND e.status::text <> 'removed'
  AND NOT COALESCE(f.hide_globally, false)
  AND NOT COALESCE(c.hide_globally, false);
