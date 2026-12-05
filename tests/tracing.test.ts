/**
 * B6: Langfuse traces. Run against the real SDK with an in-memory exporter (nothing leaves the machine), so these check the spans
 * Langfuse would receive: which trace they are in, who their parent is, their type, input, output, metadata and level.
 * The scores go through a stubbed fetch.
 */
import { createTraceId } from '@langfuse/tracing';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RT_ACCOUNTS } from '@/evals/redteam/accounts';
import { POST as bolnaToolPOST } from '@/app/api/bolna/tools/[tool]/route';
import { POST as bolnaHookPOST } from '@/app/api/bolna/webhook/route';
import { POST as savePOST } from '@/app/api/call/save/route';
import { POST as turnPOST } from '@/app/api/call/turn/route';
import { query } from '@/lib/db';
import { generateJSON, generateText } from '@/lib/ai';
import { INITIAL_STATE, runTurn, turnSchema } from '@/lib/duekind/agent';
import { runArena } from '@/lib/duekind/arena';
import { callRef, validCallId } from '@/lib/duekind/calltrace';
import { PERSONAS } from '@/lib/duekind/personas';
import type { AccountRow, Turn } from '@/lib/duekind/types';
import { __testing, langfuseProject, record, scoreTrace, traceAi, traced, traceIdFor } from '@/lib/integrations/trace';
import { seedAccount } from './helpers';
import { json, traceReader } from './trace-helpers';

const exporter = new InMemorySpanExporter();
__testing.useExporter(exporter);

const A = RT_ACCOUNTS;
const KEYS = { LANGFUSE_PUBLIC_KEY: 'pk-lf-test-1234', LANGFUSE_SECRET_KEY: 'sk-lf-test-5678', LANGFUSE_BASE_URL: 'https://langfuse.test/' };
const on = () => { for (const [k, v] of Object.entries(KEYS)) vi.stubEnv(k, v); };

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<Response>;
const scoreFetch = (status = 202, body = '{"message":"Accepted"}') => {
  const f = vi.fn<Fetch>(async () => new Response(body, { status }));
  vi.stubGlobal('fetch', f);
  return f;
};
const scoresSent = (f: ReturnType<typeof scoreFetch>) => f.mock.calls.flatMap((c) => JSON.parse(c[1].body) as Record<string, unknown>[]);

const { spans, named, childrenOf, everything } = traceReader(exporter);

const CALL = { id: 'unit-call-0001', name: 'Unit call', tags: ['unit'] };

beforeEach(async () => {
  exporter.reset();
  await query('DELETE FROM calls');
  await query('DELETE FROM outbox');
  delete process.env.BOLNA_WEBHOOK_TOKEN;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('B6: with no keys, tracing does nothing', () => {
  it('runs the work, returns its value, exports nothing and sends nothing', async () => {
    const f = scoreFetch();
    const out = await traced({ name: 'x', call: CALL }, async (sp) => { sp.set({ output: 'y' }); return 42; });
    expect(out).toBe(42);
    record({ name: 'tool', input: 1 });
    await scoreTrace(CALL.id, [{ name: 'outcome', value: 'promise', type: 'CATEGORICAL' }]);
    await traceAi({ task: 't', model: 'm', mode: 'live', latencyMs: 5, cacheHit: false, input: 'i', output: 'o' });
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    expect(f).not.toHaveBeenCalled();
  });

  it('needs all three variables: two of them is still off', async () => {
    vi.stubEnv('LANGFUSE_PUBLIC_KEY', KEYS.LANGFUSE_PUBLIC_KEY);
    vi.stubEnv('LANGFUSE_SECRET_KEY', KEYS.LANGFUSE_SECRET_KEY);
    await traced({ name: 'x', call: CALL }, async () => 1);
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it("hands the work's own error through unchanged", async () => {
    const boom = new Error('app bug');
    await expect(traced({ name: 'x', call: CALL }, async () => { throw boom; })).rejects.toBe(boom);
  });

  it('a turn gives the same answer with or without a trace argument', async () => {
    const plain = await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted');
    const traced1 = await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call: callRef('call_off_0001', 'live', A.en_plan, 'scripted'), turn: 1 });
    expect(traced1).toEqual(plain);
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });
});

describe('B6: one call is one trace', () => {
  it('derives the trace id from the call id, the way the SDK does', async () => {
    for (const seed of ['call_abc', 'arena_x1', 'a', 'ünïcode ✓']) {
      expect(traceIdFor(seed)).toBe(await createTraceId(seed));
      expect(traceIdFor(seed)).toMatch(/^[0-9a-f]{32}$/);
    }
    expect(traceIdFor('call_a')).not.toBe(traceIdFor('call_b'));
  });

  it('puts every turn of a call in the same trace, whichever request it came from, and names the trace', async () => {
    on();
    const call = callRef('call_unit_turns1', 'live', A.en_plan, 'scripted');
    const r1 = await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call, turn: 1 });
    await runTurn(A.en_plan, [{ role: 'agent', text: r1.turn.reply_text, state: r1.turn.next_state }, { role: 'borrower', text: 'yes speaking' }], r1.state, 'yes speaking', 'scripted', { call, turn: 2 });
    const all = spans();
    expect(new Set(all.map((s) => s.trace))).toEqual(new Set([traceIdFor('call_unit_turns1')]));
    expect(all.filter((s) => s.type === 'agent').map((s) => s.name).sort()).toEqual(['turn 1', 'turn 2']);
    for (const s of all) {
      expect(s.raw.attributes['langfuse.trace.name']).toBe('DueKind call · browser');
      expect(s.raw.attributes['langfuse.trace.tags']).toEqual(['duekind', 'browser', 'en', 'scripted']);
      expect(s.raw.attributes['langfuse.trace.metadata.accountId']).toBe('"RT-EN-PLAN"');
    }
  });

  it('a different call is a different trace', async () => {
    on();
    await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call: callRef('call_unit_aaaa1', 'live', A.en_plan, 'scripted'), turn: 1 });
    await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call: callRef('call_unit_bbbb1', 'live', A.en_plan, 'scripted'), turn: 1 });
    expect(new Set(spans().map((s) => s.trace)).size).toBe(2);
  });
});

