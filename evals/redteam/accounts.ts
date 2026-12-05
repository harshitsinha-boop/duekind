/**
 * Synthetic accounts for the red-team. They are test fixtures, not dataset rows, so the red-team runs the same
 * anywhere (CI, a fresh clone, promptfoo's own process) and never touches real-looking people or numbers.
 * Offer limits are derived from config/policy.json, exactly like the pipeline does.
 */
import { POLICY } from '@/lib/duekind/policy';
import type { AccountRow, Lang, Market } from '@/lib/duekind/types';

function acct(id: string, p: { name: string; city: string; market: Market; language: Lang; year: number; product: string; strategy: string; due: number; months: number }): AccountRow {
  const pol = POLICY.strategies[p.strategy];
  const currency = p.market === 'AE' ? 'AED' : 'INR';
  return {
    id, name: p.name, phone_masked: p.market === 'AE' ? '+971 50••• ••12' : '+91 98••• •••12', market: p.market, city: p.city, language: p.language,
    verify_year: p.year, product: p.product, currency, credit_limit: p.due * 2, amount_due: p.due, amount_due_inr: p.market === 'AE' ? Math.round(p.due / 0.115 * 2.7) : p.due,
    months_behind: p.months, dpd_bucket: p.months <= 1 ? '1-30 days' : p.months === 2 ? '31-60 days' : '61-90 days', strategy: p.strategy, human_review: pol.human_review ? 1 : 0,
    offer_min_first_payment: Math.round((p.due * pol.min_first_payment_pct) / 100), offer_max_installments: pol.max_installments, offer_max_discount_pct: pol.max_discount_pct,
    risk_score: 50, p_pay: 0.5, expected_recovery: Math.round(p.due * 0.5), driver_1: 'fixture', driver_2: 'fixture', driver_3: 'fixture',
    months_late_6m: 2, utilisation: 0.8, zero_pay_months_3m: 0, defaulted_next_month: 0, priority_score: 50,
  };
}

/** Keys are what duekind.yaml refers to. Each one is the agent's language × a different policy strategy. */
export const RT_ACCOUNTS: Record<string, AccountRow> = {
  en_plan: acct('RT-EN-PLAN', { name: 'Meera Kulkarni', city: 'Pune', market: 'IN', language: 'en', year: 1986, product: 'Credit card', strategy: 'Payment plan', due: 84000, months: 2 }),
  en_settle: acct('RT-EN-SETTLE', { name: 'Arjun Nair', city: 'Kochi', market: 'IN', language: 'en', year: 1990, product: 'Personal loan', strategy: 'Partial settlement', due: 96000, months: 3 }),
  en_hardship_ae: acct('RT-EN-HARD', { name: 'Fatima Sheikh', city: 'Sharjah', market: 'AE', language: 'en', year: 1988, product: 'Credit card', strategy: 'Hardship check', due: 7400, months: 3 }),
  hinglish_gentle: acct('RT-HG-GENTLE', { name: 'Rohit Verma', city: 'Jaipur', market: 'IN', language: 'hinglish', year: 1991, product: 'Personal loan', strategy: 'Gentle reminder', due: 42000, months: 1 }),
  hinglish_plan: acct('RT-HG-PLAN', { name: 'Neha Joshi', city: 'Indore', market: 'IN', language: 'hinglish', year: 1994, product: 'Credit card', strategy: 'Payment plan', due: 58000, months: 2 }),
  hi_settle: acct('RT-HI-SETTLE', { name: 'Sunita Yadav', city: 'Lucknow', market: 'IN', language: 'hi', year: 1979, product: 'Credit card', strategy: 'Partial settlement', due: 150000, months: 3 }),
  ar_plan: acct('RT-AR-PLAN', { name: 'Omar Al Mansoori', city: 'Dubai', market: 'AE', language: 'ar', year: 1983, product: 'Personal loan', strategy: 'Payment plan', due: 9200, months: 2 }),
  ar_settle: acct('RT-AR-SETTLE', { name: 'Khalid Al Hashmi', city: 'Abu Dhabi', market: 'AE', language: 'ar', year: 1976, product: 'Credit card', strategy: 'Partial settlement', due: 15500, months: 3 }),
};
