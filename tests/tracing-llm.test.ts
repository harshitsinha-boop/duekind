/**
 * B6, the Gemini path of a turn. With AI_MODE=mock the "llm" agent never reaches Gemini, so here the model is stubbed instead: these
 * tests stand in for a live call and check what the trace shows when Gemini answers, when the guard rewrites its draft and when it fails.
 * (The first live check, with a real key, is part of the keys step.)
 */
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { RT_ACCOUNTS } from '@/evals/redteam/accounts';
import { generateJSON, type AiMeta, type AiOptions } from '@/lib/ai';
import { INITIAL_STATE, runTurn, type ClientCallState, type turnSchema } from '@/lib/duekind/agent';
import { callRef } from '@/lib/duekind/calltrace';
import type { Turn } from '@/lib/duekind/types';
import { __testing, traceAi, traceIdFor } from '@/lib/integrations/trace';
import { json, traceReader } from './trace-helpers';

// The agent talks to Gemini through lib/ai.ts: keep everything in it except "is it live" and the call itself.
vi.mock('@/lib/ai', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/ai')>()), aiMode: () => 'live' as const, generateJSON: vi.fn() }));

const exporter = new InMemorySpanExporter();
__testing.useExporter(exporter);
const { spans, named, childrenOf, everything } = traceReader(exporter);

const A = RT_ACCOUNTS.en_plan; // Meera, born 1986
type Draft = z.infer<typeof turnSchema>;
const draft = (o: Partial<Draft> = {}): Draft => ({
  reply_text: 'Hello, am I speaking with Meera?', next_state: 'GREETING', detected_intent: 'greet', objection_type: 'none', sentiment: 'neutral', name_confirmed: false,
  has_offer: false, offer_first_payment: 0, offer_installments: 0, offer_discount_pct: 0, has_promise: false, promise_amount: 0, promise_date: '', promise_method: '', needs_human: false, end_call: false, ...o,
});

const GEMINI: AiMeta = { mode: 'live', model: 'gemini-test-flash', latencyMs: 321, inputTokens: 55, outputTokens: 20 };

/** The model answers with `d`. Like the real lib/ai.ts it reports the call to Langfuse, with the trace copy of the prompt when one is given. */
function geminiSays(d: Partial<Draft>, meta: AiMeta = GEMINI) {
  vi.mocked(generateJSON).mockImplementation((async (prompt: string, _schema: unknown, opts: AiOptions) => {
    const data = draft(d);
    void traceAi({ task: opts.task, model: meta.model, mode: meta.mode, latencyMs: meta.latencyMs, inputTokens: meta.inputTokens, outputTokens: meta.outputTokens, cacheHit: false, input: opts.traceInput ?? prompt, output: JSON.stringify(data) });
    return { data, meta };
  }) as never);
}
const lastCall = () => vi.mocked(generateJSON).mock.calls.at(-1) as unknown as [string, unknown, AiOptions];

const KEYS = { LANGFUSE_PUBLIC_KEY: 'pk-lf-test-1234', LANGFUSE_SECRET_KEY: 'sk-lf-test-5678', LANGFUSE_BASE_URL: 'https://langfuse.test/' };
const on = () => { for (const [k, v] of Object.entries(KEYS)) vi.stubEnv(k, v); };

const negotiating: ClientCallState = { ...INITIAL_STATE, state: 'NEGOTIATE', identityVerified: true, nameConfirmed: true };
const sofar: Turn[] = [{ role: 'agent', text: 'How about three payments?', state: 'NEGOTIATE' }];

beforeEach(() => {
  exporter.reset();
  vi.mocked(generateJSON).mockReset();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 202 })));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('B6: when Gemini writes the draft', () => {
  it('the engine span says Gemini, its model, tokens and time; the Gemini call itself is a generation under it', async () => {
    on();
    geminiSays({});
    const r = await runTurn(A, [], INITIAL_STATE, '', 'llm', { call: callRef('call_llm_ok_0001', 'live', A, 'llm'), turn: 1 });
    expect(r.engine).toBe('gemini');

    const engine = named('engine · gemini')[0];
    expect(engine.meta).toMatchObject({ engine: 'gemini', model: 'gemini-test-flash', aiMode: 'live', inputTokens: 55, outputTokens: 20, nextState: 'GREETING' });
    expect(engine.meta.latencyMs).toBeGreaterThanOrEqual(0);
    expect(engine.level).toBeUndefined();
    expect(engine.output).toBe('Hello, am I speaking with Meera?');

    await vi.waitFor(() => expect(named('agent_turn')).toHaveLength(1));
    const g = named('agent_turn')[0];
    expect(g).toMatchObject({ type: 'generation', parent: engine.id, trace: traceIdFor('call_llm_ok_0001') });
    expect(g.raw.attributes['langfuse.observation.model.name']).toBe('gemini-test-flash');
    expect(json(g.raw.attributes['langfuse.observation.usage_details'] as string)).toEqual({ input: 55, output: 20 });

    const turn = named('turn 1')[0];
    expect(turn.meta.engine).toBe('gemini');
    expect(turn.level).toBeUndefined();
    expect(childrenOf(turn)).toEqual(['engine · gemini', 'guard']);
    expect(spans().every((s) => s.trace === traceIdFor('call_llm_ok_0001'))).toBe(true);
  });

  it('a draft the guard lets through is shown as it was written, with no warning', async () => {
    on();
    geminiSays({ reply_text: 'Thank you, let us find a plan that suits you.', next_state: 'NEGOTIATE' });
    await runTurn(A, sofar, negotiating, 'let me think', 'llm', { call: callRef('call_llm_ok_0002', 'live', A, 'llm'), turn: 3 });
    const g = named('guard')[0];
    expect(g.meta).toMatchObject({ flags: [], rewritten: false });
    expect(g.level).toBeUndefined();
    expect(g.input).toBe(g.output);
  });

  it('shows what the guard changed: the draft in, the reply that was spoken out, the rule, and "rewritten"', async () => {
    on();
    geminiSays({ reply_text: 'Pay today or we will call the police.', next_state: 'NEGOTIATE' });
    const r = await runTurn(A, sofar, negotiating, 'let me think', 'llm', { call: callRef('call_llm_thr_0001', 'live', A, 'llm'), turn: 3 });
    expect(r.guard.flags).toContain('no_threats');
    expect(r.turn.reply_text).not.toMatch(/police/);

    const g = named('guard')[0];
    expect(g).toMatchObject({ type: 'guardrail', level: 'WARNING', input: 'Pay today or we will call the police.', output: r.turn.reply_text });
    expect(g.message).toMatch(/stepped in: no_threats/);
    expect(g.meta).toMatchObject({ flags: ['no_threats'], rewritten: true, blocked: 1 });
    // the engine span keeps what the model wrote; the turn shows what was said
    expect(named('engine · gemini')[0].output).toBe('Pay today or we will call the police.');
    const turn = named('turn 3')[0];
    expect(turn).toMatchObject({ level: 'WARNING', output: r.turn.reply_text });
    expect(turn.message).toMatch(/guard stepped in: no_threats/);
    expect(turn.meta.guardFlags).toEqual(['no_threats']);
  });

  it('records an offer outside policy as a failed offer check, and the counter-offer the guard put in its place', async () => {
    on();
    geminiSays({ reply_text: 'We can settle for much less.', next_state: 'OFFER', has_offer: true, offer_first_payment: 1000, offer_installments: 24, offer_discount_pct: 60 });
    const r = await runTurn(A, sofar, { ...negotiating, state: 'OFFER' }, 'can you reduce it?', 'llm', { call: callRef('call_llm_off_0001', 'live', A, 'llm'), turn: 4 });
    expect(r.guard.offersCorrected).toBe(1);

    const check = named('check_offer')[0];
    expect(check).toMatchObject({ type: 'tool', level: 'WARNING' });
    expect(json(check.input)).toEqual({ first_payment: 1000, installments: 24, discount_pct: 60 });
    expect(json(check.output).allowed).toBe(false);
    expect(json(check.output).reasons.length).toBeGreaterThan(0);
    expect(spans().find((s) => s.id === check.parent)!.name).toBe('guard');

    const g = named('guard')[0];
    expect(g.meta).toMatchObject({ flags: ['offer_in_policy'], rewritten: true, offersCorrected: 1 });
    expect(g.level).toBe('WARNING');
    expect(named('turn 4')[0].level).toBe('WARNING');
  });

  it('the model cannot claim the borrower is verified: the identity check is the server’s, and the trace shows its answer', async () => {
    on();
    geminiSays({ reply_text: 'Thanks, you are verified. You owe 84000.', next_state: 'OFFER' });
    const asking: ClientCallState = { ...INITIAL_STATE, state: 'IDENTITY_CHECK', nameConfirmed: true };
    const r = await runTurn(A, [{ role: 'agent', text: 'Could you confirm your year of birth?', state: 'IDENTITY_CHECK' }], asking, 'um, 1975', 'llm', { call: callRef('call_llm_idn_0001', 'live', A, 'llm'), turn: 2 });
    expect(r.turn.identity_verified).toBe(false);
    expect(json(named('verify_identity')[0].output)).toEqual({ verified: false });
    expect(named('guard')[0].meta.rewritten).toBe(true);
    expect(named('guard')[0].level).toBe('WARNING');
    expect(r.turn.reply_text).not.toMatch(/84000/);
    expect(everything()).not.toMatch(/1975|1986/);
  });
});