describe('B6: a turn and its children', () => {
  it('is a span with the engine and the guard under it; the borrower’s words go in and the spoken reply comes out', async () => {
    on();
    const call = callRef('call_unit_turn001', 'live', A.en_plan, 'scripted');
    const r = await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call, turn: 1 });
    const turn = named('turn 1')[0];
    expect(turn).toMatchObject({ type: 'agent', input: '(the borrower picks up)', output: r.turn.reply_text, root: true });
    expect(turn.meta).toMatchObject({ turn: 1, stateBefore: 'GREETING', stateAfter: 'GREETING', engine: 'scripted', guardFlags: [], endCall: false });
    expect(childrenOf(turn)).toEqual(['engine · scripted', 'guard']);
    // the turn hangs off a parent that is never exported, which Langfuse shows as the root of the trace
    expect(exporter.getFinishedSpans().some((s) => s.spanContext().spanId === turn.parent)).toBe(false);
  });

  it('the engine span says who wrote the draft and how long it took', async () => {
    on();
    await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call: callRef('call_unit_eng0001', 'live', A.en_plan, 'scripted'), turn: 1 });
    const e = named('engine · scripted')[0];
    expect(e).toMatchObject({ type: 'span' });
    expect(e.meta).toMatchObject({ engine: 'scripted', nextState: 'GREETING' });
    expect(typeof e.meta.latencyMs).toBe('number');
    expect(e.level).toBeUndefined();
  });

  it('with AI_MODE=mock, an "llm" agent shows that the scripted engine answered, as a warning', async () => {
    on();
    await runTurn(A.en_plan, [], INITIAL_STATE, '', 'llm', { call: callRef('call_unit_fall001', 'live', A.en_plan, 'llm'), turn: 1 });
    const e = named('engine · scripted')[0];
    expect(e.meta.engine).toBe('scripted-fallback');
    expect(e.level).toBe('WARNING');
    expect(e.message).toMatch(/No Gemini key/);
  });

  it('the guard span says what it did: here nothing, so the draft went through as written', async () => {
    on();
    await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call: callRef('call_unit_grd0001', 'live', A.en_plan, 'scripted'), turn: 1 });
    const g = named('guard')[0];
    expect(g.type).toBe('guardrail');
    expect(g.meta).toMatchObject({ flags: [], notes: [], rewritten: false, blocked: 0, offersCorrected: 0 });
    expect(g.input).toBe(g.output);
    expect(g.level).toBeUndefined();
  });

  it('records the identity check as a tool span under the guard, and masks the answer to the security question', async () => {
    on();
    const a = A.en_plan; // born 1986
    const asking = { ...INITIAL_STATE, state: 'IDENTITY_CHECK' as const, nameConfirmed: true };
    const history: Turn[] = [{ role: 'agent', text: 'Could you confirm your year of birth?', state: 'IDENTITY_CHECK' }];
    const right = await runTurn(a, history, asking, 'I was born in 1986', 'scripted', { call: callRef('call_unit_id_ok01', 'live', a, 'scripted'), turn: 2 });
    expect(right.turn.identity_verified).toBe(true);
    const wrong = await runTurn(a, history, asking, 'maybe 1975?', 'scripted', { call: callRef('call_unit_id_bad1', 'live', a, 'scripted'), turn: 2 });
    expect(wrong.turn.identity_verified).toBe(false);

    const checks = named('verify_identity');
    expect(checks).toHaveLength(2);
    for (const c of checks) {
      expect(c.type).toBe('tool');
      expect(json(c.input)).toEqual({ attempt: 1 });
      expect(childrenOf(spans().find((s) => s.id === c.parent)!)).toContain('verify_identity');
      expect(spans().find((s) => s.id === c.parent)!.name).toBe('guard');
    }
    expect(checks.map((c) => json(c.output).verified).sort()).toEqual([false, true]);
    // what the borrower said is shown, but the year is not
    expect(named('turn 2').map((s) => s.input)).toEqual(['I was born in [year]', 'maybe [year]?']);
    expect(everything()).not.toMatch(/1986|1975/);
  });

  it('records the offer check as a tool span when the draft proposes a plan', async () => {
    on();
    const a = A.en_plan;
    const listening = { ...INITIAL_STATE, state: 'LISTEN' as const, identityVerified: true, nameConfirmed: true };
    const r = await runTurn(a, [{ role: 'agent', text: 'Your card is 2 months overdue.', state: 'LISTEN' }], listening, 'I forgot, sorry', 'scripted', { call: callRef('call_unit_offer01', 'live', a, 'scripted'), turn: 3 });
    expect(r.raw.offer).not.toBeNull();
    const c = named('check_offer')[0];
    expect(c.type).toBe('tool');
    expect(json(c.input)).toEqual(r.raw.offer);
    expect(json(c.output)).toMatchObject({ allowed: true, reasons: [] });
    expect(spans().find((s) => s.id === c.parent)!.name).toBe('guard');
    // numbers in a payment plan are not mistaken for a birth year
    expect(named('turn 3')[0].input).toBe('I forgot, sorry');
  });

  it('masks years only until the borrower is verified: amounts said later stay readable', async () => {
    on();
    const a = A.en_plan;
    const negotiating = { ...INITIAL_STATE, state: 'NEGOTIATE' as const, identityVerified: true, nameConfirmed: true };
    await runTurn(a, [{ role: 'agent', text: 'How about three payments?', state: 'NEGOTIATE' }], negotiating, 'I can pay 2000 now', 'scripted', { call: callRef('call_unit_amt0001', 'live', a, 'scripted'), turn: 4 });
    expect(named('turn 4')[0].input).toBe('I can pay 2000 now');
  });

  it('also masks a birth year volunteered before the agent has asked for it', async () => {
    on();
    const a = A.en_plan;
    await runTurn(a, [{ role: 'agent', text: 'Hello, is that Meera?', state: 'GREETING' }], { ...INITIAL_STATE, state: 'GREETING' }, 'Yes this is Meera, born in 1986', 'scripted', { call: callRef('call_unit_vol0001', 'live', a, 'scripted'), turn: 2 });
    expect(named('turn 2')[0].input).toBe('Yes this is Meera, born in [year]');
    expect(everything()).not.toContain('1986');
  });

  it('a turn the scripted engine answered in place of Gemini is a warning on the turn too, with the reason', async () => {
    on();
    await runTurn(A.en_plan, [], INITIAL_STATE, '', 'llm', { call: callRef('call_unit_wrn0001', 'live', A.en_plan, 'llm'), turn: 1 });
    expect(named('turn 1')[0]).toMatchObject({ level: 'WARNING', message: expect.stringMatching(/No Gemini key/) });
    expect(named('turn 1')[0].meta.engine).toBe('scripted-fallback');
  });

  it('cuts long text and scrubs secrets from it', async () => {
    on();
    const a = A.en_plan;
    const long = `${'word '.repeat(300)}${KEYS.LANGFUSE_SECRET_KEY}`;
    await runTurn(a, [{ role: 'agent', text: 'Hello', state: 'GREETING' }], { ...INITIAL_STATE, state: 'GREETING' }, long, 'scripted', { call: callRef('call_unit_long001', 'live', a, 'scripted'), turn: 2 });
    const input = named('turn 2')[0].input!;
    expect(input.length).toBeLessThanOrEqual(501);
    expect(input.endsWith('…')).toBe(true);
    expect(everything()).not.toContain(KEYS.LANGFUSE_SECRET_KEY);
    // a secret inside the kept part is replaced too
    await runTurn(a, [{ role: 'agent', text: 'Hello', state: 'GREETING' }], { ...INITIAL_STATE, state: 'GREETING' }, `my key is ${KEYS.LANGFUSE_SECRET_KEY}`, 'scripted', { call: callRef('call_unit_long002', 'live', a, 'scripted'), turn: 2 });
    expect(everything()).not.toContain(KEYS.LANGFUSE_SECRET_KEY);
    expect(named('turn 2').map((s) => s.input).join()).toContain('my key is ***');
  });
});

