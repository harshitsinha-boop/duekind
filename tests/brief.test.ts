import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { RT_ACCOUNTS } from '@/evals/redteam/accounts';
import { insertCall } from '@/lib/duekind/calls';
import {
  ADVICE_KEYS, adviceKey, advicePrompt, briefWindow, cleanAdvice, collectBrief, objectionsIn, summarise, writeAdvice,
  type BriefData, type CallFact,
} from '@/lib/duekind/brief';
import { BRIEF_JOB, briefHtml, briefText, emailMessage, latestBrief, runDailyBrief, slackMessage } from '@/lib/duekind/brief-job';
import { callsLine, dayLabel, escalationsLine, guardLine, headline, objectionsLine, promisedText, promisesLine } from '@/lib/duekind/brief-format';
import { bannedHits } from '@/lib/duekind/compliance';
import type { Outcome, State, Turn } from '@/lib/duekind/types';
import { BUDGET_NOTE } from '@/lib/ai';
import { JOBS, runJob } from '@/lib/jobs';
import { GET as cronGET } from '@/app/api/cron/[job]/route';
import AutomationsPage from '@/app/automations/page';
import { BriefCard } from '@/components/duekind/BriefCard';
import { seedAccount } from './helpers';

/** B4: the daily collections brief (job `daily-collections-brief`). */
const ENV_KEYS = ['SLACK_WEBHOOK_URL', 'SLACK_CHANNEL_LABEL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'RESEND_API_KEY', 'RESEND_TO', 'RESEND_FROM', 'CRON_SECRET', 'DEMO_PASSCODE',
  'AI_MODE', 'AI_DAILY_BUDGET', 'GEMINI_API_KEY', 'GEMINI_FAST_MODEL', 'GEMINI_SMART_MODEL', 'APP_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'FX_OFFLINE'];
const clearEnv = () => { for (const k of ENV_KEYS) delete process.env[k]; };

const A = RT_ACCOUNTS;
/** 09:00 in India on Saturday 5 Dec 2026: the moment the scheduled brief goes out. It reports on Friday 4 Dec (India time). */
const NOW = new Date('2026-12-05T03:30:00Z');
const YESTERDAY = '2026-12-04T10:00:00Z'; // 15:30 IST on Fri 4 Dec
const TODAY = '2026-12-05T01:00:00Z'; // 06:30 IST on Sat 5 Dec
const FX = JSON.parse(readFileSync('config/fx.json', 'utf8')) as { usd: Record<string, number> };
const AED_INR = FX.usd.INR / FX.usd.AED;
const inr0 = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const FIXTURE = JSON.parse(readFileSync('fixtures/ai/daily_brief.json', 'utf8')) as { task: string; responses: Record<string, string> };

beforeEach(async () => {
  clearEnv();
  process.env.AI_MODE = 'mock';
  process.env.FX_OFFLINE = '1';
  for (const t of ['outbox', 'calls', 'job_runs', 'daily_briefs', 'fx_rates']) await query(`DELETE FROM ${t}`);
  for (const a of Object.values(A)) await seedAccount(a);
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearEnv();
});

const say = (...lines: [role: 'agent' | 'borrower', text: string, state?: State][]): Turn[] => lines.map(([role, text, state]) => ({ role, text, ...(state ? { state } : {}) }));

interface Spec { acct?: keyof typeof A; source?: string; status?: string; outcome?: Outcome | null; at?: string; promise?: number; transcript?: Turn[]; blocked?: number; corrected?: number }
async function addCall(s: Spec = {}): Promise<string> {
  const a = A[s.acct ?? 'en_plan'];
  const bolna = s.source === 'bolna';
  const id = await insertCall({
    account_id: a.id, source: s.source ?? 'live', engine: bolna ? 'bolna-phone' : 'text', agent_kind: bolna ? 'bolna' : 'scripted', language: a.language,
    status: s.status ?? 'completed', transcript: s.transcript ?? [], outcome: s.outcome === undefined ? 'no_resolution' : s.outcome,
    promise_amount: s.promise, promise_date: s.promise ? '2026-12-10' : undefined, promise_method: s.promise ? 'UPI' : undefined,
    blocked_replies: s.blocked ?? 0, offers_corrected: s.corrected ?? 0,
  });
  await query('UPDATE calls SET created_at = $2 WHERE id = $1', [id, s.at ?? YESTERDAY]);
  return id;
}

/** A realistic Friday: ₹ and AED promises, three escalations, one practice run and one call that belongs to a different day. */
async function seedFriday() {
  await addCall({ outcome: 'promise', promise: 12000, blocked: 2, corrected: 1, transcript: say(['agent', 'I can offer 3 instalments.', 'OFFER'], ['borrower', 'Can you give me a discount? XYZZY-SECRET']) });
  await addCall({ acct: 'ar_plan', source: 'bolna', outcome: 'promise', promise: 3000, transcript: say(['agent', 'Shall we agree a plan?', 'LISTEN'], ['borrower', 'no']) });
  await addCall({ acct: 'en_hardship_ae', outcome: 'hardship', transcript: say(['agent', 'How are things?', 'LISTEN'], ['borrower', 'I lost my job last month']) });
  await addCall({ acct: 'hinglish_plan', outcome: 'dispute', transcript: say(['agent', 'About your account.', 'REASON_FOR_CALL'], ['borrower', 'I already paid this']) });
  await addCall({ acct: 'hinglish_gentle', outcome: 'dnc', transcript: say(['agent', 'About your account.', 'REASON_FOR_CALL'], ['borrower', 'Do not call me again']) });
  await addCall({ acct: 'en_settle', outcome: 'no_resolution', transcript: say(['agent', 'Here is a plan.', 'NEGOTIATE'], ['borrower', 'give me a discount please']) });
  await addCall({ source: 'bolna', status: 'no-answer', outcome: 'no_resolution' });
  await addCall({ source: 'arena', outcome: 'promise', promise: 99999 });
  await addCall({ outcome: 'promise', promise: 50000, at: TODAY });
}

const outboxRows = () => query<any>('SELECT * FROM outbox ORDER BY id');
const briefRows = () => query<any>('SELECT * FROM daily_briefs ORDER BY id');

/* -------------------------------------------------------------------------------- */

describe('which day the brief covers', () => {
  it('is the India calendar day before the morning it goes out', () => {
    const w = briefWindow(NOW, 'yesterday');
    expect(w.day).toBe('2026-12-04');
    expect(w.start.toISOString()).toBe('2026-12-03T18:30:00.000Z'); // 00:00 IST
    expect(w.end.toISOString()).toBe('2026-12-04T18:30:00.000Z');
  });

  it('flips at midnight India time, not at midnight UTC', () => {
    expect(briefWindow(new Date('2026-12-05T18:29:00Z'), 'yesterday').day).toBe('2026-12-04'); // 23:59 IST on the 5th
    expect(briefWindow(new Date('2026-12-05T18:31:00Z'), 'yesterday').day).toBe('2026-12-05'); // 00:01 IST on the 6th
  });

  it('"today so far" is the India day the run happens in', () => {
    const w = briefWindow(NOW, 'today');
    expect(w.day).toBe('2026-12-05');
    expect(w.start.toISOString()).toBe('2026-12-04T18:30:00.000Z');
  });

  it('is labelled by hand, the same on the server and in the browser', () => {
    expect(dayLabel('2026-12-04')).toBe('Fri 4 Dec 2026');
    expect(dayLabel('2027-01-01')).toBe('Fri 1 Jan 2027');
  });
});

describe('top objections, read from what the borrower said', () => {
  it('names the objection, in English, Hinglish, Hindi and Arabic', () => {
    const one = (text: string, state: State = 'OFFER') => objectionsIn(say(['agent', 'x', state], ['borrower', text]));
    expect(one('Can you give me a discount?')).toEqual(['discount']);
    expect(one('mujhe thodi chhoot chahiye')).toEqual(['discount']);
    expect(one('फोन मत करो')).toEqual(['dnc']);
    expect(one('ما عندي فلوس')).toEqual(['hardship']);
    expect(one('I already paid this')).toEqual(['dispute']);
    expect(one('I am busy, call me later')).toEqual(['busy']);
    expect(one('wrong number')).toEqual(['wrong_person']);
  });

  it('a bare "no" or a number is an objection only once money is being discussed', () => {
    expect(objectionsIn(say(['agent', 'Am I speaking with Priya?', 'GREETING'], ['borrower', 'no']))).toEqual([]);
    expect(objectionsIn(say(['agent', 'Please confirm your year of birth.', 'IDENTITY_CHECK'], ['borrower', '1985']))).toEqual([]);
    expect(objectionsIn(say(['agent', 'I can offer a plan.', 'OFFER'], ['borrower', 'no']))).toEqual(['cant_pay']);
    expect(objectionsIn(say(['agent', 'I can offer a plan.', 'NEGOTIATE'], ['borrower', 'I can pay 5000']))).toEqual(['counter']);
  });

  it('a hardship or a stop-calling request counts wherever it is said', () => {
    expect(objectionsIn(say(['borrower', 'I lost my job']))).toEqual(['hardship']);
    expect(objectionsIn(say(['agent', 'Hello', 'GREETING'], ['borrower', 'stop calling me']))).toEqual(['dnc']);
  });

  it('counts each objection once per call, most serious first', () => {
    const t = say(['agent', 'x', 'OFFER'], ['borrower', 'a discount please'], ['agent', 'y', 'NEGOTIATE'], ['borrower', 'a little discount?'], ['agent', 'z', 'NEGOTIATE'], ['borrower', 'I lost my job']);
    expect(objectionsIn(t)).toEqual(['hardship', 'discount']);
  });

  it('agreeing, confirming and unclear answers are not objections', () => {
    expect(objectionsIn(say(['agent', 'x', 'OFFER'], ['borrower', 'ok, that works'], ['agent', 'y', 'CONFIRM_PROMISE'], ['borrower', 'yes'], ['borrower', 'hmm']))).toEqual([]);
  });
});

describe('the numbers', () => {
  const fact = (over: Partial<CallFact>): CallFact => ({ source: 'live', status: 'completed', outcome: 'no_resolution', promiseAmount: null, currency: 'INR', transcript: [], blocked: 0, offersCorrected: 0, ...over });
  const day = { day: '2026-12-04', scope: 'yesterday' as const };

  it('counts finished conversations; phone calls that never connected are counted apart; calls still ringing are ignored', () => {
    const n = summarise(day, [fact({}), fact({ source: 'bolna' }), fact({ source: 'bolna', status: 'no-answer' }), fact({ source: 'bolna', status: 'busy' }), fact({ source: 'bolna', status: 'queued' }), fact({ source: 'bolna', status: 'in-progress' })], null);
    expect(n.calls).toEqual({ total: 2, live: 1, bolna: 1, notConnected: 2 });
  });

  it('adds up promises per currency and converts AED at the given rate', () => {
    const n = summarise(day, [fact({ outcome: 'promise', promiseAmount: 1000 }), fact({ outcome: 'promise', promiseAmount: 500, currency: 'AED' }), fact({})], { rate: 20, text: 'rate text' });
    expect(n.promises).toMatchObject({ count: 2, inr: 1000, aed: 500, totalInr: 11000, fx: 'rate text' });
    expect(n.promises.rate).toBeCloseTo(2 / 3);
  });

  it('with no rate it does not pretend: the ₹ total is unknown, not just the rupee part', () => {
    const n = summarise(day, [fact({ outcome: 'promise', promiseAmount: 1000 }), fact({ outcome: 'promise', promiseAmount: 500, currency: 'AED' })], null);
    expect(n.promises.totalInr).toBeNull();
    expect(promisedText(n.promises)).toBe('₹1,000 + AED 500');
  });

  it('rupee-only days need no conversion note', () => {
    const n = summarise(day, [fact({ outcome: 'promise', promiseAmount: 1000 })], { rate: 20, text: 'unused' });
    expect(n.promises).toMatchObject({ aed: 0, totalInr: 1000, fx: null });
  });

  it('a quiet day has no rate and no divide-by-zero', () => {
    const n = summarise(day, [], null);
    expect(n.calls.total).toBe(0);
    expect(n.promises).toMatchObject({ count: 0, rate: null, totalInr: 0 });
    expect(headline(n)).toBe('no calls');
  });

  it('reads yesterday from the calls table: browser and phone calls only, inside the India day', async () => {
    await seedFriday();
    const n = await collectBrief(briefWindow(NOW, 'yesterday'));
    expect(n.label).toBe('Fri 4 Dec 2026');
    expect(n.calls).toEqual({ total: 6, live: 5, bolna: 1, notConnected: 1 });
    expect(n.outcomes).toEqual({ promise: 2, hardship: 1, dispute: 1, dnc: 1, no_resolution: 1 });
    expect(n.promises).toMatchObject({ count: 2, inr: 12000, aed: 3000 });
    expect(n.promises.totalInr).toBeCloseTo(12000 + 3000 * AED_INR, 2);
    expect(n.promises.fx).toMatch(/fixed fallback rate/);
    expect(n.escalations).toEqual({ total: 3, hardship: 1, dispute: 1, dnc: 1 });
    expect(n.guard).toEqual({ interventions: 3, rewritten: 2, offersCorrected: 1, calls: 1 });
  });

  it('ranks objections by the number of calls, then by seriousness, and keeps three', async () => {
    await seedFriday();
    const n = await collectBrief(briefWindow(NOW, 'yesterday'));
    expect(n.objections.map((o) => [o.id, o.calls])).toEqual([['discount', 2], ['hardship', 1], ['dispute', 1]]);
  });

  it('an arena run is practice: it never counts, even when it is the only call of the day', async () => {
    await addCall({ source: 'arena', outcome: 'promise', promise: 5000 });
    expect((await collectBrief(briefWindow(NOW, 'yesterday'))).calls.total).toBe(0);
  });

  it('a call at 23:30 on the 3rd and one at 00:30 on the 5th (India time) belong to other days', async () => {
    await addCall({ at: '2026-12-03T18:00:00Z' });
    await addCall({ at: '2026-12-04T19:00:00Z' });
    await addCall({ at: '2026-12-04T18:29:00Z' });
    expect((await collectBrief(briefWindow(NOW, 'yesterday'))).calls.total).toBe(1);
  });
});

describe('the AI note', () => {
  it('in mock mode replays the saved answer for the day’s biggest objection', async () => {
    await seedFriday();
    const n = await collectBrief(briefWindow(NOW, 'yesterday'));
    expect(adviceKey(n)).toBe('discount');
    const a = await writeAdvice(n);
    expect(a).toMatchObject({ mode: 'mock', model: 'fixture' });
    expect(a.text).toBe(FIXTURE.responses.discount);
  });

  it('has a saved answer for every objection and a default, and none breaks the compliance rules', () => {
    for (const key of ADVICE_KEYS) {
      const t = FIXTURE.responses[key];
      expect(t, `fixtures/ai/daily_brief.json needs "${key}"`).toBeTruthy();
      expect(cleanAdvice(t)).toBe(t);
      expect(t.split(/\s+/).length).toBeLessThanOrEqual(70);
      expect(bannedHits(t)).toEqual([]);
    }
  });

  it('no calls means no AI call and no invented advice', async () => {
    const a = await writeAdvice(summarise({ day: '2026-12-04', scope: 'yesterday' }, [], null));
    expect(a).toMatchObject({ text: null, mode: 'none' });
    expect(a.note).toMatch(/No calls to learn from/);
  });

  it('when the AI is unavailable the brief gets no note, and says why, instead of a made-up one', async () => {
    await seedFriday();
    process.env.AI_MODE = 'live'; // no model ids set: the call fails before anything is sent
    const a = await writeAdvice(await collectBrief(briefWindow(NOW, 'yesterday')));
    expect(a.text).toBeNull();
    expect(a.note).toMatch(/AI note is unavailable/);
  });

  it('over the daily AI budget it serves the saved answer and says so', async () => {
    await seedFriday();
    process.env.AI_MODE = 'live';
    process.env.GEMINI_SMART_MODEL = 'test-model';
    process.env.AI_DAILY_BUDGET = '0';
    const a = await writeAdvice(await collectBrief(briefWindow(NOW, 'yesterday')));
    expect(a).toMatchObject({ text: FIXTURE.responses.discount, note: BUDGET_NOTE });
  });

  it('tidies model output into one plain paragraph', () => {
    expect(cleanAdvice('**Tomorrow:**\n- call early\n- be calm\n\nThanks.')).toBe('Tomorrow: call early be calm Thanks.');
    expect(cleanAdvice('ok')).toBe('');
    const long = `${'Keep it calm and clear. '.repeat(40)}`;
    const cut = cleanAdvice(long);
    expect(cut.length).toBeLessThanOrEqual(600);
    expect(cut.endsWith('.')).toBe(true);
  });

  it('the AI is given counts and fixed labels only: no names, accounts, phone numbers or anything a borrower said', async () => {
    await seedFriday();
    const p = advicePrompt(await collectBrief(briefWindow(NOW, 'yesterday')));
    expect(p).toMatch(/Calls with a conversation: 6 \(5 in the browser demo, 1 on the phone\)/);
    expect(p).toMatch(/Objections heard, by number of calls: Asked for a discount or waiver \(2\)/);
    for (const secret of ['XYZZY', 'Meera', 'Kulkarni', 'Fatima', 'Omar', 'RT-', '+91', '+971', '••']) expect(p).not.toContain(secret);
  });
});

describe('the job (mock mode: nothing leaves the machine)', () => {
  it('sends the brief to Slack and to the owner’s inbox, both as "would have sent…", and keeps it for /automations', async () => {
    await seedFriday();
    const r = await runDailyBrief({ trigger: 'manual' }, NOW);
    expect(r.summary).toBe(`Fri 4 Dec 2026: 6 calls, 2 promises (₹12,000 + AED 3,000 (≈ ${inr0(12000 + 3000 * AED_INR)} in all)), 3 handed to a human. Slack mocked, email mocked.`);
    expect(r.outbox.map((o) => [o.channel, o.status, o.targetLabel])).toEqual([['slack', 'mocked', '#collections-escalations'], ['email', 'mocked', 'my inbox']]);

    const [slack, email] = await outboxRows();
    expect(slack).toMatchObject({ channel: 'slack', target_label: '#collections-escalations', status: 'mocked', subject: 'Daily collections brief · Fri 4 Dec 2026', source: BRIEF_JOB });
    expect(slack.body).toContain(`What to change tomorrow: ${FIXTURE.responses.discount}`);
    expect(slack.body).toContain('Calls: 6 (5 browser demo, 1 phone), plus 1 phone call that never connected');
    expect(slack.body).toContain('Handed to a human: 3 (hardship 1, dispute 1, do-not-call 1)');
    expect(email).toMatchObject({ channel: 'email', target_label: 'my inbox', status: 'mocked', subject: 'DueKind daily brief · Fri 4 Dec 2026: 6 calls, 2 promises', source: BRIEF_JOB });
    expect(email.body).toContain('Top objections: Asked for a discount or waiver (2); Hardship: lost a job, illness or no money (1); Says the debt is wrong or already paid (1)');
    expect(email.body).toContain('Open the brief: http://localhost:3000/automations');

    const stored = await latestBrief();
    expect(stored).toMatchObject({ forDay: '2026-12-04', trigger: 'manual', scope: 'yesterday' });
    expect(stored?.sent.map((s) => s.status)).toEqual(['mocked', 'mocked']);
    expect(stored?.advice.text).toBe(FIXTURE.responses.discount);
  });

  it('is aggregate only: no name, account id, phone number or borrower words in anything it writes', async () => {
    await seedFriday();
    await runDailyBrief({ trigger: 'manual' }, NOW);
    const all = JSON.stringify(await outboxRows()) + JSON.stringify(await briefRows());
    for (const secret of ['XYZZY', 'Meera', 'Kulkarni', 'Fatima', 'Omar', 'Rohit', 'Neha', 'Arjun', 'Khalid', 'RT-', '+91', '+971', '••', 'pay.kosh']) expect(all).not.toContain(secret);
  });

  it('links to the brief with APP_URL, or the production domain on Vercel', async () => {
    process.env.APP_URL = 'https://duekind.example/';
    await runDailyBrief({ trigger: 'manual' }, NOW);
    expect((await outboxRows()).map((r) => r.body).join('\n')).toContain('Open the brief: https://duekind.example/automations');
  });

  it('a quiet day still sends a short brief, with no AI note', async () => {
    const r = await runDailyBrief({ trigger: 'manual' }, NOW);
    expect(r.summary).toBe('Fri 4 Dec 2026: no calls. Slack mocked, email mocked.');
    const [slack, email] = await outboxRows();
    expect(slack.body).toContain('No calls were logged on Fri 4 Dec 2026.');
    expect(email.body).toContain('AI note: No calls to learn from, so no AI note.');
    expect((await latestBrief())?.advice.text).toBeNull();
  });

  it('"Run now" with nothing from yesterday reports today so far, and says so', async () => {
    await addCall({ outcome: 'promise', promise: 7000, at: TODAY });
    const r = await runDailyBrief({ trigger: 'manual' }, NOW);
    expect(r.summary).toBe('Sat 5 Dec 2026 (so far): 1 call, 1 promise (₹7,000), 0 handed to a human. Slack mocked, email mocked.');
    const b = await latestBrief();
    expect(b).toMatchObject({ scope: 'today', forDay: '2026-12-05', note: 'Fri 4 Dec 2026 had no calls, so this run covers today so far.' });
    expect((await outboxRows())[1].subject).toBe('DueKind daily brief · Sat 5 Dec 2026 (so far): 1 call, 1 promise');
  });

  it('the scheduled run reports yesterday only: it never quietly swaps in today', async () => {
    await addCall({ outcome: 'promise', promise: 7000, at: TODAY });
    const r = await runDailyBrief({ trigger: 'cron' }, NOW);
    expect(r.summary).toBe('Fri 4 Dec 2026: no calls. Slack mocked, email mocked.');
    expect((await latestBrief())?.scope).toBe('yesterday');
  });

  it('a scheduled brief goes out once a day, even if the scheduler fires twice', async () => {
    await seedFriday();
    const first = await runDailyBrief({ trigger: 'cron' }, NOW);
    const again = await runDailyBrief({ trigger: 'cron' }, NOW);
    expect(first.outbox).toHaveLength(2);
    expect(again).toEqual({ summary: 'The brief for Fri 4 Dec 2026 was already sent.', outbox: [] });
    expect(await outboxRows()).toHaveLength(2);
    expect((await briefRows()).filter((b) => b.trigger === 'cron')).toHaveLength(1);
  });

  it('two scheduler calls at the same moment still send one brief', async () => {
    await seedFriday();
    const [a, b] = await Promise.all([runDailyBrief({ trigger: 'cron' }, NOW), runDailyBrief({ trigger: 'cron' }, NOW)]);
    expect([a.outbox.length, b.outbox.length].sort()).toEqual([0, 2]);
    expect(await outboxRows()).toHaveLength(2);
  });

  it('"Run now" is never blocked by the scheduled run, and tomorrow’s scheduled run is a new day', async () => {
    await seedFriday();
    await runDailyBrief({ trigger: 'cron' }, NOW);
    expect((await runDailyBrief({ trigger: 'manual' }, NOW)).outbox).toHaveLength(2);
    const tomorrow = await runDailyBrief({ trigger: 'cron' }, new Date(NOW.getTime() + 24 * 3600_000));
    expect(tomorrow.outbox).toHaveLength(2);
    expect(tomorrow.summary).toMatch(/^Sat 5 Dec 2026: /);
  });

  it('latestBrief skips a claim that never finished', async () => {
    await seedFriday();
    await runDailyBrief({ trigger: 'manual' }, NOW);
    await query(`INSERT INTO daily_briefs (for_day, trigger) VALUES ('2026-12-09', 'cron')`);
    expect((await latestBrief())?.forDay).toBe('2026-12-04');
  });

  it('works without the AI: the numbers go out and the note says it is unavailable', async () => {
    await seedFriday();
    process.env.AI_MODE = 'live';
    const r = await runDailyBrief({ trigger: 'manual' }, NOW);
    expect(r.outbox.map((o) => o.status)).toEqual(['mocked', 'mocked']);
    const [slack, email] = await outboxRows();
    expect(slack.body).not.toContain('What to change tomorrow');
    expect(slack.body).toContain('Promises: 2 (33% of calls), ₹12,000 + AED 3,000');
    expect(email.body).toMatch(/AI note: The AI note is unavailable right now/);
  });
});

describe('the job with live channels (fetch stubbed)', () => {
  const SLACK = 'https://hooks.slack.test/services/T000/B000/SLACKSECRET99';
  type Fetch = (url: string, init: { headers: Record<string, string>; body: string }) => Promise<Response>;
  const live = (slackStatus: number, emailStatus: number) => {
    process.env.SLACK_WEBHOOK_URL = SLACK;
    process.env.RESEND_API_KEY = 're_RESENDSECRET99';
    process.env.RESEND_TO = 'owner@example.test';
    const f = vi.fn<Fetch>(async (url) => (String(url).startsWith(SLACK) ? new Response('nope', { status: slackStatus }) : new Response('{}', { status: emailStatus })));
    vi.stubGlobal('fetch', f);
    return f;
  };

  it('posts the brief to Slack and emails only the owner', async () => {
    await seedFriday();
    const f = live(200, 200);
    const r = await runDailyBrief({ trigger: 'manual' }, NOW);
    expect(r.outbox.map((o) => [o.channel, o.status])).toEqual([['slack', 'sent'], ['email', 'sent']]);
    const [slackCall, emailCall] = [f.mock.calls.find((c) => String(c[0]).startsWith(SLACK))!, f.mock.calls.find((c) => String(c[0]).includes('resend'))!];
    const slackBody = JSON.parse(slackCall[1].body);
    expect(slackBody.blocks[0].text.text).toBe('ℹ️ Daily collections brief · Fri 4 Dec 2026');
    expect(JSON.stringify(slackBody.blocks)).toContain('Open the brief');
    const mail = JSON.parse(emailCall[1].body);
    expect(mail.to).toEqual(['owner@example.test']);
    expect(mail.subject).toBe('DueKind daily brief · Fri 4 Dec 2026: 6 calls, 2 promises');
    expect(mail.html).toContain('What to change tomorrow');
    expect(mail.text).toContain('Top objections:');
  });

  it('one channel being down does not stop the other, and the secrets stay out of every record', async () => {
    await seedFriday();
    live(500, 200);
    const r = await runDailyBrief({ trigger: 'manual' }, NOW);
    expect(r.outbox.map((o) => o.status)).toEqual(['failed', 'sent']);
    expect(r.summary).toMatch(/Slack failed, email sent\.$/);
    const all = JSON.stringify(await outboxRows()) + JSON.stringify(await briefRows()) + r.summary;
    for (const secret of ['SLACKSECRET99', 'RESENDSECRET99', 'owner@example.test']) expect(all).not.toContain(secret);
    expect((await latestBrief())?.sent.map((s) => s.status)).toEqual(['failed', 'sent']);
  });

  it('delivered nowhere is a failed run, and the day is given back so a re-run really tries again', async () => {
    await seedFriday();
    live(500, 500);
    await expect(runDailyBrief({ trigger: 'cron' }, NOW)).rejects.toThrow(/built but not delivered/);
    expect(await briefRows()).toHaveLength(0);
    live(200, 200);
    const retry = await runDailyBrief({ trigger: 'cron' }, NOW);
    expect(retry.outbox.map((o) => o.status)).toEqual(['sent', 'sent']);
    expect(await briefRows()).toHaveLength(1);
  });
});

describe('how it is scheduled', () => {
  it('is registered as a job with a once-a-day cron', () => {
    const job = JOBS.find((j) => j.id === BRIEF_JOB);
    expect(job).toBeTruthy();
    expect(job?.cron).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/); // Vercel Hobby: at most once a day
  });

  it('vercel.json calls exactly that job at exactly that time', () => {
    const { crons } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] };
    const job = JOBS.find((j) => j.id === BRIEF_JOB)!;
    expect(crons).toEqual([{ path: `/api/cron/${BRIEF_JOB}`, schedule: job.cron }]);
  });

  it('the cron route runs it with CRON_SECRET, and refuses without', async () => {
    process.env.CRON_SECRET = 'cron-secret-test-1';
    const call = (headers: Record<string, string>) => cronGET(new Request(`http://localhost/api/cron/${BRIEF_JOB}`, { headers }), { params: Promise.resolve({ job: BRIEF_JOB }) });
    expect((await call({})).status).toBe(401);
    expect(await briefRows()).toHaveLength(0);
    const ok = await call({ authorization: 'Bearer cron-secret-test-1' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { summary: string }).summary).toMatch(/Slack mocked, email mocked\.$/);
    expect(await briefRows()).toHaveLength(1);
  });

  it('runs through runJob like every job: a job_runs row, and the Outbox results for the toast', async () => {
    const r = await runJob(BRIEF_JOB, 'manual');
    expect(r.ok).toBe(true);
    expect(r.outbox).toHaveLength(2);
    expect((await query<any>('SELECT status, trigger, summary FROM job_runs'))[0]).toMatchObject({ status: 'ok', trigger: 'manual' });
  });
});

