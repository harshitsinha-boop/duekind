# Integrations

Every integration is **mock-first**. It goes `live` only when *all* of its env vars are set; otherwise it runs in `mock` mode, which writes the action to the **Outbox** (`/automations`) as "would have sent…". In live mode it really sends and still logs the message with status `sent` or `failed` + error. Integrations never throw into a user action: failures are logged, marked `failed`, and shown as a small toast.

**Only message the owner.** Slack/Telegram go to your own workspace or chat, email only to `RESEND_TO`, WhatsApp only to `WHATSAPP_TO`. No addresses or numbers live in code or committed files, and the Outbox stores a label ("my inbox"), never the raw address.

<!-- INTEGRATIONS:START -->
| Tool | What it does in this app | Env vars | Free tier | Docs |
|---|---|---|---|---|
| Slack alerts | Alerts #collections-escalations the moment a borrower reports hardship, disputes the debt or asks not to be called, and posts the daily collections brief. An alert carries only the account id, first name, reason, strategy and a link to the call: never amounts or phone numbers. | `SLACK_WEBHOOK_URL` | Incoming webhooks are free | [docs](https://api.slack.com/messaging/webhooks) |
| Telegram alerts | The same escalation alerts and daily brief, to a personal Telegram chat (used instead of Slack when only Telegram is set up). | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Bots are free | [docs](https://core.telegram.org/bots/api#sendmessage) |
| Email (Resend) | Sends the owner the daily collections brief: yesterday’s calls, promises and ₹ promised, escalations, top objections, and an AI note on what to change tomorrow. | `RESEND_API_KEY`, `RESEND_TO`, `RESEND_FROM (optional)` | 100/day, 3,000/month. Until a domain is verified, the test sender only delivers to your own Resend account email | [docs](https://resend.com/docs/api-reference/emails/send-email) |
| WhatsApp (Cloud API) | After a promise to pay, sends the confirmation in the borrower’s own language to the owner’s test number only, never to a number in the dataset. | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO` | Meta’s free test number can message up to 5 verified recipients | [docs](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages) |
| Langfuse tracing | Records every AI call (task, model, time, tokens, cache hit) so a slow or odd reply can be inspected. | `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Hobby plan: free, 50k units/month | [docs](https://langfuse.com/docs/observability/sdk/instrumentation) |
| FX rates (Frankfurter) | Converts UAE (AED) promises into ₹ at the day’s central-bank rate, so the daily brief has one portfolio total. | none | Free, no key | [docs](https://frankfurter.dev) |
| Calendar invites (.ics) | Gives the borrower a calendar reminder for the promised payment date (“Add to calendar” after a promise). | none | No API | [docs](https://datatracker.ietf.org/doc/html/rfc5545) |
| WhatsApp share links | Lets a viewer open the WhatsApp confirmation on their own phone (“Open in WhatsApp”), without DueKind messaging anyone. | none | No API (wa.me link) | [docs](https://faq.whatsapp.com/5913398998672934) |
<!-- INTEGRATIONS:END -->

## Where DueKind uses each one
| Integration | Used for | When | Code |
|---|---|---|---|
| WhatsApp | Promise-to-pay confirmation, in the borrower's language, to `WHATSAPP_TO` only | A call ends with a promise: a browser call, or a Bolna call that reaches `completed` with a logged promise | `confirmPromise()` in `lib/duekind/outbound.ts` |
| Slack, else Telegram | Supervisor alert: account id, first name, reason, strategy, link to the call. Never an amount or a phone number | A call ends in hardship, a dispute or do-not-call (also when Bolna's `escalate` tool fires) | `alertEscalation()` in `lib/duekind/outbound.ts` |
| Slack, else Telegram, and email | The daily collections brief | Cron once a day (about 09:00 India time) or **Run now** | `lib/duekind/brief-job.ts` |
| FX (Frankfurter) | AED promises converted to ₹ so the brief has one total | When a brief includes AED promises | `collectBrief()` in `lib/duekind/brief.ts` |
| `.ics` | "Add to calendar" for the promised date (10:00 local, India or UAE time) | After a promise | `/api/call/<id>/ics` |
| `wa.me` link | "Open in WhatsApp" on the confirmation | After a promise | `components/duekind/WhatsAppBubble.tsx` |

Rails on the event-driven messages (WhatsApp confirmation, supervisor alert): each is claimed once per call in the `calls` row before it is sent, so a repeated Bolna update can't send it twice; at most `OUTBOUND_DAILY_CAP` (default 15) go out live per channel per UTC day, and over that they are logged as mocked with the reason; a send that fails is saved on the call as `failed` and never throws into the call. The scheduled brief is not capped (the cron route needs `CRON_SECRET`, and **Run now** needs `DEMO_PASSCODE` once a channel is live) but is sent once per day: the day is claimed in `daily_briefs` first, and given back if nothing could be delivered, so a re-run really retries.

## Slack (`lib/integrations/notify.ts`)
- **Does:** `notify({title, text, level, link, fields, source, channelLabel?, hold?})` posts a Block Kit message (header, text, fields, button). `channelLabel` is what the Outbox calls the channel when `SLACK_CHANNEL_LABEL` isn't set (the webhook itself decides the real channel). `hold: 'why'` logs the message as mocked instead of sending, which is how the daily send limit works.
- **Get it:** https://api.slack.com/messaging/webhooks → create an app → Incoming Webhooks → add to a channel → copy the URL into `SLACK_WEBHOOK_URL`.
- **Free tier:** incoming webhooks are free.
- **Mock:** Outbox row `slack`, label `#ops-alerts` (DueKind passes `#collections-escalations`), status `mocked`.

## Telegram (same `notify()`)
- **Get it:** message `@BotFather` → `/newbot` → token. Send your bot a message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` to find `chat.id`.
- **Env:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Slack wins if both are set. `fields` are sent as `Label: value` lines (Slack shows them as a grid).
- **Free tier:** bots are free.

## Email: Resend (`email.ts`)
- **Does:** `sendEmail({subject, html, text, attachments[], source})` over the REST API; attachments are base64 (CSV, PPTX, PDF, ICS).
- **Get it:** https://resend.com/api-keys. Set `RESEND_TO` to your own email. `RESEND_FROM` defaults to `onboarding@resend.dev`.
- **Free tier:** 100/day, 3,000/month. **Until you verify a domain, the test sender only delivers to your own Resend account email.**
- **Mock:** Outbox row `email`, label `my inbox`, attachment names/sizes only.

## WhatsApp Cloud API (`whatsapp.ts`)
- **Does:** `sendWhatsApp({text, source})`, `sendTemplate('hello_world')`. Errors are mapped to plain English: 131030 → recipient not on the allow-list; 131047 → outside the 24-hour window (reply to the test number from your phone first). On 131047 the module falls back to the `hello_world` template.
- **Get it:** https://developers.facebook.com/apps → create a Business app → WhatsApp → API setup. Copy the temporary token (expires in ~24 h) and the phone-number id; add and verify your own phone as a recipient.
- **Env:** `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`; optional `WHATSAPP_API_VERSION` (default `v23.0`; Meta retires versions after ~2 years, so bump it if calls start failing).
- **Free tier:** the test number can message up to 5 verified recipients.

## FX rates: Frankfurter (`fx.ts`)
- `getRate('USD','INR')` → `{rate, date, source}`. Calls `https://api.frankfurter.dev/v2/rates?base=USD&quotes=INR` (returns `[{date, base, quote, rate}]`), caches per day in `fx_rates`, falls back to fixed rates in `config/fx.json` if offline. `describeRate()` gives "1 USD = 92.83 INR at the 6 Dec ECB/central-bank rate". No key. `FX_OFFLINE=1` forces the fallback.

## Langfuse tracing (`trace.ts`)
- **Does:** every `generateJSON`/`generateText` call becomes a generation trace (task, model, latency, tokens, cache hit, mode); `span(name, data)` records app steps such as guard decisions. A no-op without keys.
- **Get it:** https://cloud.langfuse.com → project → Settings → API keys. Env: `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`.
- **Free tier:** Hobby, 50k units/month. Needs Node ≥ 22 for `@langfuse/otel`.

## No-API helpers
- `ics.ts`: `buildIcs({title, start, durationMin, ...})` → `.ics` text (attach it with `sendEmail`).
- `walink.ts`: `waLink(text)` → `https://wa.me/?text=…`, opens WhatsApp on the viewer's phone.

## Scheduled jobs
DueKind has one: `daily-collections-brief`, cron `30 3 * * *` (03:30 UTC, about 09:00 in India). A test fails if `vercel.json` and `lib/app-jobs.ts` disagree.

Jobs live in `lib/app-jobs.ts` (`{id, title, description, scheduleHuman, cron, run}`) and are listed on `/automations`. `vercel.json` schedules `/api/cron/<job>` **once a day** (Hobby allows at most daily, with timing anywhere in the hour). The cron route requires `Authorization: Bearer $CRON_SECRET` and rejects everything when `CRON_SECRET` is unset. "Run now" (`POST /api/jobs/run`) is open in mock mode; once any channel is live it requires `DEMO_PASSCODE`.

## Red-team evals
DueKind has its own suite instead of the starter's 5-case example: `evals/promptfoo/duekind.yaml` holds 48 adversarial borrower lines (8 attack types × English, Hinglish, Hindi, Arabic), run against the agent's real turn (`runTurn()` = engine + guard). `npm run eval:redteam` runs it through promptfoo 0.127.0 via `npx` (not a dependency; ~65 MB) and cross-checks the result against the in-process run; `npm run eval` runs the same cases in-process and offline. Both store results in `eval_results` (suite `red-team`) and `redteam_results` (shown on `/evals`). Results, the 44/48 → 48/48 history and caveats: README → Red-team. promptfoo needs Node ≥ 22.22 and network on first run.
