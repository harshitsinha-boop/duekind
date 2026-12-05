import { listCalls } from '@/lib/duekind/calls';
import { CallsClient } from './CallsClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Call recordings' };

export default async function CallsPage() {
  const calls = await listCalls({ limit: 300 }).catch(() => []);
  return <CallsClient calls={calls} />;
}
