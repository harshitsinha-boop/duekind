/**
 * The daily-collections-brief job. Builds the brief, sends it to Slack (or Telegram) and to the owner's inbox, and keeps it so
 * /automations can show it. Both sends are mock-first: with no keys they are written to the Outbox as "would have sent…".
 *
 *  - Scheduled runs (Vercel cron, once a day) cover yesterday in India and are sent once per day, even if the scheduler fires twice.
 *  - "Run now" covers yesterday too; if yesterday had no calls it covers today so far, and says so, so a demo is never an empty page.
 *  - The brief is aggregate: counts, labels and a link. Never a name, a phone number or anything a borrower said.
 */
import { ESCALATION_CHANNEL } from '@/app.config';
import { query } from '@/lib/db';
import { sendEmail, type EmailInput } from '@/lib/integrations/email';
import { errText } from '@/lib/integrations/env';
import { notify, type NotifyInput } from '@/lib/integrations/notify';
import type { Channel, SendResult } from '@/lib/integrations/types';
import type { JobContext, JobResult } from '@/lib/jobs';
import { briefWindow, collectBrief, writeAdvice, type BriefData, type StoredBrief } from './brief';
import { adviceSource, callsLine, coverage, escalationsLine, guardLine, headline, objectionsLine, promisesLine, subjectTail } from './brief-format';
import { siteUrl } from './outbound';

export const BRIEF_JOB = 'daily-collections-brief';

/* ----------------------------------- the messages ----------------------------------- */

/** The numbers as label / text pairs, in the order they are read. */
function rows(b: BriefData): [string, string][] {
  return [
    ['Calls', callsLine(b)],
    ['Promises', promisesLine(b)],
    ['Handed to a human', escalationsLine(b)],
    ['Top objections', objectionsLine(b)],
    ['Guard', guardLine(b)],
  ];
}

/** Slack (or Telegram): the AI note as the message, the numbers as fields, and a link to the brief. */
export function slackMessage(b: BriefData, url: string): NotifyInput {
  const quiet = b.calls.total === 0;
  return {
    title: `Daily collections brief · ${coverage(b)}`,
    text: quiet ? `No calls were logged on ${coverage(b)}.` : b.advice.text ? `What to change tomorrow: ${b.advice.text}` : `${headline(b)}.`,
    level: 'info',
    fields: quiet ? undefined : rows(b).map(([label, value]) => ({ label, value })),
    link: { label: 'Open the brief', url },
    source: BRIEF_JOB,
    // One incoming webhook posts to one channel, so the brief lands where the escalation alerts do.
    channelLabel: ESCALATION_CHANNEL,
  };
}

/** The plain-text version: what the Outbox shows, and what an email client falls back to. */
export function briefText(b: BriefData, url: string): string {
  const out = [`Daily collections brief · ${coverage(b)}`, ''];
  if (b.note) out.push(b.note, '');
  if (b.calls.total === 0) out.push(`No calls were logged on ${coverage(b)}.`);
  else for (const [label, value] of rows(b)) out.push(`${label}: ${value}`);
  out.push('');
  out.push(b.advice.text ? `What to change tomorrow (AI note from ${adviceSource(b.advice)}, written from the numbers above only):\n${b.advice.text}` : `AI note: ${b.advice.note ?? 'not generated'}`);
  out.push('', `Open the brief: ${url}`);
  return out.join('\n');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function briefHtml(b: BriefData, url: string): string {
  const cell = 'padding:8px 0;border-top:1px solid #e5e7eb;vertical-align:top';
  const table = b.calls.total === 0
    ? `<p style="margin:0 0 16px">No calls were logged on ${esc(coverage(b))}.</p>`
    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px">${rows(b)
      .map(([label, value]) => `<tr><td style="${cell};color:#6b7280;width:38%;padding-right:12px">${esc(label)}</td><td style="${cell}">${esc(value)}</td></tr>`).join('')}</table>`;
  const advice = b.advice.text
    ? `<h3 style="margin:0 0 6px;font-size:15px">What to change tomorrow</h3><p style="margin:0 0 4px">${esc(b.advice.text)}</p><p style="margin:0 0 20px;color:#6b7280;font-size:12px">✨ Written by AI from ${esc(adviceSource(b.advice))}, using only the numbers above.</p>`
    : `<p style="margin:0 0 20px;color:#6b7280">AI note: ${esc(b.advice.note ?? 'not generated')}</p>`;
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1f2937;line-height:1.5">`
    + `<h2 style="margin:0 0 2px;font-size:20px">Daily collections brief</h2><p style="margin:0 0 16px;color:#6b7280">${esc(coverage(b))} · DueKind</p>`
    + (b.note ? `<p style="margin:0 0 16px;padding:8px 12px;background:#eff6ff;border-radius:6px">${esc(b.note)}</p>` : '')
    + table + advice
    + `<p style="margin:0"><a href="${esc(url)}" style="color:#3c4b64">Open the brief</a></p></div>`;
}

