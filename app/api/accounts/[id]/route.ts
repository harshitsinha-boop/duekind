import { NextResponse } from 'next/server';
import { callingWindow } from '@/lib/duekind/compliance';
import { paymentHistory, getAccount } from '@/lib/duekind/queries';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const account = await getAccount(id);
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ account, history: await paymentHistory(id), window: callingWindow(account.market) });
}
