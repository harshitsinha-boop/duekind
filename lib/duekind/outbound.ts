/**
 * What DueKind sends once a call has ended. Built on lib/integrations, so every send is mock-first (written to the
 * Outbox as "would have sent…" until all of a channel's env vars are set), logged, scrubbed of secrets, and can
 * never throw into the call flow. Only the owner is ever messaged: WhatsApp goes to WHATSAPP_TO, never to a
 * number from the dataset (the dataset only holds masked numbers, and nothing here reads them); Slack/Telegram
 * alerts go to the owner's own workspace or chat.
 *
 *  - confirmPromise():   a promise to pay  -> the WhatsApp confirmation, in the borrower's language.
 *  - alertEscalation():  hardship, a dispute or "stop calling" -> an alert to the supervisor channel.
 */
import { after } from 'next/server';
import { query } from '@/lib/db';
import { errText, slackLive, telegramLive, whatsappLive } from '@/lib/integrations/env';
import { logOutbox } from '@/lib/integrations/outbox';
import { notify } from '@/lib/integrations/notify';
import type { Channel, SendResult } from '@/lib/integrations/types';
import { sendWhatsApp } from '@/lib/integrations/whatsapp';
import { ESCALATION_CHANNEL } from '@/app.config';
import { getCall } from './calls';
import { nextAction } from './postcall';
import { getAccount } from './queries';
import { firstName } from './text';
import type { Outcome } from './types';

const DEFAULT_CAP = 15;

/**
 * Event-driven messages (WhatsApp confirmations, escalation alerts) are capped per channel per UTC day, so a
 * stranger playing with the public demo can't flood the owner's phone or channel. Over the cap a message is still
 * written to the Outbox, as "mocked", and says why. Scheduled jobs are not counted: they are protected by CRON_SECRET.
 */
export function outboundCap(): number {
  const raw = process.env.OUTBOUND_DAILY_CAP?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_CAP;
}

/** Live messages (sent or failed) on a channel since 00:00 UTC. Mocked rows are free and don't count. */
export async function liveSentToday(channel: Channel): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const [r] = await query<{ n: string | number }>(
    `SELECT count(*) AS n FROM outbox WHERE channel = $1 AND status <> 'mocked' AND created_at >= $2`,
    [channel, start.toISOString()],
  );
  return Number(r?.n ?? 0);
}

export const capNote = () => `Daily send limit reached (${outboundCap()} a day per channel). Logged in the Outbox instead of sent.`;

/** True when a live channel has used up today's allowance. A channel that is only mocked is never capped. */
export async function overDailyCap(channel: Channel, live: boolean): Promise<boolean> {
  return live && (await liveSentToday(channel)) >= outboundCap();
}

/* ------------------------------ once-only claims ------------------------------ */

type Slot = 'whatsapp' | 'escalation';

/** Take the right to send this call's message. False if it was already taken: a Bolna update can arrive twice. */
async function claim(callId: string, slot: Slot): Promise<boolean> {
  const rows = await query<{ id: string }>(`UPDATE calls SET ${slot}_status = 'sending' WHERE id = $1 AND ${slot}_status IS NULL RETURNING id`, [callId]);
  return rows.length > 0;
}

async function settle(callId: string, slot: Slot, res: SendResult): Promise<void> {
  await query(`UPDATE calls SET ${slot}_status = $2, ${slot}_error = $3, ${slot}_outbox_id = $4 WHERE id = $1`, [callId, res.status, res.error ?? null, res.id]);
}

const failed = (channel: Channel, targetLabel: string, message: string, e: unknown): SendResult => ({ id: null, channel, status: 'failed', targetLabel, message, error: errText(e) });

/**
 * Run work after the response has gone out, so a slow Slack can't stall the tool call a live phone conversation is
 * waiting on. Outside a request (tests, scripts) there is no "after", so it simply runs first.
 */
export async function deferred(work: () => Promise<unknown>): Promise<void> {
  try { after(work); } catch { await work(); }
}

/** Absolute base URL for links in messages. Env first (a Host header can't redirect it), then the request, then localhost. */
export function siteUrl(origin?: string): string {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const base = process.env.APP_URL?.trim() || (prod ? `https://${prod}` : '') || origin || 'http://localhost:3000';
  return base.replace(/\/+$/, '');
}

/* --------------------------- B2: WhatsApp confirmation --------------------------- */

