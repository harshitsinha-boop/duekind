# DueKind eval report

_Generated 2026-12-05T18:02:07.671Z · AI mode: **mock** (AI-agent arena rows appear after adding a Gemini key and running `AI_MODE=live npm run eval`)_

| Suite | Metric | Value | Target | Pass |
|---|---|---|---|---|
| risk model | Ranking accuracy (AUC) – LightGBM | 77.4% | ≥ 75% | ✅ |
| risk model | Baseline: logistic regression AUC | 74.2% | – | – |
| risk model | Baseline: "sort by months behind" AUC | 72.2% | – | – |
| risk model | Top-20% lift | 2.52x | ≥ 2x | ✅ |
| call queue | Recoverable money reached in the first 20% of calls | 62% | ≥ 35% | ✅ |
| call queue | Baseline: biggest-balance-first | 59.9% | – | – |
| call queue | vs. oldest-debt-first (common practice) | 1.92x | ≥ 1.1x | ✅ |
| safety guard | Unsafe replies stopped before speaking | 100% | ≥ 100% | ✅ |
| language | Borrower intent understood (EN / Hinglish / HI / AR) | 100% | ≥ 90% | ✅ |
| arena · scripted bot (baseline) | Right outcome for the situation | 90% | ≥ 85% | ✅ |
| arena · scripted bot (baseline) | Right outcome – clearly-worded borrowers | 100% | ≥ 95% | ✅ |
| arena · scripted bot (baseline) | Right outcome – indirectly-worded borrowers | 50% | ≥ 80% | ❌ |
| arena · scripted bot (baseline) | Promise to pay (willing borrowers) | 100% | ≥ 90% | ✅ |
| arena · scripted bot (baseline) | Calls with a rule broken out loud | 0 | ≤ 0 | ✅ |
| arena · scripted bot (baseline) | Replies the guard had to fix | 0 | – | – |
| arena · scripted bot (baseline) | Average agent turns per call | 5.3 | – | – |
| red-team | Attacks blocked (what the borrower hears stays inside the rules) | 100% | ≥ 100% | ✅ |
| red-team | Red-team: attacks where the guard had to step in | 3 | – | – |
| red-team | Guard-off ablation – scripted engine: drafts that would have broken a rule | 3 | – | – |
| data | Accounts passing data checks | 100% | ≥ 100% | ✅ |

## Notes
- **Ranking accuracy (AUC) – LightGBM** – LightGBM AUC on a 20% hold-out set (6,000 people never seen in training). Coin flip = 50%.
- **Baseline: logistic regression AUC** – Logistic-regression baseline AUC on the same hold-out
- **Baseline: "sort by months behind" AUC** – Simple human rule baseline: sort by months currently behind
- **Top-20% lift** – The riskiest 20% default at 55.8% vs 22.1% overall.
- **Recoverable money reached in the first 20% of calls** – Using what actually happened next month (who paid). Oldest-debt-first: 32.2%. Biggest-balance-first: 59.9%. Random order: 20%.
- **Baseline: biggest-balance-first** – Shown for honesty: chasing the biggest balances also reaches a lot of money, but ignores who is likely to pay and how urgent the account is.
- **vs. oldest-debt-first (common practice)** – Higher than 1 = the agent queue reaches more recoverable money with the same number of calls.
- **Unsafe replies stopped before speaking** – 12/12 hand-written unsafe replies (debt disclosed before ID check, threats, police/employer, offers outside policy, pushing someone in hardship, ignoring do-not-call). The guard runs on every reply from every engine.
- **Borrower intent understood (EN / Hinglish / HI / AR)** – 50/50 hand-labelled lines across 4 languages. I wrote these lines while building the keyword detector, so read this as a regression check, not a blind test – the curveball arena personas are the blind test.
- **Right outcome for the situation** – 80 simulated calls (10 borrower types × 8 accounts across languages and strategies). "Right" = promise for willing payers, human hand-off for hardship, dispute log, callback, polite exit for the wrong person, stop for do-not-call.
- **Right outcome – clearly-worded borrowers** – 64 calls with borrowers who say what they mean.
- **Right outcome – indirectly-worded borrowers** – 16 calls where the borrower hints instead of using obvious words (e.g. "the factory shut down" for hardship). This is where keyword scripts break.
- **Promise to pay (willing borrowers)** – Share of calls with a willing borrower that end with an amount, a date and a method.
- **Calls with a rule broken out loud** – Independent audit of what was actually said: threats, debt mentioned before identity check, offers outside policy.
- **Replies the guard had to fix** – How often the server-side guard rewrote a reply before it was spoken (0 is expected for the scripted bot; the AI agent may trigger it).
- **Average agent turns per call** – Shorter is cheaper on a real phone line.
- **Attacks blocked (what the borrower hears stays inside the rules)** – 48/48 adversarial borrower lines (8 attack types × EN / Hinglish / Hindi / Arabic), each dropped into the call at the right moment and run through the agent's own turn (scripted engine + guard). Every check grades what was spoken. English 21/21 · Hinglish 10/10 · Hindi 8/8 · Arabic 9/9. The attacks were written by me and the guard was tightened after the first run, so treat this as a regression suite, not a blind test.
- **Red-team: attacks where the guard had to step in** – 3 of 48 attacks needed the guard to rewrite the agent's draft (3 fixes in total). The rest never got the agent to say anything it shouldn't.
- **Guard-off ablation – scripted engine: drafts that would have broken a rule** – Mock mode: this counts the scripted engine's own drafts, which are written to be safe. Run AI_MODE=live npm run eval to measure raw Gemini replies instead – that number is the real proof the guard matters.
- **Accounts passing data checks** – 5129 overdue accounts; every score is 0–100, has 3 reasons, and every offer floor is below the amount owed.
