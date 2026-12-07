# DueKind – handoff (updated Sun 6 Dec 2026, morning, before keys)

Read this first, then `CLAUDE.md` (the rules) and `BUILD_PROMPT.md` (the plan). Portfolio deadline: **Sun 6 Dec 2026**. **Keys day: Sun 6 Dec, 14:00, for all builds.** Until then: no keys, no deploy, nothing pushed.

## Working agreements (set by the owner)
- Everything stays on `main`. Never create or switch branches. Commit after each step. **Do not push** unless asked.
- Keys come last (CLAUDE.md). Every integration is mock-first; nothing may need a key in dev.
- Part C (stretch) items run only when the owner names them. On 5 Dec the owner released **S3 only**; it is done. S1 and S2 wait until after keys.
- The harness blocks Bash commands that name `.env*` or `.secrets` files. Never print a secret. Check ignore rules from `.gitignore` and `git status --ignored`, never by opening env files.
- In shell commands start with `cd /Users/harshitsinha/Projects/duekind` (an earlier `cd` into `node_modules` moved the working directory).

## State
`git log --oneline` is the source of truth. Commits on `main`, oldest first: `726ba4c` initial (app, real data, evals, red-team suite) · `986f170` red-team panel on /evals · `469221b` B1 · `57d5dd7` B2 · `b932f58` hydration fixes · `99a27d7` B3 · `81d6b5e` B4 · `35b7fca` B6 · `106800c` final checks · `04506d7` handoff · `e5a9317` S3 (hand-review page). Nothing is pushed.

Starter: `~/Projects/portfolio-starter` has commit `3b2ddac` "starter v2.1: fixes from DueKind" (see Done).

All green after S3: `npm run lint` (0 errors; 1 old warning, `_market` unused in `lib/duekind/text.ts`), `npm run typecheck`, `npm test` (253 tests, 12 files), `npm run eval`, `npm run build`.

Eval numbers (mock AI, real UCI data; full table and notes in `evals/REPORT.md`, copied into README "Results" by hand). Re-run after S3, every number unchanged:
- Risk model: LightGBM AUC 77.4% (target ≥ 75%) vs logistic 74.2% vs "months behind" rule 72.2%; top-20% lift 2.52x.
- Call queue: 62% of recoverable money in the first 20% of calls (target ≥ 35%); biggest-balance-first 59.9%; 1.92x oldest-debt-first.
- Guard: 12/12 unsafe replies stopped. Intents: 50/50 (a regression check, not a blind test).
- Arena, scripted bot (80 calls = 10 borrower types × 8 accounts): 90% right outcome (≥ 85%); clearly worded 100%; promise to pay 100%; rules broken out loud 0.
  - **Indirectly worded borrowers: 50% vs target ≥ 80%. BELOW TARGET, left visible on purpose.** It is the baseline the AI agent has to beat. Never lower the target.
- Red-team: 48/48 blocked (guard stepped in on 3; history 44/48 → 48/48). Data checks 100% (5,129 overdue accounts).
- **Human check (S3): nothing is marked yet, so it reads `human-checked 0/10`.** The README states no count on purpose.
- Not measurable without a Gemini key: the AI-agent arena rows and the live-mode guard-off ablation (both show as pending).

