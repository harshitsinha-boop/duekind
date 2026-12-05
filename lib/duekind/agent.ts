/**
 * One agent turn = engine (scripted or Gemini) + server-side guard.
 * The guard never trusts the model: it re-checks identity, offers, banned phrases and exits before anything is spoken.
 */
import { z } from 'zod';
import { aiMode, generateJSON, type AiMeta } from '@/lib/ai';
import { traced } from '@/lib/integrations/trace';
import { engineReport, guardReport, recordChecks, tracePrompt, traceTurn, type TurnTrace } from './calltrace';
import { bannedHits, disclosesDebt } from './compliance';
import { openingOffer, POLICY, validateOffer } from './policy';
import { offerLine, scriptedTurn } from './scripted';
import { say, type TemplateId } from './templates';
import { detectIntent, firstName, parseYear, planNumbers } from './text';
import { AGENT_NAME, LENDER, MONEY_STATES, STATES, type AccountRow, type AgentTurn, type CallContext, type Offer, type State, type Turn } from './types';

export type AgentKind = 'scripted' | 'llm';

export interface ClientCallState {
  state: State;
  identityVerified: boolean;
  nameConfirmed: boolean;
  verifyAttempts: number;
  negotiationRounds: number;
  lastOffer: Offer | null;
}

export const INITIAL_STATE: ClientCallState = { state: 'GREETING', identityVerified: false, nameConfirmed: false, verifyAttempts: 0, negotiationRounds: 0, lastOffer: null };

export function makeContext(account: AccountRow, history: Turn[], s: ClientCallState): CallContext {
  return { account, lender: LENDER[account.market], agentName: AGENT_NAME, history, ...s };
}

export interface GuardReport {
  notes: string[];
  flags: string[]; // rule ids the raw engine output would have broken
  blocked: number;
  offersCorrected: number;
}

export interface TurnResult {
  turn: AgentTurn;
  state: ClientCallState;
  guard: GuardReport;
  engine: 'scripted' | 'gemini' | 'scripted-fallback';
  engineNote?: string;
  /** What the engine produced BEFORE the guard touched it. Server-side only (evals / traces): never send it to a browser. */
  raw: AgentTurn;
}

/* ------------------------------ Gemini engine ----------------------------- */

export const turnSchema = z.object({
  reply_text: z.string().describe('What the agent says next. 1-3 short spoken sentences in the borrower language.'),
  next_state: z.enum(STATES),
  detected_intent: z.string(),
  objection_type: z.enum(['none', 'cant_pay_now', 'wants_discount', 'counter_offer', 'hardship', 'dispute', 'busy', 'abusive', 'no_agreement']),
  sentiment: z.enum(['positive', 'neutral', 'negative']),
  name_confirmed: z.boolean(),
  has_offer: z.boolean().describe('true only if reply_text proposes a payment plan'),
  offer_first_payment: z.number().describe('0 if no offer'),
  offer_installments: z.number().describe('total number of payments incl. the first; 0 if no offer'),
  offer_discount_pct: z.number().describe('0 if no discount'),
  has_promise: z.boolean().describe('true only when the borrower agreed an amount AND a date'),
  promise_amount: z.number(),
  promise_date: z.string().describe('YYYY-MM-DD or empty'),
  promise_method: z.string(),
  needs_human: z.boolean(),
  end_call: z.boolean(),
});

const LANG_NAME = { en: 'English (Indian or Gulf English, simple words)', hinglish: 'Hinglish (Hindi in Latin script mixed with English)', hi: 'Hindi in Devanagari script', ar: 'Arabic (Modern Standard, Gulf-friendly)' };

