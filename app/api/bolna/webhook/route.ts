import { NextResponse } from 'next/server';
import { parseTranscript, TERMINAL } from '@/lib/duekind/bolna';
import { afterCall, callRef, callStep, scoreCall, wrapUpReport } from '@/lib/duekind/calltrace';
import { callByExecution, insertCall, updateCall } from '@/lib/duekind/calls';
import { alertEscalation, confirmPromise } from '@/lib/duekind/outbound';
import { auditTranscript, postCall } from '@/lib/duekind/postcall';
import { getAccount } from '@/lib/duekind/queries';
import { parseYear } from '@/lib/duekind/text';
import { tokenOk } from '@/lib/duekind/token';
import { LENDER, type Outcome } from '@/lib/duekind/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Bolna posts execution updates here (queued -> in-progress -> completed).
 * Only "completed" carries the transcript, recording and cost; other terminal statuses just close the row.
 * A completed call with a logged promise also sends the WhatsApp confirmation, and one that ended in hardship, a dispute or
 * do-not-call makes sure the supervisor alert went out (each only once, even if Bolna repeats the update).
 * With Langfuse on, the end of the call (completed, or any other final status) is the last span of that call's trace and the trace is
 * scored with the outcome. A repeated update is not traced again.
 */
export async function POST(req: Request) {
  if (!tokenOk(req)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const b: any = await req.json().catch(() => null);
  if (!b) return NextResponse.json({ error: 'bad json' }, { status: 400 });
  const execId: string | undefined = b.id || b.execution_id;
  const status: string = String(b.status || b.smart_status || '').toLowerCase();
  if (!execId) return NextResponse.json({ ok: true, ignored: 'no execution id' });

  let call = await callByExecution(execId);
  let created = false; // a row this very update made: whatever it says has not been processed before
  const accountId: string | undefined = call?.account_id || b.context_details?.recipient_data?.account_id || b.user_data?.account_id;
  const account = accountId ? await getAccount(accountId) : null;
  if (!call) {
    if (!account) return NextResponse.json({ ok: true, ignored: 'unknown execution' });
    const id = await insertCall({ account_id: account.id, source: 'bolna', engine: 'bolna-phone', agent_kind: 'bolna', language: account.language, status: status || 'queued', bolna_execution_id: execId });
    created = true;
    call = await callByExecution(execId);
    if (!call) return NextResponse.json({ ok: true, id });
  }

  const trace = account ? callRef(call.id, 'bolna', account, 'bolna') : null;

  if (status !== 'completed') {
    const settling = TERMINAL.includes(status) && !call.outcome;
    await updateCall(call.id, { status: status || call.status, ...(settling ? { outcome: 'no_resolution' as Outcome, summary: `Call ended: ${status}.` } : {}) });
    if (settling) {
      await callStep(trace, 'call ended', { status }, async (sp) => { sp.set({ output: { outcome: 'no_resolution' }, level: 'WARNING', statusMessage: `The call ended: ${status}` }); });
      if (trace) await scoreCall(trace, 'no_resolution');
    }
    return NextResponse.json({ ok: true });
  }

  const first = created || call.status !== 'completed';
  const transcript = parseTranscript(b.transcript);
  // Mark agent turns after the borrower said the right birth year, so the audit knows when verification happened
  let verified = false;
  for (const t of transcript) {
    if (t.role === 'borrower' && account && parseYear(t.text) === Number(account.verify_year)) verified = true;
    else if (t.role === 'agent' && verified) t.state = 'LISTEN';
  }
  const promise = call.promise_amount ? { amount: call.promise_amount, date: call.promise_date ?? '', method: call.promise_method ?? '' } : null;
  const outcome: Outcome = (call.outcome as Outcome) || (promise ? 'promise' : 'no_resolution');
  const audit = account ? auditTranscript(account, transcript) : { violations: [] as string[] };
  const turns = transcript.filter((t) => t.role === 'agent').length;
  const post = account ? postCall(account, LENDER[account.market], outcome, promise, null, turns) : null;
  const cost = Number(b.total_cost ?? b.cost ?? NaN);
  const done = await afterCall(first ? trace : null, { status, turns }, async (sp) => {
    await updateCall(call.id, {
      status: 'completed', transcript, outcome, turns,
      compliance_flags: [...new Set([...call.compliance_flags, ...audit.violations])],
      recording_url: b.telephony_data?.recording_url ?? b.recording_url ?? null,
      cost_usd: Number.isFinite(cost) ? cost : null,
      summary: post?.summary ?? null, crm_note: post?.crmNote ?? null, whatsapp: post?.whatsapp ?? null, next_action: post?.nextAction ?? null,
    });
    const wa = await confirmPromise(call.id);
    const alert = await alertEscalation(call.id, new URL(req.url).origin);
    sp.set(wrapUpReport({ outcome, turns, promise, violations: audit.violations, followUps: [wa, alert].filter((x) => x !== null), costUsd: Number.isFinite(cost) ? cost : null }));
    return { wa, alert };
  });
  if (first && trace) await scoreCall(trace, outcome);
  return NextResponse.json({ ok: true, whatsapp: done.wa?.status ?? null, escalation: done.alert?.status ?? null });
}
