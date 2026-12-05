import { NextResponse } from 'next/server';
import { z } from 'zod';
import { outcomeOf } from '@/lib/duekind/agent';
import { insertCall } from '@/lib/duekind/calls';
import { alertEscalation, confirmPromise } from '@/lib/duekind/outbound';
import { auditTranscript, postCall } from '@/lib/duekind/postcall';
import { getAccount } from '@/lib/duekind/queries';
import { LENDER, STATES } from '@/lib/duekind/types';
import type { SendResult } from '@/lib/integrations/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const offer = z.object({ first_payment: z.number(), installments: z.number(), discount_pct: z.number() });
const body = z.object({
  accountId: z.string().max(20),
  lang: z.enum(['en', 'hinglish', 'hi', 'ar']).optional(),
  engine: z.enum(['text', 'browser']),
  agentKind: z.enum(['scripted', 'llm']),
  finalState: z.enum(STATES),
  transcript: z.array(z.object({ role: z.enum(['agent', 'borrower']), text: z.string().max(1200), state: z.enum(STATES).optional(), guard: z.array(z.string()).optional() })).max(60),
  offers: z.array(offer.nullable()).max(40).default([]),
  promise: z.object({ amount: z.number(), date: z.string(), method: z.string() }).nullable(),
  lastOffer: offer.nullable(),
  guardFlags: z.array(z.string()).max(60).default([]),
  blocked: z.number().int().default(0),
  offersCorrected: z.number().int().default(0),
});

/**
 * Ends a browser/text call: independent audit, CRM note, WhatsApp text, saved to the calls gallery.
 * After a promise the confirmation goes to the owner's WhatsApp; after hardship, a dispute or a stop-calling request an alert
 * goes to the supervisor channel. In mock mode both are written to the Outbox. `sent` reports what happened, for the toast.
 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  const b = parsed.data;
  const found = await getAccount(b.accountId);
  const account = found && b.lang ? { ...found, language: b.lang } : found;
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  const outcome = outcomeOf(b.finalState, !!b.promise && b.finalState === 'CLOSE');
  const audit = auditTranscript(account, b.transcript, b.offers);
  const turns = b.transcript.filter((t) => t.role === 'agent').length;
  const post = postCall(account, LENDER[account.market], outcome, b.promise, b.lastOffer, turns);
  const id = await insertCall({
    account_id: account.id, source: 'live', engine: b.engine, agent_kind: b.agentKind, language: account.language, transcript: b.transcript,
    outcome, promise_amount: b.promise?.amount, promise_date: b.promise?.date, promise_method: b.promise?.method,
    compliance_flags: [...new Set([...b.guardFlags, ...audit.violations])], blocked_replies: b.blocked, offers_corrected: b.offersCorrected, turns,
    summary: post.summary, crm_note: post.crmNote, whatsapp: post.whatsapp, next_action: post.nextAction,
  });
  const sent: SendResult[] = [];
  const wa = await confirmPromise(id);
  if (wa) sent.push(wa);
  const alert = await alertEscalation(id, new URL(req.url).origin);
  if (alert) sent.push(alert);
  return NextResponse.json({ id, post, audit, sent });
}