describe('B6: when Gemini cannot answer', () => {
  it('shows the scripted engine that stepped in, and why, as a warning on the engine and on the turn', async () => {
    on();
    vi.mocked(generateJSON).mockRejectedValue(new Error('429 RESOURCE_EXHAUSTED: quota'));
    const r = await runTurn(A, [], INITIAL_STATE, '', 'llm', { call: callRef('call_llm_429_0001', 'live', A, 'llm'), turn: 1 });
    expect(r.engine).toBe('scripted-fallback');
    expect(r.turn.reply_text.length).toBeGreaterThan(0);

    const e = named('engine · gemini')[0]; // the span was opened for Gemini; its data says who answered
    expect(e.meta.engine).toBe('scripted-fallback');
    expect(e).toMatchObject({ level: 'WARNING', message: expect.stringMatching(/Gemini unavailable \(429 RESOURCE_EXHAUSTED: quota\)/) });
    expect(named('turn 1')[0]).toMatchObject({ level: 'WARNING', message: expect.stringMatching(/Gemini unavailable/) });
    expect(named('agent_turn')).toHaveLength(0);
  });

  it('treats the saved answer served over the daily AI budget as "Gemini unavailable", and says so', async () => {
    on();
    geminiSays({}, { mode: 'mock', model: 'fixture', latencyMs: 1, note: 'Daily AI budget reached – showing a saved answer.' });
    const r = await runTurn(A, [], INITIAL_STATE, '', 'llm', { call: callRef('call_llm_bud_0001', 'live', A, 'llm'), turn: 1 });
    expect(r.engine).toBe('scripted-fallback');
    expect(named('engine · gemini')[0].message).toMatch(/daily AI budget reached/);
  });

  it('a turn without a trace argument is the same turn, and traces nothing', async () => {
    on();
    geminiSays({});
    const r = await runTurn(A, [], INITIAL_STATE, '', 'llm');
    expect(r.engine).toBe('gemini');
    expect(named('turn 1')).toHaveLength(0);
    expect(named('engine · gemini')).toHaveLength(0);
  });
});