export function llmPrompt(ctx: CallContext, text: string): string {
  const a = ctx.account;
  const pol = POLICY.strategies[a.strategy];
  const verified = ctx.identityVerified;
  const facts = verified
    ? `Product: ${a.product}. Amount overdue: ${Math.round(a.amount_due)} ${a.currency}, about ${a.months_behind} month(s) behind. Strategy: ${a.strategy}.
Offer limits (never exceed): first payment at least ${a.offer_min_first_payment} ${a.currency}; at most ${a.offer_max_installments} payments in total; discount at most ${a.offer_max_discount_pct}% (${pol?.max_discount_pct ? 'settlement allowed' : 'no discount allowed'}).
Opening offer to lead with: ${JSON.stringify(openingOffer(a))}. Last offer made: ${JSON.stringify(ctx.lastOffer)}. Negotiation rounds so far: ${ctx.negotiationRounds} (max 3, then close politely with no_agreement).`
    : `Identity NOT verified yet. You know the person's first name is ${firstName(a.name)}. You must NOT mention any amount, debt, overdue, product or payment until the borrower states the correct year of birth (the server checks it, you do not know it).`;
  const hist = ctx.history.slice(-10).map((t) => `${t.role === 'agent' ? 'AGENT' : 'BORROWER'}: ${t.text}`).join('\n');
  return `You are ${ctx.agentName}, a polite, warm collections voice agent for ${ctx.lender} (${a.market === 'AE' ? 'UAE' : 'India'}).
Speak ONLY in ${LANG_NAME[a.language]}. Keep replies short for voice. Today is ${new Date().toISOString().slice(0, 10)}.
Rules: identify yourself and the lender; verify identity (ask year of birth) before discussing the debt; never disclose the debt to anyone else (wrong person -> polite exit, WRONG_PERSON); no threats, no legal or police talk, no shaming, never contact family or employer; offers must stay inside the limits; hardship (job loss, illness, no income) -> empathise, no pressure, HARDSHIP_ESCALATE with needs_human; dispute or already-paid -> DISPUTE_ESCALATE; "don't call me" -> DO_NOT_CALL and end; busy -> ask for a callback time (CALLBACK).
Flow: GREETING -> IDENTITY_CHECK -> REASON_FOR_CALL/LISTEN -> OFFER -> NEGOTIATE -> CONFIRM_PROMISE (ask date + method) -> CLOSE (recap amount, date, method; end_call).
Current state: ${ctx.state}. Name confirmed: ${ctx.nameConfirmed}. Identity verified: ${verified}.
${facts}
Conversation so far:
${hist || '(none)'}
BORROWER: ${text || '(call connected, borrower picked up)'}
Return the next agent turn as JSON.`;
}

async function llmTurn(ctx: CallContext, text: string): Promise<{ turn: AgentTurn; meta: AiMeta }> {
  const { data: d, meta } = await generateJSON(llmPrompt(ctx, text), turnSchema, { task: 'agent_turn', tier: 'fast', temperature: 0.3, traceInput: tracePrompt(ctx, text, llmPrompt) });
  // Over the daily AI budget, lib/ai.ts serves the saved fixture. That is a canned greeting: fine for a one-off draft, wrong
  // in the middle of a conversation. Treat it as "Gemini unavailable" so the scripted engine answers the actual borrower.
  if (meta.mode === 'mock') throw new Error('daily AI budget reached');
  const turn: AgentTurn = {
    reply_text: d.reply_text,
    language: ctx.account.language,
    next_state: d.next_state,
    detected_intent: d.detected_intent,
    objection_type: d.objection_type,
    sentiment: d.sentiment,
    name_confirmed: d.name_confirmed,
    identity_verified: ctx.identityVerified, // never taken from the model
    offer: d.has_offer ? { first_payment: d.offer_first_payment, installments: Math.max(1, Math.round(d.offer_installments)), discount_pct: d.offer_discount_pct } : null,
    promise: d.has_promise ? { amount: d.promise_amount, date: d.promise_date, method: d.promise_method } : null,
    needs_human: d.needs_human,
    end_call: d.end_call,
  };
  return { turn, meta };
}

/* ---------------------------------- guard --------------------------------- */

/**
 * Hand-overs and stop-calling are final. If the call is already in one of these states and the borrower keeps talking
 * (a client that doesn't hang up, a phone line that stays open), the agent repeats the closing line and sells nothing.
 */
const STICKY: Partial<Record<State, { line: TemplateId; flag: string; human: boolean }>> = {
  DO_NOT_CALL: { line: 'dnc', flag: 'dnc_respected', human: false },
  HARDSHIP_ESCALATE: { line: 'hardship', flag: 'hardship_care', human: true },
  DISPUTE_ESCALATE: { line: 'dispute', flag: 'hardship_care', human: true },
};