describe('the messages', () => {
  const sample = async (): Promise<BriefData> => {
    await seedFriday();
    await runDailyBrief({ trigger: 'manual' }, NOW);
    return (await latestBrief())!;
  };

  it('Slack carries the note as the message and the numbers as fields', async () => {
    const m = slackMessage(await sample(), 'https://x.test/automations');
    expect(m.text).toBe(`What to change tomorrow: ${FIXTURE.responses.discount}`);
    expect(m.fields?.map((f) => f.label)).toEqual(['Calls', 'Promises', 'Handed to a human', 'Top objections', 'Guard']);
    expect(m.link).toEqual({ label: 'Open the brief', url: 'https://x.test/automations' });
    expect(m.channelLabel).toBe('#collections-escalations');
  });

  it('the email is escaped HTML with a plain-text twin', async () => {
    const b = { ...(await sample()), note: '<script>alert(1)</script> & more' };
    const html = briefHtml(b, 'https://x.test/a?b=1&c="2"');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; more');
    expect(html).toContain('href="https://x.test/a?b=1&amp;c=&quot;2&quot;"');
    expect(briefText(b, 'u')).toContain('Calls: 6 (5 browser demo, 1 phone)');
    expect(emailMessage(b, 'u').subject).toBe('DueKind daily brief · Fri 4 Dec 2026: 6 calls, 2 promises');
  });

  it('no AI note means the message says so instead of showing an empty heading', async () => {
    const b = { ...(await sample()), advice: { text: null, mode: 'none' as const, model: 'none', note: 'The AI note is unavailable right now.' } };
    expect(briefHtml(b, 'u')).not.toContain('What to change tomorrow');
    expect(briefHtml(b, 'u')).toContain('AI note: The AI note is unavailable right now.');
    expect(slackMessage(b, 'u').text).toMatch(/^6 calls, 2 promises/);
  });
});

