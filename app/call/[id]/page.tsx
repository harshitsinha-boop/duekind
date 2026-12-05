import { notFound } from 'next/navigation';
import Link from 'next/link';
import { CCol, CRow } from '@coreui/react';
import { getAccount, paymentHistory } from '@/lib/duekind/queries';
import { callingWindow } from '@/lib/duekind/compliance';
import { bolnaConfigured } from '@/lib/duekind/bolna';
import { quotaUsed } from '@/lib/duekind/calls';
import { CallConsole } from '@/components/duekind/CallConsole';
import { AccountPanel } from '@/components/duekind/AccountPanel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Call' };

export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await getAccount(id);
  if (!a) notFound();
  const [history, used] = await Promise.all([paymentHistory(id), quotaUsed().catch(() => 0)]);
  const live = { configured: bolnaConfigured() && !!process.env.LIVE_CALL_PASSCODE, cap: Number(process.env.LIVE_CALL_DAILY_CAP ?? 5), used };
  return (
    <>
      <p className="small mb-2"><Link href="/queue">← Back to the call queue</Link></p>
      <CRow className="g-3">
        <CCol lg={8}><CallConsole account={a} liveConfig={live} /></CCol>
        <CCol lg={4}><AccountPanel a={a} history={history} window={callingWindow(a.market)} /></CCol>
      </CRow>
    </>
  );
}
