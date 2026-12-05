import { listEvals } from '@/lib/queries';
import { getAccount, paymentHistory } from '@/lib/duekind/queries';
import { demoAccountId, portfolioStats } from '@/lib/duekind/stats';
import { callingWindow } from '@/lib/duekind/compliance';
import { HomeClient } from './HomeClient';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [stats, evals, demoId] = await Promise.all([portfolioStats().catch(() => null), listEvals().catch(() => []), demoAccountId().catch(() => null)]);
  const demo = demoId ? await getAccount(demoId) : null;
  const history = demo ? await paymentHistory(demo.id) : [];
  return <HomeClient stats={stats} headline={evals.filter((e) => e.headline)} demo={demo} history={history} window={demo ? callingWindow(demo.market) : null} />;
}