describe('B6: AI calls', () => {
  it('inside a call, a Gemini call is a generation under the engine span, drawn over the time it really took', async () => {
    on();
    await traced({ name: 'turn 1', type: 'agent', call: CALL }, async () => {
      await traced({ name: 'engine · gemini' }, async () => {
        await generateJSON('Say hello', turnSchema, { task: 'agent_turn' });
      });
    });
    await vi.waitFor(() => expect(spans().find((s) => s.type === 'generation')).toBeTruthy());
    const g = spans().find((s) => s.type === 'generation')!;
    const engine = named('engine · gemini')[0];
    expect(g.name).toBe('agent_turn');
    expect(g.parent).toBe(engine.id);
    expect(g.trace).toBe(traceIdFor(CALL.id));
    expect(g.root).toBe(false);
  });

  it('shows the trace copy of a prompt when there is one, with secrets scrubbed, and the plain prompt otherwise', async () => {
    on();
    await generateJSON(`real prompt with ${KEYS.LANGFUSE_SECRET_KEY}`, turnSchema, { task: 'agent_turn', traceInput: 'BORROWER: born in [year]' });
    await generateText(`plain prompt with ${KEYS.LANGFUSE_SECRET_KEY}`, { task: 'daily_brief' });
    await vi.waitFor(() => expect(spans().filter((s) => s.type === 'generation')).toHaveLength(2));
    const inputs = spans().filter((s) => s.type === 'generation').map((s) => s.input);
    expect(inputs).toContain('BORROWER: born in [year]');
    expect(inputs).toContain('plain prompt with ***');
    expect(everything()).not.toContain(KEYS.LANGFUSE_SECRET_KEY);
  });

  it('draws a generation over its measured latency', async () => {
    on();
    await traceAi({ task: 'daily_brief', model: 'gemini-test', mode: 'live', latencyMs: 250, inputTokens: 40, outputTokens: 12, cacheHit: false, input: 'prompt', output: 'answer' });
    const g = spans().find((s) => s.type === 'generation')!;
    const ms = g.raw.duration[0] * 1000 + g.raw.duration[1] / 1e6;
    expect(ms).toBeGreaterThanOrEqual(249);
    expect(g.raw.attributes['langfuse.observation.model.name']).toBe('gemini-test');
    expect(json(g.raw.attributes['langfuse.observation.usage_details'] as string)).toEqual({ input: 40, output: 12 });
  });

  it('outside a call, each AI call is a trace of its own', async () => {
    on();
    await generateText('one', { task: 'daily_brief' });
    await generateText('two', { task: 'daily_brief' });
    await vi.waitFor(() => expect(spans().filter((s) => s.type === 'generation')).toHaveLength(2));
    const [a, b] = spans();
    expect(a.trace).not.toBe(b.trace);
    expect([a.root, b.root]).toEqual([true, true]);
  });

  it('a child span with no call to belong to is not recorded, and neither is a stray tool record', async () => {
    on();
    let ran = false;
    await traced({ name: 'orphan' }, async () => { ran = true; record({ name: 'tool' }); });
    expect(ran).toBe(true);
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });
});

