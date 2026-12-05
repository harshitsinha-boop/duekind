/**
 * What DueKind sends once a call has ended. Built on lib/integrations, so every send is mock-first (written to the
 * Outbox as "would have sent…" until all of a channel's env vars are set), logged, scrubbed of secrets, and can
 * never throw into the call flow. Only the owner is ever messaged: WhatsApp goes to WHATSAPP_TO, never to a
 * number from the dataset (the dataset only holds masked numbers, and nothing here reads them).
 */
import { query } from '@/lib/db';
import { errText, whatsappLive } from '@/lib/integrations/env';
import { logOutbox } from '@/lib/integrations/outbox';
import type { Channel, SendResult } from '@/lib/integrations/types';
import { sendWhatsApp } from '@/lib/integrations/whatsapp';
import { getCall } from './calls';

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

async function whatsappWithinCap(text: string, source: string): Promise<SendResult> {
  if (await overDailyCap('whatsapp', whatsappLive())) {
    const r = await logOutbox({ channel: 'whatsapp', targetLabel: 'my WhatsApp', subject: 'WhatsApp message', body: text, status: 'mocked', error: capNote(), source });
    return { ...r, message: capNote() };
  }
  return sendWhatsApp({ text, source });
}

const failedWhatsApp = (e: unknown): SendResult => ({
  id: null, channel: 'whatsapp', status: 'failed', targetLabel: 'my WhatsApp',
  message: 'Couldn’t send the WhatsApp confirmation. The call itself is saved.', error: errText(e),
});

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
    const claim = await query<{ id: string }>(`UPDATE calls SET whatsapp_status = 'sending' WHERE id = $1 AND whatsapp_status IS NULL RETURNING id`, [callId]);
    if (!claim.length) return null;
    let res: SendResult;
    try { res = await whatsappWithinCap(call.whatsapp, 'promise-confirmation'); } catch (e) { res = failedWhatsApp(e); }
    await query(`UPDATE calls SET whatsapp_status = $2, whatsapp_error = $3, whatsapp_outbox_id = $4 WHERE id = $1`, [callId, res.status, res.error ?? null, res.id]);
    return res;
  } catch (e) {
    console.error('[follow-up] promise confirmation:', errText(e));
    return failedWhatsApp(e);
  }
}
