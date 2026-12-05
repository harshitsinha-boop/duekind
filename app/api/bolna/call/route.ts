import { NextResponse } from 'next/server';
import { z } from 'zod';
import { timingSafeEqual } from 'node:crypto';
import { bolnaConfigured, startCall } from '@/lib/duekind/bolna';
import { callRef, callStep } from '@/lib/duekind/calltrace';
import { insertCall, newId, quotaUsed, takeQuota } from '@/lib/duekind/calls';
import { callingWindow } from '@/lib/duekind/compliance';
import { getAccount } from '@/lib/duekind/queries';

export const dynamic = 'force-dynamic';

const CAP = () => Math.max(0, Number(process.env.LIVE_CALL_DAILY_CAP ?? 5));
const body = z.object({ accountId: z.string().max(20), phone: z.string().regex(/^\+\d{8,15}$/, 'Use international format, e.g. +9198xxxxxxxx'), passcode: z.string().max(100), consent: z.literal(true) });

function same(a: string, b: string) {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET() {
  return NextResponse.json({ configured: bolnaConfigured() && !!process.env.LIVE_CALL_PASSCODE, cap: CAP(), used: await quotaUsed().catch(() => 0) });
}

/** Places a REAL phone call through Bolna. Guarded by passcode, consent tick-box, calling window and a daily cap. */
export async function POST(req: Request) {
  if (!bolnaConfigured() || !process.env.LIVE_CALL_PASSCODE) return NextResponse.json({ error: 'Live calling is not configured on this deployment.' }, { status: 503 });
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Bad request' }, { status: 400 });
  const { accountId, phone, passcode } = parsed.data;
  if (!same(passcode, process.env.LIVE_CALL_PASSCODE)) return NextResponse.json({ error: 'Wrong passcode.' }, { status: 401 });
  const account = await getAccount(accountId);
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  const w = callingWindow(account.market);
  if (!w.allowed) return NextResponse.json({ error: `Outside the calling window (${w.window} ${w.timezone}, now ${w.localTime}). The agent never calls at night.` }, { status: 409 });
  const q = await takeQuota(CAP());
  if (!q.ok) return NextResponse.json({ error: `Daily live-call limit reached (${CAP()}). Watch the recorded calls instead.` }, { status: 429 });
  // The call's id is made first: it is also the id of the call's Langfuse trace (when keys are set), which starts with this span.
  const id = newId('call');
  try {
    const executionId = await callStep(callRef(id, 'bolna', account, 'bolna'), 'place call', { market: account.market, language: account.language }, async (sp) => {
      const { executionId } = await startCall(account, phone);
      await insertCall({ id, account_id: account.id, source: 'bolna', engine: 'bolna-phone', agent_kind: 'bolna', language: account.language, status: 'queued', bolna_execution_id: executionId });
      sp.set({ output: { status: 'queued' }, metadata: { executionId } });
      return executionId;
    });
    return NextResponse.json({ id, executionId, used: q.used, cap: CAP() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
