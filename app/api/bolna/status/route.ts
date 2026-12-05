import { NextResponse } from 'next/server';
import { getCall, updateCall } from '@/lib/duekind/calls';
import { getExecution, parseTranscript, TERMINAL } from '@/lib/duekind/bolna';

export const dynamic = 'force-dynamic';

/** Polled by the call screen. Falls back to asking Bolna directly if the webhook has not arrived yet. */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  let call = await getCall(id);
  if (!call || call.source !== 'bolna') return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (call.status !== 'completed' && call.bolna_execution_id && process.env.BOLNA_API_KEY) {
    try {
      const ex = await getExecution(call.bolna_execution_id);
      const st = String(ex?.status ?? '').toLowerCase();
      if (st && st !== call.status) {
        await updateCall(call.id, { status: st, ...(st === 'completed' && !call.transcript.length ? { transcript: parseTranscript(ex.transcript) } : {}) });
        call = await getCall(id);
      }
    } catch { /* webhook will catch up */ }
  }
  return NextResponse.json({ call, terminal: TERMINAL.includes(call!.status) });
}
