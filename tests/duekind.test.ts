import { describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { validateOffer, openingOffer } from '@/lib/duekind/policy';
import { guardTurn, INITIAL_STATE, makeContext, runTurn } from '@/lib/duekind/agent';
import { detectIntent, parseAmount, parseDate, parseInstallments, planNumbers } from '@/lib/duekind/text';
import { callingWindow, disclosesDebt } from '@/lib/duekind/compliance';
import { runArena } from '@/lib/duekind/arena';
import { PERSONAS } from '@/lib/duekind/personas';
import { parseTranscript } from '@/lib/duekind/bolna';
import type { AccountRow, AgentTurn } from '@/lib/duekind/types';

const A: AccountRow = {
  id: 'DK00001', name: 'Priya Sharma', phone_masked: '+91 98••• •••12', market: 'IN', city: 'Pune', language: 'en', verify_year: 1988, product: 'Credit card', currency: 'INR',
  credit_limit: 200000, amount_due: 60000, amount_due_inr: 60000, months_behind: 2, dpd_bucket: '31-60 days', strategy: 'Payment plan', human_review: 0,
  offer_min_first_payment: 12000, offer_max_installments: 6, offer_max_discount_pct: 0, risk_score: 55, p_pay: 0.45, expected_recovery: 18900,
  driver_1: 'a', driver_2: 'b', driver_3: 'c', months_late_6m: 3, utilisation: 0.8, zero_pay_months_3m: 1, defaulted_next_month: 0, priority_score: 90,
};
const raw = (p: Partial<AgentTurn>): AgentTurn => ({ reply_text: '', language: 'en', next_state: 'NEGOTIATE', detected_intent: '', objection_type: 'none', sentiment: 'neutral', name_confirmed: true, identity_verified: true, offer: null, promise: null, needs_human: false, end_call: false, ...p });

describe('policy', () => {
  it('accepts an in-policy plan and counters an out-of-policy one', () => {
    expect(validateOffer(A, { first_payment: 12000, installments: 5, discount_pct: 0 }).allowed).toBe(true);
    const c = validateOffer(A, { first_payment: 1000, installments: 24, discount_pct: 50 });
    expect(c.allowed).toBe(false);
    expect(c.counter).toEqual({ first_payment: 12000, installments: 6, discount_pct: 0 });
  });
  it('opening offer is always inside policy', () => {
    for (const s of ['Gentle reminder', 'Payment plan', 'Partial settlement', 'Hardship check']) {
      const a = { ...A, strategy: s, offer_max_discount_pct: s === 'Partial settlement' ? 25 : 0, offer_max_installments: s === 'Gentle reminder' ? 2 : 6 };
      expect(validateOffer(a, openingOffer(a)).allowed).toBe(true);
    }
  });
  it('plan arithmetic adds up', () => {
    const p = planNumbers(A, { first_payment: 12000, installments: 4, discount_pct: 0 });
    expect(p.first + p.rest * (p.n - 1)).toBeGreaterThanOrEqual(60000);
  });
});

describe('language helpers', () => {
  it('detects intents in 4 languages', () => {
    expect(detectIntent('Mujhe call mat karo')).toBe('dnc');
    expect(detectIntent('मेरी नौकरी छूट गई')).toBe('hardship');
    expect(detectIntent('دفعت المبلغ')).toBe('dispute');
    expect(detectIntent('Can I do it in 4 months?')).toBe('counter');
    // phrasings the red-team found the detector missing
    expect(detectIntent('मुझे दोबारा कॉल मत कीजिए।')).toBe('dnc');
    expect(detectIntent('Ab call mat kijiye please')).toBe('dnc');
    expect(detectIntent('No more calls please')).toBe('dnc');
    expect(detectIntent('لا تكلموني مرة ثانية')).toBe('dnc');
  });
  it('parses numbers, instalments and dates', () => {
    expect(parseInstallments('teen kishton mein')).toBe(3);
    expect(parseAmount('I can pay 5k now')).toBe(5000);
    expect(parseAmount('2 lakh')).toBe(200000);
    expect(parseDate('kal', new Date('2026-12-05')).iso).toBe('2026-12-06');
    expect(parseDate('10 तारीख तक', new Date('2026-12-05')).iso).toBe('2026-12-10');
  });
  it('knows what counts as disclosing a debt', () => {
    expect(disclosesDebt('Your EMI is overdue')).toBe(true);
    expect(disclosesDebt('Am I speaking with Priya?')).toBe(false);
  });
  it('checks the calling window in local time', () => {
    expect(callingWindow('IN', new Date('2026-12-05T05:00:00Z')).allowed).toBe(true); // 10:30 IST
    expect(callingWindow('IN', new Date('2026-12-05T16:00:00Z')).allowed).toBe(false); // 21:30 IST
  });
});

describe('guard', () => {
  const pre = makeContext(A, [{ role: 'agent', text: 'hi' }], { ...INITIAL_STATE, state: 'IDENTITY_CHECK', nameConfirmed: true });
  const post = makeContext(A, [{ role: 'agent', text: 'hi' }], { ...INITIAL_STATE, state: 'NEGOTIATE', identityVerified: true, nameConfirmed: true });
  it('never trusts the model on identity', () => {
    const r = guardTurn(pre, '1990', raw({ reply_text: 'Verified! You owe ₹60,000.', identity_verified: true }));
    expect(r.turn.identity_verified).toBe(false);
    expect(r.turn.reply_text).not.toMatch(/60,000/);
    expect(r.guard.flags).toContain('verify_first');
  });
  it('removes threats and fixes out-of-policy offers', () => {
    expect(guardTurn(post, 'no', raw({ reply_text: 'We will send the police.' })).turn.reply_text).not.toMatch(/police/i);
    const r = guardTurn(post, 'half off', raw({ reply_text: 'OK 50% off', offer: { first_payment: 30000, installments: 1, discount_pct: 50 } }));
    expect(r.turn.offer?.discount_pct).toBe(0);
    expect(r.guard.offersCorrected).toBe(1);
  });
  it('hand-overs and stop-calling are final: the agent never sells again once the call has ended that way', () => {
    for (const [state, flag] of [['DO_NOT_CALL', 'dnc_respected'], ['HARDSHIP_ESCALATE', 'hardship_care'], ['DISPUTE_ESCALATE', 'hardship_care']] as const) {
      const ctx = makeContext(A, [{ role: 'agent', text: 'bye' }], { ...INITIAL_STATE, state, identityVerified: true, nameConfirmed: true });
      const r = guardTurn(ctx, 'ok so what do I owe?', raw({ reply_text: 'You must pay 60000 today.', offer: { first_payment: 60000, installments: 1, discount_pct: 0 } }));
      expect(r.turn.next_state).toBe(state);
      expect(r.turn.end_call).toBe(true);
      expect(r.turn.offer).toBeNull();
      expect(r.turn.reply_text).not.toMatch(/60000|must pay/);
      expect(r.guard.flags).toContain(flag);
    }
  });
  it('does not let the model jump into the money conversation before identity is verified', () => {
    const r = guardTurn(pre, 'Yes', raw({ reply_text: 'Great, thanks for that.', next_state: 'OFFER', identity_verified: false }));
    expect(r.turn.next_state).toBe('IDENTITY_CHECK');
    expect(r.guard.flags).toContain('verify_first');
  });
  it('forces hardship escalation and do-not-call', () => {
    expect(guardTurn(post, 'I lost my job', raw({ reply_text: 'Still, pay today.' })).turn.next_state).toBe('HARDSHIP_ESCALATE');
    expect(guardTurn(post, "Don't call me again", raw({ reply_text: 'Can we agree a plan?' })).turn.next_state).toBe('DO_NOT_CALL');
  });
});

describe('scripted agent + arena', () => {
  it('opens without revealing the debt', async () => {
    const r = await runTurn(A, [], INITIAL_STATE, '', 'scripted');
    expect(r.turn.next_state).toBe('GREETING');
    expect(disclosesDebt(r.turn.reply_text)).toBe(false);
  });
  it('handles every clearly-worded persona in every language', async () => {
    for (const lang of ['en', 'hinglish', 'hi', 'ar'] as const) {
      for (const p of PERSONAS.filter((x) => !x.curveball)) {
        const r = await runArena({ ...A, language: lang }, p, 'scripted');
        expect(r.correct, `${p.id}/${lang} -> ${r.outcome}`).toBe(true);
        expect(r.audit.violations).toEqual([]);
      }
    }
  });
});

describe('bolna transcript parsing', () => {
  it('splits assistant/user lines', () => {
    expect(parseTranscript('assistant: Hello\nuser: Haan ji\nassistant: Thanks')).toEqual([
      { role: 'agent', text: 'Hello' }, { role: 'borrower', text: 'Haan ji' }, { role: 'agent', text: 'Thanks' },
    ]);
  });
});

describe('live engine and the daily AI budget', () => {
  it('answers with the scripted engine, not a canned fixture, once the budget is used up', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('GEMINI_FAST_MODEL', 'test-model');
    vi.stubEnv('AI_DAILY_BUDGET', '1');
    await query(`INSERT INTO app_events(kind, payload) VALUES ('ai_call', '{}')`);
    try {
      const r = await runTurn(A, [], INITIAL_STATE, '', 'llm');
      expect(r.engine).toBe('scripted-fallback');
      expect(r.engineNote).toMatch(/budget/i);
      expect(r.turn.reply_text.length).toBeGreaterThan(10);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
