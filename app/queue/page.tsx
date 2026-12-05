import { listAccounts } from '@/lib/duekind/queries';
import { portfolioStats } from '@/lib/duekind/stats';
import { QueueClient, type QueueRow } from './QueueClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Today’s call queue' };

export default async function QueuePage() {
  const [rows, stats] = await Promise.all([listAccounts(600).catch(() => []), portfolioStats().catch(() => null)]);
  const slim: QueueRow[] = rows.map((a, i) => ({
    rank: i + 1, id: a.id, name: a.name, market: a.market, language: a.language, product: a.product, currency: a.currency, amount_due: a.amount_due,
    amount_due_inr: a.amount_due_inr, months_behind: a.months_behind, dpd_bucket: a.dpd_bucket, strategy: a.strategy, risk_score: a.risk_score,
    priority_score: a.priority_score, expected_recovery: a.expected_recovery, drivers: [a.driver_1, a.driver_2, a.driver_3], human_review: a.human_review,
  }));
  return <QueueClient rows={slim} total={stats?.accounts ?? rows.length} />;
}
