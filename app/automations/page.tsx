import { JOBS, lastRuns } from '@/lib/jobs';
import { listOutbox } from '@/lib/integrations/outbox';
import { anyMessagingLive } from '@/lib/integrations/env';
import { latestBrief } from '@/lib/duekind/brief-job';
import { AutomationsClient } from './AutomationsClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Automations' };

export default async function AutomationsPage() {
  const [runs, outbox, brief] = await Promise.all([lastRuns().catch(() => ({})), listOutbox(50).catch(() => []), latestBrief().catch(() => null)]);
  const jobs = JOBS.map((j) => ({ id: j.id, title: j.title, description: j.description, scheduleHuman: j.scheduleHuman, cron: j.cron }));
  return <AutomationsClient jobs={jobs} runs={runs} outbox={outbox} brief={brief} liveSending={anyMessagingLive()} />;
}