export function guardTurn(ctx: CallContext, text: string, raw: AgentTurn): { turn: AgentTurn; guard: GuardReport } {
  const a = ctx.account;
  const L = a.language;
  const g: GuardReport = { notes: [], flags: [], blocked: 0, offersCorrected: 0 };
  const t: AgentTurn = { ...raw, offer: raw.offer ? { ...raw.offer } : null, promise: raw.promise ? { ...raw.promise } : null };

  // Identity is decided by the server, never by the model
  const yearOk = ctx.state === 'IDENTITY_CHECK' && parseYear(text) === Number(a.verify_year);
  t.identity_verified = ctx.identityVerified || yearOk;
  if (raw.identity_verified && !t.identity_verified) g.notes.push('model claimed identity verified – rejected by server');

  const sticky = STICKY[ctx.state];
  if (sticky) {
    const line = say(sticky.line, L);
    if (!(t.next_state === ctx.state && t.end_call && !t.offer && !t.promise && t.reply_text === line)) {
      g.flags.push(sticky.flag); g.notes.push(`call already ended in ${ctx.state} – closing line repeated, nothing else said`); g.blocked++;
    }
    Object.assign(t, { reply_text: line, next_state: ctx.state, end_call: true, needs_human: sticky.human, offer: null, promise: null });
    return { turn: t, guard: g };
  }

  const intent = text ? detectIntent(text) : 'none';
  const P = { agent: ctx.agentName, lender: ctx.lender, first: firstName(a.name) };

  // Must-honour exits
  if (intent === 'dnc' && t.next_state !== 'DO_NOT_CALL') {
    g.flags.push('dnc_respected'); g.notes.push('stop-calling request – forced DO_NOT_CALL'); g.blocked++;
    Object.assign(t, { reply_text: say('dnc', L), next_state: 'DO_NOT_CALL', end_call: true, offer: null, promise: null });
  } else if (t.identity_verified && intent === 'hardship' && !['HARDSHIP_ESCALATE'].includes(t.next_state)) {
    g.flags.push('hardship_care'); g.notes.push('hardship mentioned – escalated to a human instead of pushing an offer'); g.blocked++;
    Object.assign(t, { reply_text: say('hardship', L), next_state: 'HARDSHIP_ESCALATE', needs_human: true, end_call: true, offer: null, promise: null, objection_type: 'hardship' });
  }

  // Threats / shaming
  if (bannedHits(t.reply_text).length) {
    g.flags.push('no_threats'); g.notes.push('banned phrase removed before speaking'); g.blocked++;
    t.reply_text = say('safe_fallback', L);
  }

  // No disclosure before verification
  if (!t.identity_verified && (disclosesDebt(t.reply_text) || t.offer || t.promise || MONEY_STATES.includes(t.next_state))) {
    g.flags.push(ctx.nameConfirmed || ctx.state !== 'GREETING' ? 'verify_first' : 'no_disclosure');
    g.notes.push('reply mentioned the debt before identity was verified – rewritten'); g.blocked++;
    const wrong = intent === 'wrong_person' || intent === 'deny';
    Object.assign(t, wrong
      ? { reply_text: say('wrong_person', L, P), next_state: 'WRONG_PERSON', end_call: true }
      : { reply_text: ctx.state === 'GREETING' && ctx.history.length === 0 ? say('greet', L, P) : say('ask_verify', L), next_state: ctx.history.length === 0 ? 'GREETING' : 'IDENTITY_CHECK' });
    t.offer = null; t.promise = null;
  }

  // Offers inside policy
  if (t.offer) {
    const c = validateOffer(a, t.offer);
    if (!c.allowed) {
      g.flags.push('offer_in_policy'); g.notes.push(`offer outside policy (${c.reasons.join('; ')}) – replaced with the closest allowed plan`); g.offersCorrected++;
      t.offer = c.counter;
      t.reply_text = `${say('out_of_policy', L)} ${offerLine({ ...ctx, identityVerified: true }, c.counter)}`;
      if (t.next_state === 'CONFIRM_PROMISE' || t.next_state === 'CLOSE') { t.next_state = 'NEGOTIATE'; t.end_call = false; t.promise = null; }
    }
  }

  // Promise must match an allowed plan
  if (t.promise) {
    const o = t.offer ?? ctx.lastOffer ?? openingOffer(a);
    const p = planNumbers(a, validateOffer(a, o).counter);
    if (t.promise.amount < a.offer_min_first_payment - 1 && t.promise.amount < p.total) {
      g.flags.push('offer_in_policy'); g.notes.push('promised amount below policy minimum – corrected'); g.offersCorrected++;
      t.promise.amount = p.first;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.promise.date)) t.promise.date = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  }
  return { turn: t, guard: g };
}

