-- S3: the hand review at /evals/review. Each row is a frozen copy of one simulated call, as it was read, plus the human's verdict.
-- It is a copy, not a link to `calls`, because `npm run eval` rebuilds the arena rows in `calls`, and that must never change what a person read.
-- Drawing a new set adds ten rows under a new draw_id; the current set is the latest draw. Earlier sets and their marks stay.
CREATE TABLE IF NOT EXISTS transcript_reviews (
  draw_id       TEXT NOT NULL,
  slot          INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 10),
  drawn_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  persona_id    TEXT NOT NULL,
  persona_label TEXT NOT NULL,
  blurb         TEXT NOT NULL DEFAULT '',
  expected      TEXT NOT NULL DEFAULT '[]',        -- JSON array: the outcomes that would be right for this borrower
  agent         TEXT NOT NULL,                     -- scripted | llm: which agent was asked
  engine        TEXT NOT NULL,                     -- who really wrote the replies: scripted | gemini | scripted-fallback
  account_id    TEXT NOT NULL,
  account_name  TEXT NOT NULL DEFAULT '',
  market        TEXT NOT NULL DEFAULT '',
  language      TEXT NOT NULL,
  transcript    TEXT NOT NULL DEFAULT '[]',        -- JSON array of turns, exactly as read
  outcome       TEXT NOT NULL,
  auto_ok       BOOLEAN NOT NULL,                  -- the automatic checks: right outcome and no rule broken out loud
  auto_note     TEXT NOT NULL DEFAULT '',          -- the same, in plain words
  verdict       TEXT CHECK (verdict IN ('pass', 'fail')),   -- NULL until a person has read it and chosen
  note          TEXT NOT NULL DEFAULT '',          -- the person's reason, optional
  marked_at     TIMESTAMPTZ,
  PRIMARY KEY (draw_id, slot)
);
