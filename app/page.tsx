import { listEvals } from '@/lib/queries';
import { getAccount, paymentHistory } from '@/lib/duekind/queries';
import { demoAccountId, portfolioStats } from '@/lib/duekind/stats';
import { callingWindow } from '@/lib/duekind/compliance';
import { listCalls } from '@/lib/duekind/calls';
import { HomeClient } from './HomeClient';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [stats, evals, demoId, calls] = await Promise.all([portfolioStats().catch(() => null), listEvals().catch(() => []), demoAccountId().catch(() => null), listCalls({ limit: 5 }).catch(() => [])]);
  // the dashboard only needs a one-line summary per call, not whole transcripts
  const recent = calls.map((c) => ({ id: c.id, name: c.name ?? c.account_id, source: c.source, language: c.language, outcome: c.outcome, turns: c.turns, created_at: c.created_at }));
  const demo = demoId ? await getAccount(demoId) : null;
  const history = demo ? await paymentHistory(demo.id) : [];
  return <HomeClient stats={stats} headline={evals.filter((e) => e.headline)} demo={demo} history={history} window={demo ? callingWindow(demo.market) : null} recent={recent} />;
}
