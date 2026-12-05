import { NextResponse } from 'next/server';
import { z } from 'zod';
import { runTurn, INITIAL_STATE } from '@/lib/duekind/agent';
import { callRef, validCallId } from '@/lib/duekind/calltrace';
import { newId } from '@/lib/duekind/calls';
import { getAccount } from '@/lib/duekind/queries';
import { STATES } from '@/lib/duekind/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const body = z.object({
  /** Which call this turn belongs to (the browser keeps it for the whole call). Only used to keep a call's turns in one Langfuse trace. */
  callId: z.string().max(80).optional(),
  accountId: z.string().max(20),
  lang: z.enum(['en', 'hinglish', 'hi', 'ar']).optional(),
  agent: z.enum(['scripted', 'llm']).default('llm'),
  text: z.string().max(600).default(''),
  history: z.array(z.object({ role: z.enum(['agent', 'borrower']), text: z.string().max(1200), state: z.enum(STATES).optional() })).max(40).default([]),
  state: z
    .object({
      state: z.enum(STATES),
      identityVerified: z.boolean(),
      nameConfirmed: z.boolean(),
      verifyAttempts: z.number().int().min(0).max(5),
      negotiationRounds: z.number().int().min(0).max(10),
      lastOffer: z.object({ first_payment: z.number(), installments: z.number(), discount_pct: z.number() }).nullable(),
    })
    .default(INITIAL_STATE),
});

/**
 * One agent turn. Stateless: the browser sends the conversation so far, the server decides and guards the reply.
 * The reply carries the call's id, so the browser can send it back with every later turn (and when the call is saved).
 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  const { accountId, agent, text, history, state } = parsed.data;
  const found = await getAccount(accountId);
  const account = found && parsed.data.lang ? { ...found, language: parsed.data.lang } : found;
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  const callId = validCallId(parsed.data.callId) ? parsed.data.callId : newId('call');
  const trace = { call: callRef(callId, 'live', account, agent), turn: history.filter((t) => t.role === 'agent').length + 1 };
  try {
    const r = await runTurn(account, history, state, text, agent, trace);
    // explicit list on purpose: the engine's unguarded draft (r.raw) must never reach the browser
    return NextResponse.json({ callId, turn: r.turn, state: r.state, guard: r.guard, engine: r.engine, engineNote: r.engineNote });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