async function whatsappWithinCap(text: string, source: string): Promise<SendResult> {
  if (await overDailyCap('whatsapp', whatsappLive())) {
    const r = await logOutbox({ channel: 'whatsapp', targetLabel: 'my WhatsApp', subject: 'WhatsApp message', body: text, status: 'mocked', error: capNote(), source });
    return { ...r, message: capNote() };
  }
  return sendWhatsApp({ text, source });
}

const waFailed = (e: unknown) => failed('whatsapp', 'my WhatsApp', 'Couldn’t send the WhatsApp confirmation. The call itself is saved.', e);

/**
 * After a promise to pay (a browser call, or a Bolna call that reached "completed" with a logged promise): send the
 * confirmation that postCall() already wrote in the borrower's language, with amounts formatted, to the owner's own
 * WhatsApp, which stands in for the borrower. Returns null when there is nothing to send. Calling it again for the
 * same call is harmless: Bolna can deliver "completed" more than once, and a promise is confirmed only once.
 */
export async function confirmPromise(callId: string): Promise<SendResult | null> {
  try {
    const call = await getCall(callId);
    if (!call || call.source === 'arena' || call.outcome !== 'promise' || !call.promise_amount || !call.whatsapp) return null;
    if (!(await claim(callId, 'whatsapp'))) return null;
    let res: SendResult;
    try { res = await whatsappWithinCap(call.whatsapp, 'promise-confirmation'); } catch (e) { res = waFailed(e); }
    await settle(callId, 'whatsapp', res);
    return res;
  } catch (e) {
    console.error('[follow-up] promise confirmation:', errText(e));
    return waFailed(e);
  }
}

/* ------------------------- B3: supervisor escalation alert ------------------------- */

/**
 * The words that go into the alert. They are fixed here on purpose: what the borrower or the voice model said never
 * reaches Slack, so an alert can't carry an amount, a phone number or anything injected through speech.
 */
const ESCALATION: Partial<Record<Outcome, { title: string; reason: string; summary: string; level: 'warning' | 'critical' }>> = {
  hardship: { title: 'Hardship reported', reason: 'Hardship', summary: 'A borrower says they can’t pay right now.', level: 'warning' },
  dispute: { title: 'Dispute raised', reason: 'Dispute', summary: 'A borrower says the debt is wrong or already paid.', level: 'warning' },
  dnc: { title: 'Do-not-call request', reason: 'Do-not-call', summary: 'A borrower asked us to stop calling.', level: 'critical' },
};

export const isEscalation = (o: Outcome | null | undefined): boolean => !!o && o in ESCALATION;

const alertFailed = (e: unknown) => failed(slackLive() || !telegramLive() ? 'slack' : 'telegram', ESCALATION_CHANNEL, 'Couldn’t send the supervisor alert. The call itself is saved.', e);

/**
 * When a call ends in hardship, a dispute or a do-not-call request, tell the supervisor channel right away: account id,
 * first name only, the reason, the strategy and a link to the call. Never an amount or a phone number. Returns null when
 * the call isn't an escalation (or was already alerted: a Bolna call can reach this twice).
 */
export async function alertEscalation(callId: string, origin?: string): Promise<SendResult | null> {
  try {
    const call = await getCall(callId);
    const e = call?.outcome ? ESCALATION[call.outcome] : undefined;
    if (!call || !e || call.source === 'arena') return null;
    const account = await getAccount(call.account_id);
    if (!account) return null;
    if (!(await claim(callId, 'escalation'))) return null;

    const live = slackLive() || telegramLive();
    const channel: Channel = !slackLive() && telegramLive() ? 'telegram' : 'slack';
    let res: SendResult;
    try {
      const held = (await overDailyCap(channel, live)) ? capNote() : undefined;
      res = await notify({
        title: `${e.title} · ${account.id}`,
        text: `${e.summary} ${nextAction(call.outcome!)}`,
        level: e.level,
        fields: [
          { label: 'Account', value: account.id },
          { label: 'Borrower', value: firstName(account.name) },
          { label: 'Reason', value: e.reason },
          { label: 'Strategy', value: account.strategy },
        ],
        link: { label: 'Open the call', url: `${siteUrl(origin)}/calls?open=${encodeURIComponent(call.id)}` },
        source: 'escalation',
        channelLabel: ESCALATION_CHANNEL,
        hold: held,
      });
      if (held) res = { ...res, message: held };
    } catch (err) { res = alertFailed(err); }
    await settle(callId, 'escalation', res);
    return res;
  } catch (err) {
    console.error('[follow-up] escalation alert:', errText(err));
    return alertFailed(err);
  }
}
