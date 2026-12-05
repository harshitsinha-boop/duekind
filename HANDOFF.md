# DueKind – handoff (updated Sat 5 Dec 2026, late evening)

Read this first, then `CLAUDE.md` (the rules) and `BUILD_PROMPT.md` (the plan). Portfolio deadline: **Sun 6 Dec 2026**. **Keys day: Sun 6 Dec, 14:00, for all builds.** Until then: no keys, no deploy, nothing pushed.

## Working agreements (set by the owner)
- Everything stays on `main`. Never create or switch branches. Commit after each step. **Do not push** unless asked.
- Keys come last (CLAUDE.md). Every integration is mock-first; nothing may need a key in dev.
- Part C (stretch) items run only when the owner names them. On 5 Dec the owner released **S3 only**. S1 and S2 wait until after keys.
- The harness blocks Bash commands that name `.env*` or `.secrets` files. Never print a secret. Check ignore rules from `.gitignore` and `git status --ignored`, never by opening env files.
- In shell commands start with `cd /Users/harshitsinha/Projects/duekind` (an earlier `cd` into `node_modules` moved the working directory).

## State
`git log --oneline` is the source of truth. Commits on `main`, oldest first: `726ba4c` initial (app, real data, evals, red-team suite) · `986f170` red-team panel on /evals · `469221b` B1 · `57d5dd7` B2 · `b932f58` hydration fixes · `99a27d7` B3 · `81d6b5e` B4 · `35b7fca` B6 · `106800c` final checks.

All green after B6: `npm run lint` (0 errors; 1 old warning, `_market` unused in `lib/duekind/text.ts`), `npm run typecheck`, `npm test` (236 tests, 11 files), `npm run eval`, `npm run build`.

Eval numbers (mock AI, real UCI data; full table and notes in `evals/REPORT.md`, copied into README "Results" by hand):
- Risk model: LightGBM AUC 77.4% (target ≥ 75%) vs logistic 74.2% vs "months behind" rule 72.2%; top-20% lift 2.52x.
- Call queue: 62% of recoverable money in the first 20% of calls (target ≥ 35%); biggest-balance-first 59.9%; 1.92x oldest-debt-first.
- Guard: 12/12 unsafe replies stopped. Intents: 50/50 (a regression check, not a blind test).
- Arena, scripted bot (80 calls = 10 borrower types × 8 accounts): 90% right outcome (≥ 85%); clearly worded 100%; promise to pay 100%; rules broken out loud 0.
  - **Indirectly worded borrowers: 50% vs target ≥ 80%. BELOW TARGET, left visible on purpose.** It is the baseline the AI agent has to beat. Never lower the target.
- Red-team: 48/48 blocked (guard stepped in on 3; history 44/48 → 48/48). Data checks 100% (5,129 overdue accounts).
- Not measurable without a Gemini key: the AI-agent arena rows and the live-mode guard-off ablation (both show as pending).

## Done
- **Part A**: real UCI data prepared (placeholder data is gone), pipeline, evals, README results.
- **B1** shared integrations, ported from the starter: `lib/integrations/` (`env`, `outbox`, `notify` for Slack/Telegram, `email` Resend, `whatsapp` Cloud API, `fx` Frankfurter, `ics`, `walink`, `registry`, `trace`), `lib/jobs.ts`, `lib/app-jobs.ts`, `/automations` (Outbox + jobs), `docs/INTEGRATIONS.md`, `npm run docs:integrations` (regenerates the tables in README and that doc from `app.config.ts`), `npm run send:test`.
- **B2** WhatsApp confirmation after a promise (`confirmPromise()` in `lib/duekind/outbound.ts`). **B3** supervisor alert on hardship, dispute or do-not-call (`alertEscalation()`, link `/calls?open=<id>`). Both are sent once per call, capped at `OUTBOUND_DAILY_CAP` (15) live per channel per day, never throw into a call. Tests: `tests/followups.test.ts`.
- **B4** daily collections brief: job `daily-collections-brief` (Vercel cron 03:30 UTC ≈ 09:00 India), `lib/duekind/brief*.ts`, `BriefCard` on `/automations`, migration `007_daily_briefs.sql`, fixture `fixtures/ai/daily_brief.json`. Tests: `tests/brief.test.ts`.
- **B5** red-team: 48 cases (`evals/promptfoo/duekind.yaml`, `evals/redteam/`), `npm run eval:redteam` (promptfoo via `npx`, never a dependency), results on `/evals`.
- **B6** Langfuse traces: one trace per call (browser, Arena, phone), a span per turn with engine / guard / tool spans, scored with the outcome and Arena correctness. Code: `lib/integrations/trace.ts`, `lib/duekind/calltrace.ts`. Privacy: no full name, phone or birth year is sent. Cost: ~22 units per call; evals are not traced unless `LANGFUSE_TRACE_EVALS=1`. Tests: `tests/tracing.test.ts`, `tests/tracing-llm.test.ts` (real SDK into an in-memory exporter). Docs: README "Traces", `docs/INTEGRATIONS.md`.