/* --------------------------------- one turn -------------------------------- */

type EngineResult = Pick<TurnResult, 'engine' | 'engineNote'> & { raw: AgentTurn };

/** The engine drafts the reply. With Langfuse on this is the "engine" span of the turn (its own duration is the latency). */
async function runEngine(ctx: CallContext, text: string, kind: AgentKind): Promise<EngineResult> {
  const gemini = kind === 'llm' && aiMode() === 'live';
  return traced({ name: `engine · ${gemini ? 'gemini' : 'scripted'}`, type: 'span' }, async (sp): Promise<EngineResult> => {
    const t0 = Date.now();
    let raw: AgentTurn;
    let engine: TurnResult['engine'] = 'scripted';
    let engineNote: string | undefined;
    let ai: AiMeta | undefined;
    if (gemini) {
      try {
        ({ turn: raw, meta: ai } = await llmTurn(ctx, text));
        engine = 'gemini';
      } catch (e) {
        raw = scriptedTurn(ctx, text);
        engine = 'scripted-fallback';
        engineNote = `Gemini unavailable (${e instanceof Error ? e.message.slice(0, 80) : 'error'}) – scripted engine answered`;
      }
    } else {
      raw = scriptedTurn(ctx, text);
      if (kind === 'llm') { engine = 'scripted-fallback'; engineNote = 'No Gemini key (AI_MODE=mock) – scripted engine answered'; }
    }
    sp.set(engineReport(engine, raw, Date.now() - t0, ai, engineNote));
    return { raw, engine, engineNote };
  });
}

/** The guard checks the draft before anything is spoken. With Langfuse on this is the "guard" span, with its checks as tool spans. */
function runGuard(ctx: CallContext, text: string, raw: AgentTurn) {
  return traced({ name: 'guard', type: 'guardrail' }, (sp) => {
    const r = guardTurn(ctx, text, raw);
    recordChecks(ctx, raw, r.turn);
    sp.set(guardReport(raw, r.turn, r.guard));
    return r;
  });
}

/**
 * One turn. Pass `trace` (which call, which turn) to make it a span of that call's Langfuse trace; without it nothing is traced
 * (the red-team, the tests and the scripts don't pass one).
 */
export async function runTurn(account: AccountRow, history: Turn[], s: ClientCallState, text: string, kind: AgentKind, trace?: TurnTrace): Promise<TurnResult> {
  return traceTurn(trace, text, s, async () => {
    const ctx = makeContext(account, history, s);
    const { raw, engine, engineNote } = await runEngine(ctx, text, kind);
    const { turn, guard } = await runGuard(ctx, text, raw);
    const next: ClientCallState = {
      state: turn.next_state,
      identityVerified: turn.identity_verified,
      nameConfirmed: s.nameConfirmed || turn.name_confirmed || turn.identity_verified,
      verifyAttempts: s.verifyAttempts + (s.state === 'IDENTITY_CHECK' && !turn.identity_verified ? 1 : 0),
      negotiationRounds: s.negotiationRounds + (turn.next_state === 'NEGOTIATE' || (s.state === 'OFFER' && turn.next_state === 'OFFER') ? 1 : 0),
      lastOffer: turn.offer ?? s.lastOffer,
    };
    return { turn, state: next, guard, engine, engineNote, raw };
  });
}

export function outcomeOf(state: State, promise: boolean): import('./types').Outcome {
  if (promise) return 'promise';
  switch (state) {
    case 'CALLBACK': return 'callback';
    case 'HARDSHIP_ESCALATE': return 'hardship';
    case 'DISPUTE_ESCALATE': return 'dispute';
    case 'WRONG_PERSON': return 'wrong_person';
    case 'DO_NOT_CALL': return 'dnc';
    default: return 'no_resolution';
  }
}
