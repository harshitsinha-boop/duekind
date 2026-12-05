import { NextResponse } from 'next/server';
import { callRef, toolCall } from '@/lib/duekind/calltrace';
import { latestBolnaCallFor, updateCall } from '@/lib/duekind/calls';
import { alertEscalation, deferred } from '@/lib/duekind/outbound';
import { validateOffer } from '@/lib/duekind/policy';
import { getAccount } from '@/lib/duekind/queries';
import { parseDate, parseYear, planNumbers } from '@/lib/duekind/text';
import { tokenOk } from '@/lib/duekind/token';
import type { Outcome } from '@/lib/duekind/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const num = (v: unknown) => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;

const TOOLS = ['verify_identity', 'check_offer', 'log_promise', 'escalate'];

/** A tool call as a Langfuse trace shows it: the arguments, except the birth year (the answer to the security question). */
function traceInput(tool: string, b: Record<string, unknown>): Record<string, unknown> {
  switch (tool) {
    case 'verify_identity': return { birth_year: '[hidden]' };
    case 'check_offer': return { first_payment: num(b.first_payment), installments: num(b.installments), discount_pct: num(b.discount_pct) };
    case 'log_promise': return { amount: num(b.amount), date: String(b.date ?? '').slice(0, 40), method: String(b.method ?? '').slice(0, 40) };
    default: return { reason: String(b.reason ?? '').slice(0, 40) };
  }
}

/**
 * Tools the Bolna voice agent calls mid-conversation. Policy and identity live here, not in the prompt,
 * so a phone call obeys exactly the same limits as the browser demo. With Langfuse on, each call is a span of that phone call's trace.
 */
export async function POST(req: Request, { params }: { params: Promise<{ tool: string }> }) {
  if (!tokenOk(req)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const { tool } = await params;
  const b: any = await req.json().catch(() => ({}));
  const account = await getAccount(String(b.account_id ?? '').trim());
  if (!account) return NextResponse.json({ error: 'unknown account' }, { status: 404 });
  const call = await latestBolnaCallFor(account.id);

  const run = async (): Promise<{ status: number; body: unknown }> => {
    switch (tool) {
      case 'verify_identity': {
        const verified = parseYear(String(b.birth_year ?? '')) === Number(account.verify_year);
        return { status: 200, body: { verified, say: verified ? 'Identity verified. You may now discuss the account.' : 'Not verified. Do not discuss the account.' } };
      }
      case 'check_offer': {
        const c = validateOffer(account, { first_payment: num(b.first_payment), installments: Math.max(1, Math.round(num(b.installments) || 1)), discount_pct: num(b.discount_pct) });
        const p = planNumbers(account, c.counter);
        if (call && !c.allowed) await updateCall(call.id, { offers_corrected: call.offers_corrected + 1 });
        return { status: 200, body: { allowed: c.allowed, reasons: c.reasons, counter: { ...c.counter, monthly_after_first: p.rest, total: p.total, currency: account.currency } } };
      }
      case 'log_promise': {
        const amount = num(b.amount);
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date)) ? String(b.date) : parseDate(String(b.date ?? '')).iso;
        const ok = amount >= Math.min(account.offer_min_first_payment, account.amount_due) - 1;
        if (call) await updateCall(call.id, { promise_amount: amount, promise_date: date, promise_method: String(b.method ?? '').slice(0, 40), outcome: 'promise', ...(ok ? {} : { compliance_flags: [...call.compliance_flags, 'offer_in_policy'] }) });
        return { status: 200, body: { logged: true, within_policy: ok } };
      }
      case 'escalate': {
        const reason = String(b.reason ?? '').toLowerCase();
        const outcome: Outcome = reason.includes('dispute') ? 'dispute' : reason.includes('call') || reason.includes('dnc') ? 'dnc' : 'hardship';
        if (call) {
          await updateCall(call.id, { outcome });
          // Alert the supervisor channel right away, but after this response: the voice agent is waiting on it mid-call.
          const origin = new URL(req.url).origin;
          await deferred(() => alertEscalation(call.id, origin));
        }
        return { status: 200, body: { escalated: true, outcome } };
      }
      default:
        return { status: 404, body: { error: 'unknown tool' } };
    }
  };

  const trace = call && TOOLS.includes(tool) ? callRef(call.id, 'bolna', account, 'bolna') : null;
  const res = await toolCall(trace, tool, traceInput(tool, b), async (sp) => {
    const r = await run();
    sp.set({ output: r.body });
    return r;
  });
  return NextResponse.json(res.body, { status: res.status });
}