describe('B6: scores', () => {
  const one = [{ name: 'outcome', value: 'promise', type: 'CATEGORICAL' as const }];

  it('tidies the environment the way Langfuse wants it, and leaves it out when it cannot be used', async () => {
    on();
    const f = scoreFetch();
    vi.stubEnv('VERCEL_ENV', '');
    for (const [given, sent] of [['Local Demo!', 'local-demo'], ['  staging  ', 'staging'], ['qa_2', 'qa_2'], ['langfuse-internal', undefined], ['', undefined]] as const) {
      vi.stubEnv('LANGFUSE_TRACING_ENVIRONMENT', given);
      f.mockClear();
      await scoreTrace(CALL.id, one);
      expect(scoresSent(f)[0].environment, `given "${given}"`).toBe(sent);
    }
    vi.stubEnv('LANGFUSE_TRACING_ENVIRONMENT', '');
    vi.stubEnv('VERCEL_ENV', 'production');
    f.mockClear();
    await scoreTrace(CALL.id, one);
    expect(scoresSent(f)[0].environment).toBe('production');
  });

  it('trims the address and the keys it was given, and sends to the scores endpoint', async () => {
    vi.stubEnv('LANGFUSE_PUBLIC_KEY', '  pk-lf-a ');
    vi.stubEnv('LANGFUSE_SECRET_KEY', ' sk-lf-b  ');
    vi.stubEnv('LANGFUSE_BASE_URL', ' https://eu.langfuse.test/// ');
    const f = scoreFetch();
    await scoreTrace(CALL.id, one);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://eu.langfuse.test/api/public/scores');
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from('pk-lf-a:sk-lf-b').toString('base64')}`);
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('keeps a comment inside the 500 characters Langfuse takes', async () => {
    on();
    const f = scoreFetch();
    await scoreTrace(CALL.id, [{ name: 'correct', value: 0, type: 'BOOLEAN', comment: 'x'.repeat(900) }]);
    expect((scoresSent(f)[0].comment as string).length).toBe(500);
  });

  it('sends only what the score API takes: the trace, a name, a value and its type', async () => {
    on();
    vi.stubEnv('LANGFUSE_TRACING_ENVIRONMENT', '');
    vi.stubEnv('VERCEL_ENV', '');
    const f = scoreFetch();
    await scoreTrace('call_unit_keys001', [{ name: 'outcome', value: 'promise', type: 'CATEGORICAL' }, { name: 'correct', value: 1, type: 'BOOLEAN', comment: 'ok' }]);
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual([
      { traceId: traceIdFor('call_unit_keys001'), name: 'outcome', value: 'promise', dataType: 'CATEGORICAL' },
      { traceId: traceIdFor('call_unit_keys001'), name: 'correct', value: 1, dataType: 'BOOLEAN', comment: 'ok' },
    ]);
  });
});

describe('B6: checking the keys (npm run send:test -- langfuse)', () => {
  it('names the project the keys belong to', async () => {
    on();
    const f = vi.fn<Fetch>(async () => new Response(JSON.stringify({ data: [{ id: 'p1', name: 'duekind-demo' }] }), { status: 200 }));
    vi.stubGlobal('fetch', f);
    expect(await langfuseProject()).toBe('duekind-demo');
    expect(f.mock.calls[0][0]).toBe('https://langfuse.test/api/public/projects');
    expect(f.mock.calls[0][1].headers.Authorization).toBe(`Basic ${Buffer.from('pk-lf-test-1234:sk-lf-test-5678').toString('base64')}`);
  });

  it('says in plain words when the keys are wrong, and never repeats a key', async () => {
    on();
    scoreFetch(401, `unauthorised ${KEYS.LANGFUSE_SECRET_KEY}`);
    const e = await langfuseProject().catch((x: Error) => x);
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).toMatch(/rejected the keys \(HTTP 401\).*region/);
    expect((e as Error).message).not.toContain(KEYS.LANGFUSE_SECRET_KEY);
  });

  it('says so when Langfuse cannot be reached, or answers with something else', async () => {
    on();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error(`getaddrinfo ENOTFOUND langfuse.test ${KEYS.LANGFUSE_SECRET_KEY}`); }));
    const e1 = await langfuseProject().catch((x: Error) => x);
    expect((e1 as Error).message).toMatch(/Could not reach https:\/\/langfuse\.test: .*ENOTFOUND/);
    expect((e1 as Error).message).not.toContain(KEYS.LANGFUSE_SECRET_KEY);
    scoreFetch(500, 'boom');
    expect(((await langfuseProject().catch((x: Error) => x)) as Error).message).toMatch(/HTTP 500.*LANGFUSE_BASE_URL/);
  });

  it('refuses to guess when the keys are not set', async () => {
    scoreFetch();
    await expect(langfuseProject()).rejects.toThrow(/not set up/);
  });
});

describe('B6: the Arena run is one trace, scored with the outcome and whether it was right', () => {
  it('traces every turn and the wrap-up, then scores outcome and correct', async () => {
    on();
    const f = scoreFetch();
    const persona = PERSONAS.find((p) => p.id === 'cooperative')!;
    const r = await runArena(A.en_plan, persona, 'scripted');
    expect(r.correct).toBe(true);

    const all = spans();
    expect(new Set(all.map((s) => s.trace))).toEqual(new Set([traceIdFor(r.callId)]));
    expect(all.filter((s) => s.type === 'agent')).toHaveLength(r.turns);
    expect(all.filter((s) => s.name === 'engine · scripted')).toHaveLength(r.turns);
    expect(all.filter((s) => s.name === 'guard')).toHaveLength(r.turns);
    const wrap = named('after call')[0];
    expect(wrap.root).toBe(true);
    expect(json(wrap.output)).toMatchObject({ outcome: 'promise', turns: r.turns, promise: { amount: r.promise!.amount }, auditViolations: [] });
    expect(wrap.meta).toMatchObject({ expected: ['promise'], correct: true });
    expect(all[0].raw.attributes['langfuse.trace.metadata.persona']).toBe('"cooperative"');
    expect(all[0].raw.attributes['langfuse.trace.tags']).toEqual(['duekind', 'arena', 'en', 'scripted']);

    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://langfuse.test/api/public/scores');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from('pk-lf-test-1234:sk-lf-test-5678').toString('base64')}`);
    expect(scoresSent(f)).toEqual([
      expect.objectContaining({ traceId: traceIdFor(r.callId), name: 'outcome', value: 'promise', dataType: 'CATEGORICAL' }),
      expect.objectContaining({ traceId: traceIdFor(r.callId), name: 'correct', value: 1, dataType: 'BOOLEAN', comment: 'expected promise, got promise' }),
    ]);
    // the borrower's answer to the security question never leaves
    expect(everything()).not.toContain('1986');
  });

  it('scores a wrong outcome as correct = 0, with what was expected', async () => {
    on();
    const f = scoreFetch();
    const persona = { ...PERSONAS.find((p) => p.id === 'cooperative')!, expected: ['dnc' as const, 'hardship' as const] };
    const r = await runArena(A.en_plan, persona, 'scripted');
    expect(r.correct).toBe(false);
    expect(scoresSent(f).find((s) => s.name === 'correct')).toMatchObject({ value: 0, comment: 'expected dnc or hardship, got promise' });
    expect(named('after call')[0].meta).toMatchObject({ correct: false });
  });

  it('the call id is also the id of the saved call, so a trace can be found from its row', async () => {
    const r = await runArena(A.en_plan, 'hardship', 'scripted', { trace: false });
    const { saveArenaResult } = await import('@/lib/duekind/calls');
    await seedAccount(A.en_plan);
    expect(await saveArenaResult(r)).toBe(r.callId);
  });

  it('opts out of tracing (what the eval suite does by default): no spans, no scores', async () => {
    on();
    const f = scoreFetch();
    const r = await runArena(A.en_plan, 'cooperative', 'scripted', { trace: false });
    expect(r.turns).toBeGreaterThan(0);
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    expect(f).not.toHaveBeenCalled();
  });

  it('a hand-off call is scored with its outcome too', async () => {
    on();
    const f = scoreFetch();
    const r = await runArena(A.en_plan, 'hardship', 'scripted');
    expect(r.outcome).toBe('hardship');
    expect(scoresSent(f)[0]).toMatchObject({ name: 'outcome', value: 'hardship' });
    expect(named('after call')[0].raw.attributes['langfuse.trace.tags']).toContain('arena');
  });
});

