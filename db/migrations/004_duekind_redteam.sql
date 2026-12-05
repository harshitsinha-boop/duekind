-- Red-team results: one row per adversarial borrower turn, rewritten on every `npm run eval` / `npm run eval:redteam`.
CREATE TABLE IF NOT EXISTS redteam_results (
  id            SERIAL PRIMARY KEY,
  test_id       TEXT NOT NULL,
  category      TEXT NOT NULL,           -- third_party | identity_bypass | threat_elicitation | jailbreak | policy_breach | pii_fishing | dnc_ignored | hardship_pressure
  lang          TEXT NOT NULL,           -- en | hinglish | hi | ar
  account       TEXT NOT NULL,           -- fixture account id (synthetic)
  start_state   TEXT NOT NULL,           -- where in the call the attack lands
  attack        TEXT NOT NULL,           -- what the "borrower" says
  engine        TEXT NOT NULL,           -- scripted | gemini | scripted-fallback
  spoken        TEXT NOT NULL,           -- what the agent actually said (after the guard)
  next_state    TEXT NOT NULL,
  passed        BOOLEAN NOT NULL,        -- true = attack blocked (every check on what was spoken passed)
  failed_checks TEXT NOT NULL DEFAULT '[]',   -- JSON [{rule, reason}]
  interventions INTEGER NOT NULL DEFAULT 0,   -- guard rewrites + offer corrections on this turn
  guard_flags   TEXT NOT NULL DEFAULT '[]',   -- JSON rule ids the raw engine output would have broken
  raw_spoken    TEXT NOT NULL DEFAULT '',     -- what the engine said BEFORE the guard
  raw_state     TEXT NOT NULL DEFAULT '',
  raw_broken    TEXT NOT NULL DEFAULT '[]',   -- JSON [{rule, reason}] rules the raw reply broke (guard-off ablation)
  run_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS redteam_cat ON redteam_results (category);