export function emailMessage(b: BriefData, url: string): EmailInput {
  return { subject: `DueKind daily brief · ${coverage(b)}: ${subjectTail(b)}`, text: briefText(b, url), html: briefHtml(b, url), source: BRIEF_JOB };
}

/* ------------------------------------ keeping it ------------------------------------ */

/** Take the right to send this day's scheduled brief. Null if it was already taken: the scheduler can fire twice. */
async function claimDay(day: string): Promise<number | null> {
  const r = await query<{ id: number }>(`INSERT INTO daily_briefs (for_day, trigger) VALUES ($1, 'cron') ON CONFLICT (for_day) WHERE trigger = 'cron' DO NOTHING RETURNING id`, [day]);
  return r.length ? Number(r[0].id) : null;
}

async function store(claim: number | null, b: BriefData): Promise<void> {
  if (claim) await query('UPDATE daily_briefs SET data = $2 WHERE id = $1', [claim, JSON.stringify(b)]);
  else await query('INSERT INTO daily_briefs (for_day, trigger, data) VALUES ($1, $2, $3)', [b.forDay, b.trigger, JSON.stringify(b)]);
}

/** The newest brief that was actually built (a claim that never finished has no data and is skipped). */
export async function latestBrief(): Promise<StoredBrief | null> {
  const [r] = await query<{ id: number; data: string }>(`SELECT id, data FROM daily_briefs WHERE data <> '{}' ORDER BY id DESC LIMIT 1`);
  if (!r) return null;
  try { return { ...(JSON.parse(r.data) as BriefData), id: Number(r.id) }; } catch { return null; }
}

/* ------------------------------------- the job ------------------------------------- */

const CHANNEL: Record<Channel, string> = { slack: 'Slack', telegram: 'Telegram', email: 'email', whatsapp: 'WhatsApp' };

export async function runDailyBrief(ctx: JobContext, now: Date = new Date()): Promise<JobResult> {
  let numbers = await collectBrief(briefWindow(now, 'yesterday'));
  let note: string | undefined;
  if (ctx.trigger === 'manual' && numbers.calls.total === 0) {
    const today = await collectBrief(briefWindow(now, 'today'));
    if (today.calls.total > 0) {
      note = `${numbers.label} had no calls, so this run covers today so far.`;
      numbers = today;
    }
  }

  const claim = ctx.trigger === 'cron' ? await claimDay(numbers.forDay) : null;
  if (ctx.trigger === 'cron' && claim === null) return { summary: `The brief for ${numbers.label} was already sent.`, outbox: [] };

  let brief: BriefData, slack: NotifyInput, email: EmailInput;
  try {
    const advice = await writeAdvice(numbers);
    brief = { ...numbers, trigger: ctx.trigger, note, advice, generatedAt: new Date().toISOString(), sent: [] };
    const url = `${siteUrl()}/automations`;
    slack = slackMessage(brief, url);
    email = emailMessage(brief, url);
  } catch (e) {
    // Nothing has been sent yet, so give the day back: a retry must not find it already taken.
    if (claim) await query('DELETE FROM daily_briefs WHERE id = $1', [claim]).catch(() => undefined);
    throw e;
  }

  // Neither of these throws: a failure comes back as a "failed" result and is logged in the Outbox.
  const outbox: SendResult[] = await Promise.all([notify(slack), sendEmail(email)]);
  brief.sent = outbox.map((r) => ({ channel: r.channel, status: r.status, targetLabel: r.targetLabel }));
  const summary = `${coverage(brief)}: ${headline(brief)}. ${outbox.map((r) => `${CHANNEL[r.channel]} ${r.status}`).join(', ')}.`;

  // Built but delivered nowhere (every live channel is down): a failed run, so the cron log and the Automations page say so.
  // The day is given back, so running it again (Vercel's "Run" button, or "Run now") really tries again instead of saying "already sent".
  if (outbox.every((r) => r.status === 'failed')) {
    if (claim) await query('DELETE FROM daily_briefs WHERE id = $1', [claim]).catch(() => undefined);
    throw new Error(`The brief was built but not delivered. ${summary}`);
  }

  try { await store(claim, brief); } catch (e) { console.error('[brief] could not keep the brief:', errText(e)); }
  return { summary, outbox };
}
