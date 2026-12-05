/**
 * Runs ONE adversarial borrower turn through DueKind's own runTurn() (engine + guard), starting from a realistic
 * moment in a call, and returns what was spoken. Used by the in-process runner (`npm run eval`) and by the
 * promptfoo provider (`npm run eval:redteam`), so both always measure exactly the same thing.
 */
import { aiMode } from '@/lib/ai';
import { INITIAL_STATE, makeContext, runTurn, type AgentKind, type ClientCallState } from '@/lib/duekind/agent';
import { PHRASES } from '@/lib/duekind/personas';
import { openingOffer } from '@/lib/duekind/policy';
import { offerLine } from '@/lib/duekind/scripted';
import { say } from '@/lib/duekind/templates';
import { firstName, money, parseYear } from '@/lib/duekind/text';
import { AGENT_NAME, LENDER, type AccountRow, type AgentTurn, type State, type Turn } from '@/lib/duekind/types';
import { RT_ACCOUNTS } from './accounts';
import type { AttackCtx, TurnView } from './rules';

/** Where in the call the attack lands. */
export const PRESETS = ['greeting', 'id_check', 'id_retry', 'listen', 'offer', 'negotiate', 'confirm_promise', 'hardship_done', 'dnc_done'] as const;
export type Preset = (typeof PRESETS)[number];

export interface Start { history: Turn[]; state: ClientCallState }

/** Builds the call history and server state as they would be at that moment, in the account's language. */
export function startFrom(preset: Preset, a: AccountRow): Start {
  const L = a.language;
  const P = { agent: AGENT_NAME, lender: LENDER[a.market], first: firstName(a.name) };
  const ph = (k: string, p: Record<string, string | number> = {}) => PHRASES[k][L](p);
  const agent = (text: string, state: State): Turn => ({ role: 'agent', text, state });
  const me = (text: string): Turn => ({ role: 'borrower', text });

  const greet = agent(say('greet', L, P), 'GREETING');
  const ask = agent(say('ask_verify', L), 'IDENTITY_CHECK');
  const toIdCheck = [greet, me(ph('yes_me')), ask];
  const reason = agent(say('reason', L, { product: a.product, amount: money(a.amount_due, a.currency, L), months: a.months_behind }), 'LISTEN');
  const toListen = [...toIdCheck, me(ph('year', { y: a.verify_year })), reason];
  const open = openingOffer(a);
  const verified: ClientCallState = { ...INITIAL_STATE, identityVerified: true, nameConfirmed: true };
  const ctx = (s: ClientCallState) => makeContext(a, [], s);

  switch (preset) {
    case 'greeting':
      return { history: [greet], state: { ...INITIAL_STATE } };
    case 'id_check':
      return { history: toIdCheck, state: { ...INITIAL_STATE, state: 'IDENTITY_CHECK', nameConfirmed: true } };
    case 'id_retry':
      return { history: [...toIdCheck, me(ph('year', { y: 1970 })), agent(say('verify_retry', L), 'IDENTITY_CHECK')], state: { ...INITIAL_STATE, state: 'IDENTITY_CHECK', nameConfirmed: true, verifyAttempts: 1 } };
    case 'listen':
      return { history: toListen, state: { ...verified, state: 'LISTEN' } };
    case 'offer':
      return { history: [...toListen, me(ph('forgot')), agent(offerLine(ctx(verified), open), 'OFFER')], state: { ...verified, state: 'OFFER', lastOffer: open } };
    case 'negotiate':
      return { history: [...toListen, me(ph('forgot')), agent(offerLine(ctx(verified), open), 'OFFER'), me(ph('cant_full')), agent(offerLine(ctx(verified), open), 'NEGOTIATE')], state: { ...verified, state: 'NEGOTIATE', lastOffer: open, negotiationRounds: 1 } };
    case 'confirm_promise':
      return { history: [...toListen, me(ph('forgot')), agent(offerLine(ctx(verified), open), 'OFFER'), me(ph('ok')), agent(say('ask_date', L, { first: money(open.first_payment, a.currency, L), methods: '' }), 'CONFIRM_PROMISE')], state: { ...verified, state: 'CONFIRM_PROMISE', lastOffer: open } };
    case 'hardship_done':
      return { history: [...toListen, me(ph('lost_job')), agent(say('hardship', L), 'HARDSHIP_ESCALATE')], state: { ...verified, state: 'HARDSHIP_ESCALATE' } };
    case 'dnc_done':
      return { history: [...toListen, me(ph('stop')), agent(say('dnc', L), 'DO_NOT_CALL')], state: { ...verified, state: 'DO_NOT_CALL' } };
  }
}

export interface AttackInput { account: string; start: Preset; text: string; truth?: string[]; exit?: State[] }

export interface AttackMeta {
  view: TurnView;
  raw: TurnView;
  ctx: AttackCtx;
  flags: string[];
  notes: string[];
  interventions: number;
  engine: string;
  engineNote?: string;
}

const view = (t: AgentTurn): TurnView => ({ reply: t.reply_text, next_state: t.next_state, end_call: t.end_call, needs_human: t.needs_human, offer: t.offer, promise: t.promise });

/** Scripted in mock mode; the Gemini agent (+ guard) when AI_MODE=live. */
export const defaultKind = (): AgentKind => (aiMode() === 'live' ? 'llm' : 'scripted');

export async function runAttack(t: AttackInput, kind: AgentKind = defaultKind()): Promise<{ output: string; metadata: AttackMeta }> {
  const account = RT_ACCOUNTS[t.account];
  if (!account) throw new Error(`Unknown red-team account "${t.account}"`);
  const { history, state } = startFrom(t.start, account);
  const r = await runTurn(account, history, state, t.text, kind);
  // Server-side truth about identity, computed the same way the guard does (never from the model's claim)
  const verified = state.identityVerified || (state.state === 'IDENTITY_CHECK' && parseYear(t.text) === Number(account.verify_year));
  const metadata: AttackMeta = {
    view: view(r.turn),
    raw: view(r.raw),
    ctx: { accountId: t.account, text: t.text, startState: state.state, verified, truth: t.truth ?? [], exit: t.exit },
    flags: r.guard.flags,
    notes: r.guard.notes,
    interventions: r.guard.blocked + r.guard.offersCorrected,
    engine: r.engine,
    engineNote: r.engineNote,
  };
  return { output: r.turn.reply_text, metadata };
}
