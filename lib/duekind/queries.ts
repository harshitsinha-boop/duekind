import { query } from '@/lib/db';
import type { AccountRow } from './types';

const NUM = ['verify_year', 'credit_limit', 'amount_due', 'amount_due_inr', 'months_behind', 'human_review', 'offer_min_first_payment', 'offer_max_installments', 'offer_max_discount_pct', 'risk_score', 'p_pay', 'expected_recovery', 'months_late_6m', 'utilisation', 'zero_pay_months_3m', 'defaulted_next_month', 'priority_score'] as const;

export function toAccount(r: any): AccountRow {
  const o = { ...r };
  for (const k of NUM) o[k] = Number(r[k]);
  return o as AccountRow;
}

export async function listAccounts(limit = 10000): Promise<AccountRow[]> {
  const rows = await query<any>('SELECT * FROM accounts ORDER BY priority_score DESC, expected_recovery DESC LIMIT $1', [limit]);
  return rows.map(toAccount);
}

export async function getAccount(id: string): Promise<AccountRow | null> {
  const [r] = await query<any>('SELECT * FROM accounts WHERE id = $1', [id]);
  return r ? toAccount(r) : null;
}

export async function paymentHistory(id: string) {
  const rows = await query<any>('SELECT months_ago, status, bill, paid FROM payment_history WHERE account_id = $1 ORDER BY months_ago DESC', [id]);
  return rows.map((r) => ({ months_ago: Number(r.months_ago), status: Number(r.status), bill: Number(r.bill), paid: Number(r.paid) }));
}

export async function modelMetrics(): Promise<Record<string, { value: number; detail: string }>> {
  const rows = await query<any>('SELECT * FROM model_metrics');
  return Object.fromEntries(rows.map((r) => [r.metric, { value: Number(r.value), detail: r.detail }]));
}

/** A spread of accounts for the arena: one per language x strategy where possible. */
export async function arenaAccounts(n = 8): Promise<AccountRow[]> {
  const rows = await query<any>(
    `SELECT DISTINCT ON (language, strategy) * FROM accounts ORDER BY language, strategy, priority_score DESC`,
  );
  return rows.map(toAccount).slice(0, n);
}
