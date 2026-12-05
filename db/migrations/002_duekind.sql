-- DueKind domain tables. accounts/payment_history/model_metrics are loaded from data/processed/*.csv.
CREATE TABLE IF NOT EXISTS accounts (
  id                      TEXT PRIMARY KEY,
  name                    TEXT NOT NULL,
  phone_masked            TEXT NOT NULL,
  market                  TEXT NOT NULL,            -- IN | AE
  city                    TEXT NOT NULL,
  language                TEXT NOT NULL,            -- en | hinglish | hi | ar
  verify_year             INTEGER NOT NULL,         -- birth year used for identity check (demo hint shown in UI)
  product                 TEXT NOT NULL,
  currency                TEXT NOT NULL,            -- INR | AED
  credit_limit            DOUBLE PRECISION NOT NULL,
  amount_due              DOUBLE PRECISION NOT NULL, -- in the account's currency
  amount_due_inr          DOUBLE PRECISION NOT NULL, -- for portfolio totals
  months_behind           INTEGER NOT NULL,
  dpd_bucket              TEXT NOT NULL,
  strategy                TEXT NOT NULL,
  human_review            INTEGER NOT NULL,
  offer_min_first_payment DOUBLE PRECISION NOT NULL,
  offer_max_installments  INTEGER NOT NULL,
  offer_max_discount_pct  DOUBLE PRECISION NOT NULL,
  risk_score              DOUBLE PRECISION NOT NULL, -- 0-100 chance of default next month (out-of-fold model score)
  p_pay                   DOUBLE PRECISION NOT NULL,
  expected_recovery       DOUBLE PRECISION NOT NULL,
  driver_1                TEXT NOT NULL,
  driver_2                TEXT NOT NULL,
  driver_3                TEXT NOT NULL,
  months_late_6m          INTEGER NOT NULL,
  utilisation             DOUBLE PRECISION NOT NULL,
  zero_pay_months_3m      INTEGER NOT NULL,
  defaulted_next_month    INTEGER NOT NULL,          -- ground truth, used only by evals
  priority_score          DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS accounts_priority ON accounts (priority_score DESC);

CREATE TABLE IF NOT EXISTS payment_history (
  account_id  TEXT NOT NULL,
  months_ago  INTEGER NOT NULL,
  status      INTEGER NOT NULL,   -- -2/-1/0 = paid on time / no use, 1..9 = months late
  bill        DOUBLE PRECISION NOT NULL,
  paid        DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_history_acct ON payment_history (account_id);

CREATE TABLE IF NOT EXISTS model_metrics (
  metric  TEXT PRIMARY KEY,
  value   DOUBLE PRECISION NOT NULL,
  detail  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS calls (
  id                 TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL,
  source             TEXT NOT NULL,           -- live | arena | bolna
  engine             TEXT NOT NULL,           -- text | browser | bolna-web | bolna-phone | arena
  agent_kind         TEXT NOT NULL,           -- scripted | llm | bolna
  persona            TEXT,
  language           TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'completed',
  transcript         TEXT NOT NULL DEFAULT '[]',   -- JSON array of turns
  outcome            TEXT,
  promise_amount     DOUBLE PRECISION,
  promise_date       TEXT,
  promise_method     TEXT,
  objection          TEXT,
  sentiment          TEXT,
  compliance_flags   TEXT NOT NULL DEFAULT '[]',   -- JSON array of rule ids broken (should stay empty)
  blocked_replies    INTEGER NOT NULL DEFAULT 0,   -- replies the guard rewrote before they were spoken
  offers_corrected   INTEGER NOT NULL DEFAULT 0,   -- offers outside policy that were caught
  turns              INTEGER NOT NULL DEFAULT 0,
  summary            TEXT,
  crm_note           TEXT,
  whatsapp           TEXT,
  next_action        TEXT,
  bolna_execution_id TEXT,
  recording_url      TEXT,
  cost_usd           DOUBLE PRECISION,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS calls_created ON calls (created_at DESC);
CREATE INDEX IF NOT EXISTS calls_exec ON calls (bolna_execution_id);

CREATE TABLE IF NOT EXISTS live_call_quota (
  day    TEXT PRIMARY KEY,
  used   INTEGER NOT NULL DEFAULT 0
);