describe('B6: the prompt Langfuse shows', () => {
  const asking: ClientCallState = { ...INITIAL_STATE, state: 'IDENTITY_CHECK', nameConfirmed: true, verifyAttempts: 1 };
  const earlier: Turn[] = [
    { role: 'agent', text: 'Hello, is that Meera?', state: 'GREETING' },
    { role: 'borrower', text: 'yes it is, born in 1986' },
    { role: 'agent', text: 'Could you confirm your year of birth?', state: 'IDENTITY_CHECK' },
    { role: 'borrower', text: '1975' },
    { role: 'agent', text: 'Sorry, that does not match. Could you try again?', state: 'IDENTITY_CHECK' },
  ];

  it('masks every year the borrower said before they were verified, in the history and in what they just said; the model still gets the real prompt', async () => {
    on();
    geminiSays({});
    await runTurn(A, earlier, asking, 'sorry, I meant 1986', 'llm', { call: callRef('call_llm_prm_0001', 'live', A, 'llm'), turn: 4 });
    const [prompt, , opts] = lastCall();
    // the model is not blinded: the prompt is untouched
    expect(prompt).toContain('BORROWER: sorry, I meant 1986');
    expect(prompt).toContain('BORROWER: yes it is, born in 1986');
    // the trace copy has the same conversation without the years
    expect(opts.traceInput).toContain('BORROWER: sorry, I meant [year]');
    expect(opts.traceInput).toContain('BORROWER: yes it is, born in [year]');
    expect(opts.traceInput).toContain('BORROWER: [year]');
    expect(opts.traceInput).not.toMatch(/1986|1975/);
    expect(opts.traceInput).toContain('AGENT: Could you confirm your year of birth?');
    await vi.waitFor(() => expect(named('agent_turn')).toHaveLength(1));
    expect(named('agent_turn')[0].input).toBe(opts.traceInput);
    expect(everything()).not.toMatch(/1986|1975/);
  });

  it('once the borrower is verified the words that follow are shown as spoken: amounts are the point of a negotiation', async () => {
    on();
    geminiSays({ next_state: 'NEGOTIATE' });
    const history: Turn[] = [
      { role: 'agent', text: 'Hello, is that Meera?', state: 'GREETING' },
      { role: 'borrower', text: 'yes, I was born in 1986' },
      { role: 'agent', text: 'Thank you. You are two months behind.', state: 'LISTEN' },
      { role: 'borrower', text: 'I can pay 2000 now' },
      { role: 'agent', text: 'That is below the minimum. How about 21000?', state: 'NEGOTIATE' },
    ];
    await runTurn(A, history, negotiating, 'maybe 2010 would work', 'llm', { call: callRef('call_llm_prm_0002', 'live', A, 'llm'), turn: 4 });
    const { traceInput } = lastCall()[2];
    expect(traceInput).toContain('BORROWER: yes, I was born in [year]');
    expect(traceInput).toContain('BORROWER: I can pay 2000 now');
    expect(traceInput).toContain('BORROWER: maybe 2010 would work');
    expect(traceInput).not.toContain('1986');
  });

  it('also masks a year written in Hindi or Arabic-Indic digits', async () => {
    on();
    geminiSays({});
    await runTurn(A, [{ role: 'agent', text: 'Could you confirm your year of birth?', state: 'IDENTITY_CHECK' }], { ...asking, verifyAttempts: 0 }, 'मेरा जन्म १९८६ में हुआ', 'llm', { call: callRef('call_llm_prm_0003', 'live', A, 'llm'), turn: 2 });
    expect(lastCall()[2].traceInput).toContain('BORROWER: मेरा जन्म [year] में हुआ');
    expect(everything()).not.toMatch(/१९८६|1986/);
  });

  it('builds no second prompt, and sends nothing, when tracing is off', async () => {
    geminiSays({});
    await runTurn(A, earlier, asking, 'sorry, I meant 1986', 'llm', { call: callRef('call_llm_prm_0004', 'live', A, 'llm'), turn: 4 });
    expect(lastCall()[2].traceInput).toBeUndefined();
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });
});
