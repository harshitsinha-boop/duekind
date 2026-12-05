# DueKind – handoff to Claude Code (5 Dec 2026)

Read this first, then CLAUDE.md. Deadline for the portfolio submission: **Sun 6 Dec 2026**.

## State
Built end to end and working locally, but **data/processed/*.csv is PLACEHOLDER data**: it was generated from a synthetic file shaped like the UCI dataset so the app could be developed. Nothing may be deployed or quoted until step 2 below is done.

Passing: `npm test` (29 tests), `npm run lint`, `npm run typecheck`, `npm run build`, `npm run eval`.

### Done
- `pipeline/prep_duekind.py`: UCI features → LightGBM vs logistic vs "months behind" rule (20% hold-out) → 5-fold out-of-fold scores + plain-English reasons → strategy per bucket + hardship override → India/UAE synthetic layer → `accounts.csv`, `payment_history.csv`, `model_metrics.csv`.
  - Priority now uses INR-equivalent recovery so UAE accounts rank fairly (fixed after the placeholder CSVs were made, so re-run it).
- `db/migrations/002_duekind.sql`: accounts, payment_history, model_metrics, calls, live_call_quota.
- `lib/duekind/`:
  - `agent.ts`: engine (Gemini JSON turn or scripted) + guard. The guard re-checks identity, threats, debt disclosure, offer policy, hardship and do-not-call on every reply.
  - `scripted.ts` + `templates.ts`: 4-language state machine (EN / Hinglish / HI / AR). It is both the offline engine and the eval baseline.
  - `text.ts`: intent, number, date and method parsing in 4 languages.
  - `policy.ts`, `compliance.ts`.
  - `personas.ts`: 10 simulated borrowers, 2 of them curveballs.
  - `arena.ts`, `postcall.ts` (audit, CRM note, WhatsApp), `calls.ts`, `stats.ts`, `queries.ts`.
  - `bolna.ts`: agent payload, call, executions, transcript parsing.
- API routes:
  - `/api/call/turn`, `/api/call/save`, `/api/calls`, `/api/arena/run`, `/api/accounts/[id]`
  - `/api/bolna/call` (passcode, consent, calling window, daily cap), `/api/bolna/webhook?token=`, `/api/bolna/tools/[tool]` (verify_identity, check_offer, log_promise, escalate), `/api/bolna/status`
- Pages:
  - Home: story, embedded demo call, KPIs, rules, charts.
  - `/queue`, `/call/[id]` (type / browser voice / Bolna phone), `/arena` (side by side plus official matrix), `/calls`, `/how-it-works`, `/evals`.
- Evals in `evals/run.ts`:
  - risk model AUC vs baselines, top-20% lift
  - recoverable money in the first 20% of calls vs oldest-first and biggest-first
  - guard catch rate on 12 unsafe replies
  - intent accuracy
  - arena for the scripted bot (and the AI agent when AI_MODE=live)
  - data checks
- Scripts: `npm run bolna:setup` (`--print` for a dry run), `setup:keys` with a Bolna step, `ai:record` (agent_turn fixture), smoke test updated.
- README written. Its `RESULTS_TABLE` placeholder is filled after the real eval. `docs/DEMO.md` has the 2-minute script.

## Do next, in order
1. `npm install`. Then create the Python env: `python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt`. On a Mac, lightgbm may need `brew install libomp`.
2. Put the UCI "default of credit card clients" .xls or .zip in `data/raw/`. Source: https://archive.ics.uci.edu/dataset/350/default+of+credit+card+clients
   - Run `npm run data:prep && npm run db:load && npm run eval`.
   - Delete `data/processed/PLACEHOLDER_DATA.txt`.
   - Check the pipeline: the xls header is on row 2 and `PAY_0` is renamed to `PAY_1`. The real data should give LightGBM AUC ≈ 0.77–0.79 and all four strategies, including Partial settlement and Hardship check.
   - **Never lower an eval target.** If a metric misses, report the real number with its baseline.
3. Re-run `npm run eval` and paste the eval table into README `RESULTS_TABLE` (from `evals/REPORT.md`). Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`.
4. `npm run dev` and click through. Check:
   - the home demo call
   - Arabic language switch
   - `/queue` shows 🇦🇪 rows near the top too
   - `/arena` "Run both"
   - `/calls`
   - the tour
   - mobile width
5. Keys last: `npm run setup:keys` covers Gemini, Neon project `duekind`, GitHub repo `duekind`, Vercel, then the Bolna step. Then:
   - `AI_MODE=live npm run eval` adds the AI-agent arena rows. Expect the AI agent to beat the scripted bot's 0/8 on "Curveball: hardship said indirectly". Report whatever it really gets.
   - `npm run ai:record`.
   - `npm run smoke -- <prod-url> --live`.
6. Bolna, once deployed (needs the https APP_URL):
   - Run `npm run bolna:setup` and copy `BOLNA_AGENT_ID_IN/AE`, `BOLNA_WEBHOOK_TOKEN`, `LIVE_CALL_PASSCODE` into `.env.local` and Vercel.
   - The payload follows the Bolna v2 docs example. Two parts are unverified: custom tools use `"key": "custom_task"` with `tools_params` param strings `%(x)s`, and `BOLNA_LLM_MODEL` defaults to the docs' example model. If agent creation fails, run `npm run bolna:setup -- --print` and adjust against https://www.bolna.ai/docs.
   - Make 2–3 real calls to your own number (one promise, one hardship) so `/calls` has recordings for the video.
7. Record the demo video (`docs/DEMO.md`), take `docs/screenshot-call.png`, add the live link and video to the README, then update `~/Projects/harshit-port/data/builds.json` (prompt 06, section 8).

## Gotchas
- Free tier only; keys come last. Never commit `.env*`, and never put personal emails or phone numbers in files.
- In mock mode the "AI agent" falls back to the scripted engine and the UI says so. That is intentional, so don't fake AI output.
- The calling window is enforced only for real Bolna calls. Browser demo calls work at any hour.
- Stray files in `~/Projects` that can be deleted: `duekind-src.tgz`, `dk-sync.tgz`, `dk-sync2.tgz`.
