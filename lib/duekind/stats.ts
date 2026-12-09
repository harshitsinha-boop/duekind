import { query } from '@/lib/db';

export interface PortfolioStats {
  accounts: number; overdueInr: number; expectedInr: number; humanReview: number;
  byStrategy: { strategy: string; n: number; due: number }[];
  byBucket: { bucket: string; n: number }[];
  byMarket: { market: string; n: number; due: number }[];
  byLanguage: { language: string; n: number }[];
}

export async function portfolioStats(): Promise<PortfolioStats | null> {
  const [t] = await query<any>(`SELECT count(*) n, coalesce(sum(amount_due_inr),0) due, coalesce(sum(expected_recovery * (amount_due_inr / NULLIF(amount_due,0))),0) exp, count(*) FILTER (WHERE human_review = 1) hr FROM accounts`);
  if (!Number(t?.n)) return null;
  const byStrategy = await query<any>(`SELECT strategy, count(*) n, sum(amount_due_inr) due FROM accounts GROUP BY strategy ORDER BY 2 DESC`);
  const byBucket = await query<any>(`SELECT dpd_bucket bucket, count(*) n FROM accounts GROUP BY 1 ORDER BY 1`);
  const byMarket = await query<any>(`SELECT market, count(*) n, sum(amount_due_inr) due FROM accounts GROUP BY 1 ORDER BY 2 DESC`);
  const byLanguage = await query<any>(`SELECT language, count(*) n FROM accounts GROUP BY 1 ORDER BY 2 DESC`);
  return {
    accounts: Number(t.n), overdueInr: Number(t.due), expectedInr: Number(t.exp), humanReview: Number(t.hr),
    byStrategy: byStrategy.map((r) => ({ strategy: r.strategy, n: Number(r.n), due: Number(r.due) })),
    byBucket: byBucket.map((r) => ({ bucket: r.bucket, n: Number(r.n) })),
    byMarket: byMarket.map((r) => ({ market: r.market, n: Number(r.n), due: Number(r.due) })),
    byLanguage: byLanguage.map((r) => ({ language: r.language, n: Number(r.n) })),
  };
}

/** A good first account for the home-page demo: an English-speaking payment-plan account near the top of the queue (the demo is in English; the language picker still offers the others). */
export async function demoAccountId(): Promise<string | null> {
  const [en] = await query<any>(`SELECT id FROM accounts WHERE market = 'IN' AND language = 'en' AND strategy = 'Payment plan' AND amount_due_inr BETWEEN 20000 AND 400000 ORDER BY priority_score DESC LIMIT 1`);
  if (en) return en.id;
  const [r] = await query<any>(`SELECT id FROM accounts WHERE market = 'IN' AND strategy = 'Payment plan' AND amount_due_inr BETWEEN 20000 AND 400000 ORDER BY priority_score DESC LIMIT 1`);
  if (r) return r.id;
  const [x] = await query<any>(`SELECT id FROM accounts ORDER BY priority_score DESC LIMIT 1`);
  return x?.id ?? null;
}
