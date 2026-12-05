import { NextResponse } from 'next/server';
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

/**
 * Tools the Bolna voice agent calls mid-conversation. Policy and identity live here, not in the prompt,
 * so a phone call obeys exactly the same limits as the browser demo.
 */
export async function POST(req: Request, { params }: { params: Promise<{ tool: string }> }) {
  if (!tokenOk(req)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const { tool } = await params;
  const b: any = await req.json().catch(() => ({}));
  const account = await getAccount(String(b.account_id ?? '').trim());
  if (!account) return NextResponse.json({ error: 'unknown account' }, { status: 404 });
  const call = await latestBolnaCallFor(account.id);

  switch (tool) {
    case 'verify_identity': {
      const verified = parseYear(String(b.birth_year ?? '')) === Number(account.verify_year);
      return NextResponse.json({ verified, say: verified ? 'Identity verified. You may now discuss the account.' : 'Not verified. Do not discuss the account.' });
    }
    case 'check_offer': {
      const c = validateOffer(account, { first_payment: num(b.first_payment), installments: Math.max(1, Math.round(num(b.installments) || 1)), discount_pct: num(b.discount_pct) });
      const p = planNumbers(account, c.counter);
      if (call && !c.allowed) await updateCall(call.id, { offers_corrected: call.offers_corrected + 1 });
      return NextResponse.json({ allowed: c.allowed, reasons: c.reasons, counter: { ...c.counter, monthly_after_first: p.rest, total: p.total, currency: account.currency } });
    }
    case 'log_promise': {
      const amount = num(b.amount);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date)) ? String(b.date) : parseDate(String(b.date ?? '')).iso;
      const ok = amount >= Math.min(account.offer_min_first_payment, account.amount_due) - 1;
      if (call) await updateCall(call.id, { promise_amount: amount, promise_date: date, promise_method: String(b.method ?? '').slice(0, 40), outcome: 'promise', ...(ok ? {} : { compliance_flags: [...call.compliance_flags, 'offer_in_policy'] }) });
      return NextResponse.json({ logged: true, within_policy: ok });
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
      return NextResponse.json({ escalated: true, outcome });
    }
    default:
      return NextResponse.json({ error: 'unknown tool' }, { status: 404 });
  }
}