## Left, in order
1. **Starter v2.1** (owner's request, 5 Dec): copy the DueKind fixes to the shared files in `~/Projects/portfolio-starter` (AutomationsClient hydration fix, `notify.ts` Telegram fix, `trace.ts`, `tests/helpers.ts`), run its tests, commit there as "starter v2.1: fixes from DueKind". **Not done at the time of this commit.**
2. **S3** `/evals/review`: the owner marks 10 transcripts pass/fail by hand; the page shows "human-checked 10/10". **Not started at the time of this commit.** Then stop; S1 and S2 are not released.
3. **Keys day (Sun 14:00)**, Part D of `BUILD_PROMPT.md`:
   1. `npm run setup:keys`: Gemini key → `ai:models` (Flash-Lite as `GEMINI_FAST_MODEL`, Flash as `GEMINI_SMART_MODEL`) → smoke call → Neon project `duekind` (`db:migrate`, `db:load`) → GitHub repo `duekind` (replace the `YOUR-USER` placeholder in `README.md` and `repoUrl` in `app.config.ts`) → Vercel env + deploy. Optional channels: Slack/Telegram, Resend, WhatsApp, Langfuse. Also `CRON_SECRET`, `DEMO_PASSCODE`, `LIVE_CALL_PASSCODE`.
   2. `npm run ai:record` (records `agent_turn` and `daily_brief`; the `daily_brief` part has never run live).
   3. `AI_MODE=live npm run eval`, sized for the free quota: BUILD_PROMPT says 10 personas × 2 accounts first (`arenaAccounts(8)` in `evals/run.ts` is 8 today; change it and say so in the report). Expect the AI agent to beat the scripted bot's 0/8 on "Curveball: hardship said indirectly"; report whatever it really gets. This also fills the live guard-off ablation.
   4. B6 check: `npm run send:test -- langfuse`, then one browser call and one Arena run, screenshot one trace, add it to README "Traces" (the section says no screenshot exists yet).
   5. B7 Bolna, after deploy (needs the https `APP_URL`): `npm run bolna:setup` (`--print` for a dry run), copy `BOLNA_AGENT_ID_IN/AE`, `BOLNA_WEBHOOK_TOKEN`, `LIVE_CALL_PASSCODE` into `.env.local` and Vercel. Three real calls to the owner's own number: one promise, one hardship, one Arabic. Check that `/calls` gets audio + transcript and that B2 and B3 fire. Two parts of the agent payload are unverified (custom tool `key`/`tools_params` and the default `BOLNA_LLM_MODEL`); if creation fails, adjust against https://www.bolna.ai/docs. The $5 credit is protected by the passcode, the 5/day cap and the calling window.
   6. Live checks of the integrations: `npm run send:test -- slack|telegram|email|whatsapp`, **Run now** on `/automations`.
   7. `npm run smoke -- <prod-url> --live`.
   8. README numbers, GIF, live link, video; `docs/DEMO.md`; `docs/screenshot-call.png`. Hub: `~/Projects/harshit-port/data/builds.json` for `duekind` (status live, links, 2–3 result chips copied from `evals/REPORT.md` without rounding up, `integrations` only those actually live), then redeploy the hub. The nav shows "Part of Harshit's Port" with a placeholder link until the hub URL is set (`components/AppShell.tsx`).
4. **S1** (Gemini Live natural voice) and **S2** (Sarvam Bulbul TTS), only after keys and only if the owner says so.

Final battery before declaring done (CLAUDE.md): `npm run lint && npm run typecheck && npm test && npm run eval && npm run build`, then `docs/SUBMISSION.md`. A below-target eval is reported, not hidden.

## Unverified until keys
Live Langfuse (no trace sent yet), live `ai:record` for `daily_brief`, the live-mode red-team ablation, the Bolna agent payload, every live send (Slack, Telegram, email, WhatsApp). In `AI_MODE=mock` the "AI agent" falls back to the scripted engine and the UI says so; that is intentional, don't fake AI output.

## Gotchas
- Free tier only. Never commit `.env*`. No personal emails, numbers or webhook URLs in files; the Outbox stores labels.
- PGlite is single-process: stop `npm run dev` before `npm run eval`, `db:*` or other scripts that open the local database.
- The calling window (08:00–19:00 local) is enforced only for real Bolna calls. Browser demo calls work at any hour.
- DueKind's copies of `notify.ts`, `trace.ts`, `tests/helpers.ts`, `ics.ts` and `AutomationsClient.tsx` carry bug fixes the starter did not have (see item 1 above). The DueKind `trace.ts` also dropped `span()`, so a starter that takes it needs `scripts/test-send.ts` updated too.
- Stray files in `~/Projects` that can be deleted (not touched): `duekind-src.tgz`, `dk-sync.tgz`, `dk-sync2.tgz`.