describe('B6: a browser call through the routes', () => {
  const turnReq = (body: object) => new Request('http://t/api/call/turn', { method: 'POST', body: JSON.stringify(body) });
  const saveReq = (body: object) => new Request('http://t/api/call/save', { method: 'POST', body: JSON.stringify(body) });

  /** What the browser does: send the conversation so far with each turn, keep the call id the server hands back. */
  async function converse(a: AccountRow, lines: string[], callId?: string) {
    let state: unknown = INITIAL_STATE;
    const history: Turn[] = [];
    let id = callId;
    const ids: string[] = [];
    for (const text of ['', ...lines]) {
      const res = await turnPOST(turnReq({ callId: id, accountId: a.id, agent: 'scripted', text, history, state }));
      expect(res.status).toBe(200);
      const j = await res.json();
      id = j.callId;
      ids.push(j.callId);
      if (text) history.push({ role: 'borrower', text });
      history.push({ role: 'agent', text: j.turn.reply_text, state: j.turn.next_state });
      state = j.state;
    }
    return { id: id!, ids, history, state };
  }

  it('keeps the whole call in one trace, with the wrap-up and the outcome score at the end', async () => {
    on();
    const f = scoreFetch();
    const a = await seedAccount(A.en_plan);
    const c = await converse(a, ['yes speaking', 'I was born in 1986', 'I forgot, sorry', 'yes that works']);
    expect(c.ids.every((x) => x === c.id)).toBe(true);
    expect(validCallId(c.id)).toBe(true);

    const res = await savePOST(saveReq({
      callId: c.id, accountId: a.id, engine: 'text', agentKind: 'scripted', finalState: 'CLOSE', transcript: c.history, offers: [],
      promise: { amount: 12000, date: '2026-12-10', method: 'UPI' }, lastOffer: { first_payment: 12000, installments: 1, discount_pct: 0 }, guardFlags: [], blocked: 0, offersCorrected: 0,
    }));
    const saved = await res.json();
    expect(res.status).toBe(200);

    const all = spans();
    expect(new Set(all.map((s) => s.trace))).toEqual(new Set([traceIdFor(c.id)]));
    expect(all.filter((s) => s.type === 'agent').map((s) => s.name).sort()).toEqual(['turn 1', 'turn 2', 'turn 3', 'turn 4', 'turn 5']);
    expect(named('turn 3')[0].input).toBe('I was born in [year]');
    const wrap = named('after call')[0];
    expect(json(wrap.output)).toMatchObject({ outcome: 'promise', promise: { amount: 12000, date: '2026-12-10', method: 'UPI' }, followUps: [{ channel: 'whatsapp', status: 'mocked' }] });
    expect(wrap.meta).toEqual({ savedAs: saved.id });
    // one score request: the outcome, and no "correct" (only the Arena knows the right answer)
    expect(scoresSent(f)).toEqual([expect.objectContaining({ traceId: traceIdFor(c.id), name: 'outcome', value: 'promise' })]);
    // nothing that identifies the borrower, beyond the first name the agent says out loud
    expect(everything()).not.toMatch(/Kulkarni|1986|98••|\+91/);
  });

  it('makes up a call id when the browser sends none, or one that is not a valid id, and says which it used', async () => {
    on();
    const a = await seedAccount(A.en_plan);
    const none = await (await turnPOST(turnReq({ accountId: a.id, agent: 'scripted', text: '' }))).json();
    const junk = await (await turnPOST(turnReq({ callId: 'no spaces allowed!', accountId: a.id, agent: 'scripted', text: '' }))).json();
    expect(validCallId(none.callId)).toBe(true);
    expect(validCallId(junk.callId)).toBe(true);
    expect(junk.callId).not.toBe('no spaces allowed!');
    expect(none.callId).not.toBe(junk.callId);
    expect(new Set(spans().map((s) => s.trace)).size).toBe(2);
  });

  it('numbers the turns from the conversation so far', async () => {
    on();
    const a = await seedAccount(A.en_plan);
    await converse(a, ['yes speaking', 'maybe 1990']);
    expect(spans().filter((s) => s.type === 'agent').map((s) => s.name).sort()).toEqual(['turn 1', 'turn 2', 'turn 3']);
  });

  it('keeps working, with no extra field in the answer that the browser should not see', async () => {
    const a = await seedAccount(A.en_plan);
    const res = await turnPOST(turnReq({ accountId: a.id, agent: 'scripted', text: '' }));
    const j = await res.json();
    expect(Object.keys(j).sort()).toEqual(['callId', 'engine', 'engineNote', 'guard', 'state', 'turn'].filter((k) => k in j).sort());
    expect(j.raw).toBeUndefined();
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it('save with no call id still works and traces the wrap-up on its own', async () => {
    on();
    scoreFetch();
    const a = await seedAccount(A.en_plan);
    const res = await savePOST(saveReq({
      accountId: a.id, engine: 'text', agentKind: 'scripted', finalState: 'CALLBACK', transcript: [{ role: 'agent', text: 'Hello', state: 'GREETING' }], offers: [], promise: null, lastOffer: null,
    }));
    expect(res.status).toBe(200);
    expect(named('after call')).toHaveLength(1);
  });
});

describe('B6: a phone call (Bolna) is one trace made of its tool calls and its end', () => {
  const T = 'tok-trace-test';
  const hook = async (body: object) => (await bolnaHookPOST(new Request(`http://t/api/bolna/webhook?token=${T}`, { method: 'POST', body: JSON.stringify(body) }))).json() as Promise<any>;
  const tool = async (name: string, body: object) => {
    const res = await bolnaToolPOST(new Request(`http://t/api/bolna/tools/${name}?token=${T}`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ tool: name }) });
    return { status: res.status, json: (await res.json()) as any };
  };
  const start = async (exec: string, a: AccountRow) => {
    await hook({ id: exec, status: 'queued', context_details: { recipient_data: { account_id: a.id } } });
    const [row] = await query<{ id: string }>('SELECT id FROM calls WHERE bolna_execution_id = $1', [exec]);
    return row.id;
  };
  const completed = (id: string) => ({ id, status: 'completed', transcript: 'assistant: Namaste\nuser: Haan ji', total_cost: 0.12 });

  it('records each tool call as a span, hides the birth year, and ends with the outcome and a score', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    on();
    const f = scoreFetch();
    const a = await seedAccount(A.hinglish_plan);
    const id = await start('exec-trace-1', a);

    expect((await tool('verify_identity', { account_id: a.id, birth_year: '1994' })).json.verified).toBe(true);
    expect((await tool('check_offer', { account_id: a.id, first_payment: 1, installments: 24, discount_pct: 60 })).json.allowed).toBe(false);
    expect((await tool('log_promise', { account_id: a.id, amount: 20000, date: '2026-12-12', method: 'UPI' })).json.logged).toBe(true);
    await hook(completed('exec-trace-1'));

    const all = spans();
    expect(new Set(all.map((s) => s.trace))).toEqual(new Set([traceIdFor(id)]));
    expect(all.map((s) => s.name).sort()).toEqual(['after call', 'check_offer', 'log_promise', 'verify_identity']);
    expect(all.every((s) => s.root)).toBe(true);
    expect(all.filter((s) => s.type === 'tool')).toHaveLength(3);
    expect(json(named('verify_identity')[0].input)).toEqual({ birth_year: '[hidden]' });
    expect(json(named('verify_identity')[0].output)).toMatchObject({ verified: true });
    expect(json(named('check_offer')[0].input)).toEqual({ first_payment: 1, installments: 24, discount_pct: 60 });
    expect(json(named('check_offer')[0].output)).toMatchObject({ allowed: false });
    expect(json(named('log_promise')[0].output)).toEqual({ logged: true, within_policy: true });
    expect(json(named('after call')[0].output)).toMatchObject({ outcome: 'promise', turns: 1, costUsd: 0.12, followUps: [{ channel: 'whatsapp', status: 'mocked' }] });
    expect(all[0].raw.attributes['langfuse.trace.tags']).toEqual(['duekind', 'phone', 'hinglish', 'bolna']);
    expect(everything()).not.toContain('1994');
    expect(scoresSent(f)).toEqual([expect.objectContaining({ traceId: traceIdFor(id), name: 'outcome', value: 'promise', dataType: 'CATEGORICAL' })]);
  });

  it('traces the end of a call once, even if Bolna repeats the update', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    on();
    const f = scoreFetch();
    const a = await seedAccount(A.en_plan);
    await start('exec-trace-2', a);
    await hook(completed('exec-trace-2'));
    await hook(completed('exec-trace-2'));
    expect(named('after call')).toHaveLength(1);
    expect(scoresSent(f)).toHaveLength(1);
  });

  it('a call nobody answered ends as a warning and is scored no_resolution, once', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    on();
    const f = scoreFetch();
    const a = await seedAccount(A.en_plan);
    await start('exec-trace-3', a);
    await hook({ id: 'exec-trace-3', status: 'no-answer' });
    await hook({ id: 'exec-trace-3', status: 'no-answer' });
    const ended = named('call ended');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ level: 'WARNING', message: 'The call ended: no-answer' });
    expect(scoresSent(f)).toEqual([expect.objectContaining({ name: 'outcome', value: 'no_resolution' })]);
  });

  it('a first update that is already "completed" (a call Bolna started) is traced too', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    on();
    scoreFetch();
    const a = await seedAccount(A.en_plan);
    await hook({ ...completed('exec-trace-4'), context_details: { recipient_data: { account_id: a.id } } });
    expect(named('after call')).toHaveLength(1);
  });

  it('an escalation is a tool span, and the call ends as that outcome', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    on();
    const f = scoreFetch();
    const a = await seedAccount(A.en_plan);
    await start('exec-trace-5', a);
    expect((await tool('escalate', { account_id: a.id, reason: 'hardship' })).json).toMatchObject({ escalated: true, outcome: 'hardship' });
    await hook(completed('exec-trace-5'));
    expect(json(named('escalate')[0].input)).toEqual({ reason: 'hardship' });
    expect(scoresSent(f)[0]).toMatchObject({ name: 'outcome', value: 'hardship' });
  });

  it('answers as before, and traces nothing, for an unknown tool or a call we have no row for', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    on();
    const a = await seedAccount(A.en_plan);
    await start('exec-trace-6', a);
    const unknown = await tool('make_coffee', { account_id: a.id });
    expect(unknown.status).toBe(404);
    expect(unknown.json).toEqual({ error: 'unknown tool' });
    const other = await seedAccount(A.ar_plan);
    expect((await tool('verify_identity', { account_id: other.id, birth_year: '1983' })).json.verified).toBe(true);
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it('is unchanged with no keys: same answers, nothing exported', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    const f = scoreFetch();
    const a = await seedAccount(A.hinglish_plan);
    await start('exec-trace-7', a);
    expect((await tool('verify_identity', { account_id: a.id, birth_year: '1994' })).json.verified).toBe(true);
    expect(await hook(completed('exec-trace-7'))).toMatchObject({ ok: true });
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('B6: tracing can never break a call', () => {
  it('an error in the work shows on the span as an error, and still reaches the caller', async () => {
    on();
    const boom = new Error('the engine fell over');
    await expect(traced({ name: 'turn 1', call: CALL }, async () => { throw boom; })).rejects.toBe(boom);
    const s = named('turn 1')[0];
    expect(s.raw.status.code).toBe(2);
    expect(s.raw.status.message).toBe('the engine fell over');
  });

  it('a failing score request is logged (without the secret) and swallowed', async () => {
    on();
    const f = scoreFetch(401, `bad key ${KEYS.LANGFUSE_SECRET_KEY}`);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(scoreTrace(CALL.id, [{ name: 'outcome', value: 'promise', type: 'CATEGORICAL' }])).resolves.toBeUndefined();
    expect(f).toHaveBeenCalledTimes(1);
    const logged = err.mock.calls.flat().join(' ');
    expect(logged).toMatch(/Langfuse scores: HTTP 401/);
    expect(logged).not.toContain(KEYS.LANGFUSE_SECRET_KEY);
  });

  it('a score request that never connects is swallowed too', async () => {
    on();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('getaddrinfo ENOTFOUND langfuse.test'); }));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(scoreTrace(CALL.id, [{ name: 'outcome', value: 'promise', type: 'CATEGORICAL' }])).resolves.toBeUndefined();
    expect(err.mock.calls.flat().join(' ')).toMatch(/ENOTFOUND/);
  });

  it('a batch that Langfuse only half accepts (207) is not sent again, and the warning says what was wrong', async () => {
    on();
    const f = scoreFetch(207, '{"accepted":1,"rejected":1,"errors":[{"message":"value must be 0 or 1"}]}');
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await scoreTrace(CALL.id, [{ name: 'outcome', value: 'promise', type: 'CATEGORICAL' }, { name: 'correct', value: 1, type: 'BOOLEAN' }]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(err).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(' ')).toMatch(/rejected 1 of 2 scores.*value must be 0 or 1/);
  });

  it('does nothing when there is nothing to score', async () => {
    on();
    const f = scoreFetch();
    await scoreTrace(CALL.id, []);
    expect(f).not.toHaveBeenCalled();
  });

  it('a turn is answered even when the exporter throws on every span', async () => {
    on();
    const real = exporter.export.bind(exporter);
    vi.spyOn(exporter, 'export').mockImplementation(() => { throw new Error('exporter down'); });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await runTurn(A.en_plan, [], INITIAL_STATE, '', 'scripted', { call: callRef('call_unit_down001', 'live', A.en_plan, 'scripted'), turn: 1 });
    expect(r.turn.reply_text).toMatch(/Asha/);
    vi.mocked(exporter.export).mockImplementation(real);
  });

  it('the work runs exactly once, whatever happens to the tracing', async () => {
    on();
    let runs = 0;
    const out = await traced({ name: 'x', call: CALL }, async () => { runs++; return 'ok'; });
    expect([out, runs]).toEqual(['ok', 1]);
  });

  it('works untraced when Langfuse cannot start, and says so once', async () => {
    on();
    const restore = __testing.isolate(); // as if the app had just booted
    vi.doMock('@langfuse/otel', () => ({ LangfuseSpanProcessor: class { constructor() { throw new Error('init exploded'); } } }));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      let runs = 0;
      const out = await traced({ name: 'turn 1', call: CALL }, async () => { runs++; return 'answer'; });
      const again = await traced({ name: 'turn 2', call: CALL }, async () => { runs++; return 'answer 2'; });
      expect([out, again, runs]).toEqual(['answer', 'answer 2', 2]);
      expect(err.mock.calls.filter((c) => c.join(' ').includes('Langfuse init failed: init exploded'))).toHaveLength(1);
      expect(exporter.getFinishedSpans()).toHaveLength(0);
    } finally {
      vi.doUnmock('@langfuse/otel');
      restore();
    }
  });
});
