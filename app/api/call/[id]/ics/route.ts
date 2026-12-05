import { NextResponse } from 'next/server';
import { getCall } from '@/lib/duekind/calls';
import { getAccount } from '@/lib/duekind/queries';
import { methodLabel, money, prettyDate } from '@/lib/duekind/text';
import { LENDER } from '@/lib/duekind/types';
import { buildIcs } from '@/lib/integrations/ics';

export const dynamic = 'force-dynamic';

/** Neither market observes daylight saving, so a fixed offset is right all year. */
const OFFSET = { IN: '+05:30', AE: '+04:00' } as const;

/** "Add to calendar" for a promised payment: a 15-minute reminder at 10:00 local time on the promised date. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const call = await getCall(id);
  const account = call ? await getAccount(call.account_id) : null;
  const date = call?.promise_date ?? '';
  const start = new Date(`${date}T10:00:00${account ? OFFSET[account.market] : ''}`);
  if (!call || !account || call.source === 'arena' || call.outcome !== 'promise' || !call.promise_amount || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(start.getTime())) {
    return NextResponse.json({ error: 'No promise to pay on this call' }, { status: 404 });
  }
  const amount = money(call.promise_amount, account.currency, 'en');
  const ics = buildIcs({
    title: `Pay ${amount} to ${LENDER[account.market]}`,
    start,
    durationMin: 15,
    uid: `${call.id}@duekind`,
    description: `Promised on a call: ${amount} by ${prettyDate(date, 'en')}${call.promise_method ? ` via ${methodLabel(call.promise_method, 'en')}` : ''}. Pay securely: pay.kosh.example/${account.id.toLowerCase()}`,
  });
  return new NextResponse(ics, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': `attachment; filename="duekind-payment-${date}.ics"`,
      'cache-control': 'no-store',
    },
  });
}
