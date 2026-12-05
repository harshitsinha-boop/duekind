import { NextResponse } from 'next/server';
import { listCalls } from '@/lib/duekind/calls';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const u = new URL(req.url);
  const source = u.searchParams.get('source') ?? undefined;
  return NextResponse.json({ calls: await listCalls({ source: source && /^(live|arena|bolna)$/.test(source) ? source : undefined, limit: 200 }) });
}