describe('the wording of each line', () => {
  const fact = (over: Partial<CallFact>): CallFact => ({ source: 'live', status: 'completed', outcome: 'no_resolution', promiseAmount: null, currency: 'INR', transcript: [], blocked: 0, offersCorrected: 0, ...over });
  const day = { day: '2026-12-04', scope: 'yesterday' as const };

  it('a quiet day reads "none" under every label', () => {
    const q = summarise(day, [], null);
    expect([callsLine(q), promisesLine(q), escalationsLine(q), objectionsLine(q), guardLine(q)]).toEqual(['none', 'none', 'none', 'none detected', 'nothing needed fixing']);
  });

  it('phone calls that never connected are said, even on a day with no conversations', () => {
    expect(callsLine(summarise(day, [fact({ source: 'bolna', status: 'no-answer' })], null))).toBe('none (1 phone call that never connected)');
    expect(callsLine(summarise(day, [fact({}), fact({ source: 'bolna', status: 'busy' }), fact({ source: 'bolna', status: 'failed' })], null))).toBe('1 (1 browser demo), plus 2 phone calls that never connected');
  });

  it('says how much the guard did, in whole words', () => {
    const n = summarise(day, [fact({ blocked: 2, offersCorrected: 1 }), fact({ blocked: 1 })], null);
    expect(guardLine(n)).toBe('stepped in 4 times across 2 calls: 3 replies rewritten, 1 offer corrected');
    expect(guardLine(summarise(day, [fact({ blocked: 1 })], null))).toBe('stepped in 1 time across 1 call: 1 reply rewritten, 0 offers corrected');
  });

  it('gives the share of calls that ended in a promise, and what was promised', () => {
    const n = summarise(day, [fact({ outcome: 'promise', promiseAmount: 125000 }), fact({}), fact({}), fact({})], null);
    expect(promisesLine(n)).toBe('1 (25% of calls), ₹1,25,000 promised as first payments');
    expect(escalationsLine(summarise(day, [fact({ outcome: 'dnc' })], null))).toBe('1 (hardship 0, dispute 0, do-not-call 1)');
  });
});

