import { getCall, listCalls, type CallRow } from '@/lib/duekind/calls';
import { CallsClient } from './CallsClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Call recordings' };

export default async function CallsPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { open } = await searchParams;
  const calls: CallRow[] = await listCalls({ limit: 300 }).catch(() => [] as CallRow[]);
  // A link from an alert can point at a call older than the list shows: fetch it so it still opens.
  if (open && !calls.some((c) => c.id === open)) {
    const one = await getCall(open).catch(() => null);
    if (one) calls.unshift(one);
  }
  return <CallsClient calls={calls} openId={open ?? null} />;
}