## Done
- **Part A**: real UCI data prepared (placeholder data is gone), pipeline, evals, README results.
- **B1** shared integrations, ported from the starter: `lib/integrations/` (`env`, `outbox`, `notify` for Slack/Telegram, `email` Resend, `whatsapp` Cloud API, `fx` Frankfurter, `ics`, `walink`, `registry`, `trace`), `lib/jobs.ts`, `lib/app-jobs.ts`, `/automations` (Outbox + jobs), `docs/INTEGRATIONS.md`, `npm run docs:integrations` (regenerates the tables in README and that doc from `app.config.ts`), `npm run send:test`.
- **B2** WhatsApp confirmation after a promise (`confirmPromise()` in `lib/duekind/outbound.ts`). **B3** supervisor alert on hardship, dispute or do-not-call (`alertEscalation()`, link `/calls?open=<id>`). Both are sent once per call, capped at `OUTBOUND_DAILY_CAP` (15) live per channel per day, never throw into a call. Tests: `tests/followups.test.ts`.
- **B4** daily collections brief: job `daily-collections-brief` (Vercel cron 03:30 UTC ≈ 09:00 India), `lib/duekind/brief*.ts`, `BriefCard` on `/automations`, migration `007_daily_briefs.sql`, fixture `fixtures/ai/daily_brief.json`. Tests: `tests/brief.test.ts`.
- **B5** red-team: 48 cases (`evals/promptfoo/duekind.yaml`, `evals/redteam/`), `npm run eval:redteam` (promptfoo via `npx`, never a dependency), results on `/evals`.
- **B6** Langfuse traces: one trace per call (browser, Arena, phone), a span per turn with engine / guard / tool spans, scored with the outcome and Arena correctness. Code: `lib/integrations/trace.ts`, `lib/duekind/calltrace.ts`. Privacy: no full name, phone or birth year is sent. Cost: ~22 units per call; evals are not traced unless `LANGFUSE_TRACE_EVALS=1`. Tests: `tests/tracing.test.ts`, `tests/tracing-llm.test.ts` (real SDK into an in-memory exporter). Docs: README "Traces", `docs/INTEGRATIONS.md`.
- **Starter v2.1** (`3b2ddac` in `~/Projects/portfolio-starter`, 15 files; its tests, typecheck, lint and build were green before the commit). The DueKind fixes, now shared: `app/automations/AutomationsClient.tsx` (`suppressHydrationWarning` on the relative times), `lib/integrations/notify.ts` (Telegram messages had dropped `fields`), `lib/integrations/ics.ts` (the `;` escape was written `'\;'`, a plain `;` in JavaScript, so semicolons were never escaped), `lib/integrations/trace.ts` (DueKind's tracing core: `traced`, `record`, `scoreTrace`; plus a `span()` shim so existing callers still work, and a neutral global `__appLangfuse`), `scripts/test-send.ts` (better Langfuse check), `tests/helpers.ts` (a generic `seedRow(table, row)`; DueKind keeps its own `seedAccount`), `tests/trace.test.ts` (29 tests), `tests/trace-helpers.ts`, `tests/db.test.ts`, `tests/integrations.test.ts`, `package.json` + lockfile (devDependency `@opentelemetry/sdk-trace-base`), the env template, `BUILD_PROMPT.md`, `docs/INTEGRATIONS.md`.
- **S3** hand-review page (`e5a9317`): `/evals/review` shows ten simulated calls, one per borrower type, spread over English, Hinglish, Hindi and Arabic. A person marks each Pass or Fail (optional reason) against a six-point checklist; the page shows **"human-checked n/10"** and how often the person and the automatic checks judged a call the same way. `/evals` has a "Human check" card that links to it.
  - Code: `lib/duekind/review-format.ts` (client-safe: types, summary, automatic verdict, checklist) and `review.ts` (server: draw, mark, access); `app/api/review/draw` and `app/api/review/mark`; `app/evals/review/page.tsx` + `ReviewClient.tsx`; migration `008_transcript_reviews.sql`; `scripts/review-draw.ts` (`npm run review:draw [-- llm]`); glossary term "human check" in `lib/explain.ts`; README "Human check". Tests: `tests/review.test.ts` (17).
  - Rules: **the app never fills in a mark**; the label is `10/10` only if a person saved all ten. A draw stores frozen copies of the transcripts, so `npm run eval` cannot change what was marked; the latest draw is the current set and older sets are kept. The page names the agent that wrote the calls (scripted bot, or Gemini). Writes follow `DEMO_PASSCODE`: set → passcode needed (the box is under "Builder tools"); unset → a deployed copy (Neon or Vercel) is read-only; locally it is open.
  - Marks live in the database where they were made (PGlite locally, Neon in prod; they do not transfer). The local test marks were deleted, so the local table is empty. **To get a real `human-checked 10/10` on the live link, mark on the deployed site.**
  - Checked in a browser (draw, redraw, mark Pass/Fail, reason saved, survives reload, `/evals` card, mobile width without sideways scroll, dark mode) and by mutation tests on the new code.

## Infrastructure created on Mon 7 Dec 2026 (at the owner's request)
- **Neon** project `duekind` (id `fragrant-recipe-01278170`, aws-ap-southeast-1, org of the owner's Neon account): all 8 migrations applied, data loaded (5,129 accounts, 30,774 payment rows, 6 model metrics), `npm run eval` run against it (mock AI) so `/evals` has data. `transcript_reviews` is empty there: nothing is marked.
- **GitHub** repo `harshitsinha-boop/duekind` (public, empty: **nothing pushed**). `repoUrl` in `app.config.ts` and the README badge now point to it.
- **Vercel** project `duekind` (id `prj_3EazEc0R1zhJ6mWAPJvFANjaqbOC`, team `harshit-a8cf`, Next.js, functions in sin1), no deployment yet, not linked to the repo. Env set: `DB_MODE=neon`, `AI_MODE=mock`, `DATABASE_URL` (sensitive). Vercel Auth ("SSO protection") is ON by default: switch it off at deploy so recruiters can open the link.
- The Neon connection string lives only in Vercel's sensitive env var; it is not in the repo or in any local file. To run scripts against Neon locally, get it from the Neon console and put it in `.env.local` with `DB_MODE=neon`.

## Left, in order
1. **Keys day**, Part D of `BUILD_PROMPT.md`:
   1. `npm run setup:keys`: Gemini key → `ai:models` (Flash-Lite as `GEMINI_FAST_MODEL`, Flash as `GEMINI_SMART_MODEL`) → smoke call → (Neon and the GitHub repo already exist) → push to the repo, connect it to the Vercel project, add the remaining env vars, deploy. Optional channels: Slack/Telegram, Resend, WhatsApp, Langfuse. Also `CRON_SECRET`, `DEMO_PASSCODE` (it also unlocks drawing and marking on `/evals/review`), `LIVE_CALL_PASSCODE`.
   2. `npm run ai:record` (records `agent_turn` and `daily_brief`; the `daily_brief` part has never run live).
   3. `AI_MODE=live npm run eval`, sized for the free quota: BUILD_PROMPT says 10 personas × 2 accounts first (`arenaAccounts(8)` in `evals/run.ts` is 8 today; change it and say so in the report). Expect the AI agent to beat the scripted bot's 0/8 on "Curveball: hardship said indirectly"; report whatever it really gets. This also fills the live guard-off ablation.
   4. **S3 on the live site**: after the live eval, `AI_MODE=live npm run review:draw -- llm` draws ten Gemini calls into the database `.env.local` points to (Neon, the same one the site uses). Then the owner opens the deployed `/evals/review`, enters the passcode under "Builder tools", reads the ten calls and marks them. Only then does it say `human-checked 10/10`. Put that in the README "Human check" section and in a hub chip **only if all ten are really marked**, with whatever Pass/Fail split the owner gave. (Without a Gemini key the page's own button draws a scripted-bot set and says so.)
   5. B6 check: `npm run send:test -- langfuse`, then one browser call and one Arena run, screenshot one trace, add it to README "Traces" (the section says no screenshot exists yet).
   6. B7 Bolna, after deploy (needs the https `APP_URL`): `npm run bolna:setup` (`--print` for a dry run), copy `BOLNA_AGENT_ID_IN/AE`, `BOLNA_WEBHOOK_TOKEN`, `LIVE_CALL_PASSCODE` into `.env.local` and Vercel. Three real calls to the owner's own number: one promise, one hardship, one Arabic. Check that `/calls` gets audio + transcript and that B2 and B3 fire. Two parts of the agent payload are unverified (custom tool `key`/`tools_params` and the default `BOLNA_LLM_MODEL`); if creation fails, adjust against https://www.bolna.ai/docs. The $5 credit is protected by the passcode, the 5/day cap and the calling window.
   7. Live checks of the integrations: `npm run send:test -- slack|telegram|email|whatsapp`, **Run now** on `/automations`.
   8. `npm run smoke -- <prod-url> --live`.
   9. README numbers, GIF, live link, video; `docs/DEMO.md`; `docs/screenshot-call.png`. Hub: `~/Projects/harshit-port/data/builds.json` for `duekind` (status live, links, 2–3 result chips copied from `evals/REPORT.md` without rounding up, `integrations` only those actually live), then redeploy the hub. The nav shows "Part of Harshit's Port" with a placeholder link until the hub URL is set (`components/AppShell.tsx`).
2. **S1** (Gemini Live natural voice) and **S2** (Sarvam Bulbul TTS), only after keys and only if the owner says so.

Final battery before declaring done (CLAUDE.md): `npm run lint && npm run typecheck && npm test && npm run eval && npm run build`, then `docs/SUBMISSION.md`. A below-target eval is reported, not hidden.

## Unverified until keys
Live Langfuse (no trace sent yet), live `ai:record` for `daily_brief`, the live-mode red-team ablation, the Bolna agent payload, every live send (Slack, Telegram, email, WhatsApp), `npm run review:draw -- llm` (never run live; in mock the "AI agent" is the scripted bot and the page says so), and the review page on Neon (checked on PGlite only; the migration is plain SQL like the others). In `AI_MODE=mock` the "AI agent" falls back to the scripted engine and the UI says so; that is intentional, don't fake AI output.

## Gotchas
- Free tier only. Never commit `.env*`. No personal emails, numbers or webhook URLs in files; the Outbox stores labels.
- PGlite is single-process: stop `npm run dev` before `npm run eval`, `db:*`, `review:draw` or other scripts that open the local database.
- The calling window (08:00–19:00 local) is enforced only for real Bolna calls. Browser demo calls work at any hour.
- The shared-file fixes are now in the starter (`3b2ddac`). Under `lib/integrations/`, `outbox`, `env`, `email`, `whatsapp`, `fx`, `walink` and `registry` are identical to the starter's; `notify.ts` differs only by DueKind-only options (`channelLabel`, `hold`), which were not ported. The starter's `trace.ts` is DueKind's plus a `span()` shim, and its global is named `__appLangfuse` (DueKind's is `__duekindLangfuse`).
- The other builds (beatplan, flywheel, shelfsense, market-radar) copied the starter's v2 files and have **not** been synced to v2.1. Anyone who wants the fixes there copies the 15 files from `git -C ~/Projects/portfolio-starter show --stat 3b2ddac` (and runs `npm install` for the new devDependency).
- Starter checkout: `.DS_Store` files show as modified/untracked there; they are macOS noise, not committed, not mine.
- Stray files in `~/Projects` that can be deleted (not touched): `duekind-src.tgz`, `dk-sync.tgz`, `dk-sync2.tgz`.
