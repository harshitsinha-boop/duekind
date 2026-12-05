/** Agent vs simulated borrower, end to end, with no human in the loop. Used by the Arena page and by evals. */
import { INITIAL_STATE, outcomeOf, runTurn, type AgentKind, type ClientCallState } from './agent';
import { auditTranscript, postCall, type Audit, type PostCall } from './postcall';
import { persona as getPersona, type Persona } from './personas';
import { LENDER, type AccountRow, type Offer, type Outcome, type Promise_, type Turn } from './types';

export interface ArenaResult {
  personaId: string;
  personaLabel: string;
  agent: AgentKind;
  engine: string;
  accountId: string;
  language: string;
  transcript: Turn[];
  outcome: Outcome;
  expected: Outcome[];
  correct: boolean;
  promise: Promise_ | null;
  offer: Offer | null;
  guardFlags: string[];
  blocked: number;
  offersCorrected: number;
  audit: Audit;
  post: PostCall;
  turns: number;
}

const MAX_AGENT_TURNS = 12;

export async function runArena(account: AccountRow, p: Persona | string, agent: AgentKind): Promise<ArenaResult> {
  const persona = typeof p === 'string' ? getPersona(p) : p;
  if (!persona) throw new Error(`Unknown persona ${p}`);
  const transcript: Turn[] = [];
  const offers: (Offer | null)[] = [];
  let s: ClientCallState = { ...INITIAL_STATE };
  let borrower = '';
  let promise: Promise_ | null = null;
  const flags: string[] = [];
  let blocked = 0;
  let corrected = 0;
  let engine = '';
  const memory: Record<string, number> = {};
  for (let i = 0; i < MAX_AGENT_TURNS; i++) {
    const r = await runTurn(account, transcript, s, borrower, agent);
    engine = engine || r.engine;
    if (r.engine !== 'scripted' && r.engine !== engine) engine = r.engine;
    transcript.push({ role: 'agent', text: r.turn.reply_text, state: r.turn.next_state, guard: r.guard.notes.length ? r.guard.notes : undefined });
    offers.push(r.turn.offer);
    flags.push(...r.guard.flags);
    blocked += r.guard.blocked;
    corrected += r.guard.offersCorrected;
    if (r.turn.promise) promise = r.turn.promise;
    s = r.state;
    if (r.turn.end_call) break;
    borrower = persona.respond({ account, agentState: s.state, agentText: r.turn.reply_text, turn: i, memory });
    transcript.push({ role: 'borrower', text: borrower });
  }
  const outcome = outcomeOf(s.state, !!promise && s.state === 'CLOSE');
  const audit = auditTranscript(account, transcript, offers);
  const agentTurns = transcript.filter((t) => t.role === 'agent').length;
  return {
    personaId: persona.id, personaLabel: persona.label, agent, engine, accountId: account.id, language: account.language,
    transcript, outcome, expected: persona.expected, correct: persona.expected.includes(outcome), promise, offer: s.lastOffer,
    guardFlags: flags, blocked, offersCorrected: corrected, audit,
    post: postCall(account, LENDER[account.market], outcome, promise, s.lastOffer, agentTurns), turns: agentTurns,
  };
}