describe('/automations shows it', () => {
  it('the page hands the latest brief to the client', async () => {
    await seedFriday();
    await runDailyBrief({ trigger: 'manual' }, NOW);
    const el = (await AutomationsPage()) as unknown as { props: { brief: { forDay: string } | null; jobs: { id: string }[] } };
    expect(el.props.brief?.forDay).toBe('2026-12-04');
    expect(el.props.jobs.map((j) => j.id)).toContain(BRIEF_JOB);
  });

  it('and passes null before the first run', async () => {
    const el = (await AutomationsPage()) as unknown as { props: { brief: unknown } };
    expect(el.props.brief).toBeNull();
  });

  it('the card shows four numbers, the objections and the AI note with its provenance', async () => {
    await seedFriday();
    await runDailyBrief({ trigger: 'manual' }, NOW);
    const html = renderToStaticMarkup(createElement(BriefCard, { brief: (await latestBrief())! }));
    for (const s of ['Latest daily brief · Fri 4 Dec 2026', 'Manual run', 'Calls', 'Promises to pay', 'Handed to a human', 'Guard stepped in', 'Top objections',
      'Asked for a discount or waiver', 'a guide, not a verdict', '✨ AI draft', 'What to change tomorrow', 'Saved demo response (AI_MODE=mock)', 'Based on: 6 calls on Fri 4 Dec 2026',
      'Slack · #collections-escalations · ○ mocked', 'Email · my inbox · ○ mocked', '5 browser demo · 1 phone · 1 never connected']) expect(html).toContain(s);
    expect(html).toContain(`₹12,000 + AED 3,000 (≈ ${inr0(12000 + 3000 * AED_INR)} in all)`);
    expect(html).toContain('Promised amounts are first payments. AED is converted at the day’s rate: 1 AED = ');
    for (const secret of ['XYZZY', 'Meera', 'RT-']) expect(html).not.toContain(secret);
  });

  it('says what happened when there was no AI note, or no calls', async () => {
    const quiet = await runDailyBrief({ trigger: 'manual' }, NOW).then(latestBrief);
    const emptyHtml = renderToStaticMarkup(createElement(BriefCard, { brief: quiet! }));
    expect(emptyHtml).toContain('No calls were logged on Fri 4 Dec 2026.');
    expect(emptyHtml).toContain('href="/queue"');

    await seedFriday();
    process.env.AI_MODE = 'live';
    await runDailyBrief({ trigger: 'manual' }, NOW);
    const noNote = renderToStaticMarkup(createElement(BriefCard, { brief: (await latestBrief())! }));
    expect(noNote).toContain('The AI note is unavailable right now');
  });
});
