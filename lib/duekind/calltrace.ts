/**
 * What DueKind tells Langfuse. Optional: with no keys every function here does nothing, and none of them can throw into a call
 * (the mechanics, and that promise, are in lib/integrations/trace.ts).
 *
 * One trace per call:
 *
 *   turn 1 … turn N      the borrower's words in, the reply that was actually spoken out
 *     engine · scripted | gemini   who wrote the draft and how long it took; a Gemini call also shows as a generation (model, tokens)
 *     guard                        what the server-side guard did to the draft: the rules it flagged, and whether it rewrote the reply
 *       verify_identity, check_offer   the two checks the guard runs (the phone agent calls the same two as tools)
 *   after call           the outcome, the independent audit and the follow-ups (WhatsApp, supervisor alert)
 *   + scores             `outcome` on every call; in the Arena also `correct` (was it the right outcome for that borrower)
 *
 * A phone call has no turns of ours (Bolna runs the conversation), so its trace is the tool calls Bolna made to our server
 * (verify_identity, check_offer, log_promise, escalate) and the after-call span.
 *
 * What is sent: ids and labels, never a full name, a phone number or a birth year. The words are the demo's own: what a visitor typed
 * or the simulated borrower said, cut to 500 characters (the agent's replies can include the borrower's first name). Until the borrower
 * is verified, any year they say is masked: that is where the answer to the security question is given.
 */
import type { AiMeta } from '@/lib/ai';
import { langfuseLive, scrub } from '@/lib/integrations/env';
import { NOOP_SPAN, record, scoreTrace, traced, type CallRef, type LiveSpan, type Score, type SpanPatch } from '@/lib/integrations/trace';
import type { ClientCallState, GuardReport, TurnResult } from './agent';
import { validateOffer } from './policy';
import { normalizeDigits } from './text';
import type { AccountRow, AgentTurn, CallContext, Outcome, Promise_ } from './types';

export type CallSource = 'live' | 'arena' | 'bolna';
const SOURCE_LABEL: Record<CallSource, string> = { live: 'browser', arena: 'arena', bolna: 'phone' };

/** The trace of one call. `id` is the call's id: the same id is always the same trace. */
export function callRef(id: string, source: CallSource, account: AccountRow, agent: string, extra: Record<string, unknown> = {}): CallRef {
  const label = SOURCE_LABEL[source];
  return {
    id,
    name: `DueKind call · ${label}`,
    tags: ['duekind', label, account.language, agent],
    metadata: { accountId: account.id, market: account.market, language: account.language, strategy: account.strategy, agent, ...extra },
  };
}

/** Where a turn sits: which call's trace it belongs to, and which turn of the call it is. */
export interface TurnTrace { call: CallRef; turn: number }

const MAX_TEXT = 500;
const YEAR = /\b(19[2-9]\d|200\d|201\d)\b/g;

