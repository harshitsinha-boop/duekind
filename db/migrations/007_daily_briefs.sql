-- One row per daily collections brief, so /automations can show the latest one next to the messages it sent.
CREATE TABLE IF NOT EXISTS daily_briefs (
  id          SERIAL PRIMARY KEY,
  for_day     TEXT NOT NULL,
  trigger     TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A scheduled run is sent once per day even if the scheduler fires twice. Manual runs are never blocked.
CREATE UNIQUE INDEX IF NOT EXISTS daily_briefs_cron_day ON daily_briefs (for_day) WHERE trigger = 'cron';

CREATE INDEX IF NOT EXISTS daily_briefs_created ON daily_briefs (created_at DESC);