/** Text for a trace: secrets scrubbed, cut to 500 characters, and (before the borrower is verified) years masked. */
export function traceText(text: string, opts: { maskYears?: boolean } = {}): string {
  let t = scrub(text);
  if (opts.maskYears) t = normalizeDigits(t).replace(YEAR, '[year]');
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}…` : t;
}

/**
 * The Gemini prompt as Langfuse should show it. The model gets the prompt as it is; the trace gets a copy in which every year the
 * borrower said before they were verified is masked (the prompt repeats the conversation, so it would otherwise carry the birth year).
 * `build` is the prompt builder. `undefined` when tracing is off, so nothing is built for nothing.
 */
export function tracePrompt(ctx: CallContext, text: string, build: (c: CallContext, t: string) => string): string | undefined {
  if (!langfuseLive()) return undefined;
  // A verified borrower's earlier words stay masked up to the moment the agent moved past the identity check (that is where the year was said).
  let movedOn = false;
  const history = ctx.history.map((h) => {
    if (h.role === 'agent' && h.state && h.state !== 'GREETING' && h.state !== 'IDENTITY_CHECK') movedOn = true;
    return h.role === 'borrower' && !(ctx.identityVerified && movedOn) ? { ...h, text: traceText(h.text, { maskYears: true }) } : h;
  });
  return build({ ...ctx, history }, ctx.identityVerified ? text : traceText(text, { maskYears: true }));
}

/* ----------------------------------- a turn ----------------------------------- */

const intervened = (g: GuardReport) => g.flags.length > 0 || g.notes.length > 0 || g.offersCorrected > 0;

/** One agent turn as a span of the call's trace. Without a `trace` (red-team, tests, scripts) it just runs the turn. */
export function traceTurn(tt: TurnTrace | undefined, borrower: string, before: ClientCallState, work: () => Promise<TurnResult>): Promise<TurnResult> {
  if (!tt || !langfuseLive()) return work();
  return traced(
    {
      name: `turn ${tt.turn}`, type: 'agent', call: tt.call,
      input: borrower ? traceText(borrower, { maskYears: !before.identityVerified }) : '(the borrower picks up)',
      metadata: { turn: tt.turn, stateBefore: before.state },
    },
    async (sp) => {
      const r = await work();
      // A turn is worth a look in the trace tree when the guard stepped in, or when Gemini was meant to answer and the scripted engine did.
      const note = intervened(r.guard) ? `guard stepped in: ${r.guard.flags.join(', ') || r.guard.notes[0]}` : r.engine === 'scripted-fallback' ? r.engineNote ?? 'the scripted engine answered' : undefined;
      sp.set({
        output: traceText(r.turn.reply_text),
        metadata: { stateAfter: r.state.state, engine: r.engine, intent: r.turn.detected_intent, objection: r.turn.objection_type, guardFlags: r.guard.flags, endCall: r.turn.end_call },
        level: note ? 'WARNING' : undefined,
        statusMessage: note,
      });
      return r;
    },
  );
}

/** What the engine span shows once the draft exists: who wrote it, how long it took, and for Gemini the model and tokens. */
export function engineReport(engine: TurnResult['engine'], raw: AgentTurn, latencyMs: number, ai?: AiMeta, note?: string): SpanPatch {
  return {
    output: traceText(raw.reply_text),
    metadata: {
      engine, latencyMs, nextState: raw.next_state, intent: raw.detected_intent, objection: raw.objection_type,
      ...(ai ? { model: ai.model, aiMode: ai.mode, inputTokens: ai.inputTokens, outputTokens: ai.outputTokens } : {}),
    },
    level: engine === 'scripted-fallback' ? 'WARNING' : undefined,
    statusMessage: note,
  };
}

/** What the guard span shows: the draft it was given, the reply it let through, the rules it flagged, and whether it rewrote the draft (yes/no). */
export function guardReport(raw: AgentTurn, out: AgentTurn, g: GuardReport): SpanPatch {
  return {
    input: traceText(raw.reply_text),
    output: traceText(out.reply_text),
    metadata: { flags: g.flags, notes: g.notes, rewritten: raw.reply_text !== out.reply_text, blocked: g.blocked, offersCorrected: g.offersCorrected, nextState: out.next_state },
    level: intervened(g) ? 'WARNING' : undefined,
    statusMessage: intervened(g) ? `stepped in: ${g.flags.join(', ') || g.notes[0]}` : undefined,
  };
}

/**
 * The two checks the guard runs, as tool spans inside the guard span: the identity check (while the agent is asking for it) and the
 * offer check (when the draft proposed a plan). The phone agent calls the same two functions as tools. The birth year isn't recorded.
 */
export function recordChecks(ctx: CallContext, raw: AgentTurn, out: AgentTurn): void {
  if (ctx.state === 'IDENTITY_CHECK') record({ name: 'verify_identity', input: { attempt: ctx.verifyAttempts + 1 }, output: { verified: out.identity_verified } });
  if (raw.offer) {
    const c = validateOffer(ctx.account, raw.offer);
    record({ name: 'check_offer', input: raw.offer, output: { allowed: c.allowed, reasons: c.reasons, counter: c.counter }, level: c.allowed ? undefined : 'WARNING' });
  }
}

/* ------------------------- the rest of a call: tools, wrap-up, scores ------------------------- */

/** A named top-level span of a call (placing a phone call, the wrap-up). With no `call` the work just runs. */
export function callStep<T>(call: CallRef | null | undefined, name: string, input: unknown, work: (sp: LiveSpan) => Promise<T>): Promise<T> {
  return call ? traced({ name, type: 'span', call, input }, work) : work(NOOP_SPAN);
}

/** The wrap-up of a call (audit, CRM note, follow-ups) as the last span of its trace. */
export const afterCall = <T>(call: CallRef | null | undefined, input: unknown, work: (sp: LiveSpan) => Promise<T>): Promise<T> => callStep(call, 'after call', input, work);

/** One tool call the phone agent made to our server, as a span of that call's trace. With no `call` the work just runs. */
export function toolCall<T>(call: CallRef | null | undefined, tool: string, input: unknown, work: (sp: LiveSpan) => Promise<T>): Promise<T> {
  return call ? traced({ name: tool, type: 'tool', call, input }, work) : work(NOOP_SPAN);
}

/** What the after-call span shows. `violations` are the rules the independent audit found broken in what was said. */
export function wrapUpReport(w: { outcome: Outcome; turns: number; promise?: Promise_ | null; violations?: string[]; followUps?: { channel: string; status: string }[]; costUsd?: number | null; note?: string; meta?: Record<string, unknown> }): SpanPatch {
  const violations = w.violations ?? [];
  return {
    output: {
      outcome: w.outcome, turns: w.turns,
      promise: w.promise ? { amount: w.promise.amount, date: w.promise.date, method: w.promise.method } : null,
      auditViolations: violations,
      followUps: (w.followUps ?? []).map((f) => ({ channel: f.channel, status: f.status })),
      ...(w.costUsd != null ? { costUsd: w.costUsd } : {}),
    },
    metadata: w.meta,
    level: violations.length ? 'WARNING' : undefined,
    statusMessage: violations.length ? `audit found: ${violations.join(', ')}` : w.note,
  };
}

/** A call id the browser may send back to us: letters, digits, dash and underscore. Anything else is ignored and a new id is made. */
export const validCallId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);

/**
 * Scores the call's trace with its outcome. In the Arena, where the right outcome for each borrower is known, also with whether it
 * was right. Runs after the response has gone out; never throws.
 */
export function scoreCall(call: CallRef, outcome: Outcome, verdict?: { expected: Outcome[]; correct: boolean }): Promise<void> {
  if (!langfuseLive()) return Promise.resolve();
  const scores: Score[] = [{ name: 'outcome', value: outcome, type: 'CATEGORICAL' }];
  if (verdict) scores.push({ name: 'correct', value: verdict.correct ? 1 : 0, type: 'BOOLEAN', comment: `expected ${verdict.expected.join(' or ')}, got ${outcome}` });
  return scoreTrace(call.id, scores);
}
