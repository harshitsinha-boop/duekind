'use client';
import { useEffect, useMemo, useState } from 'react';
import { CBadge, CButton, CButtonGroup, CCard, CCardBody, CCol, CRow } from '@coreui/react';
import type { CallRow } from '@/lib/duekind/calls';
import { ComplianceChecklist } from '@/components/duekind/ComplianceChecklist';
import { WhatsAppBubble } from '@/components/duekind/WhatsAppBubble';
import { AlertStatus, WhatsAppStatus } from '@/components/duekind/DeliveryStatus';
import { PageHeader } from '@/components/PageHeader';

const OUT: Record<string, string> = { promise: 'Promise to pay', callback: 'Callback', hardship: 'Human hand-off', dispute: 'Dispute logged', wrong_person: 'Polite exit', dnc: 'Do-not-call', no_resolution: 'No agreement' };
const SRC: Record<string, string> = { bolna: '📞 Phone (Bolna)', live: '🖥️ Browser demo', arena: '🎭 Arena' };

/** `openId` comes from /calls?open=<call id>, the link in a supervisor alert: that call starts open and scrolled into view. */
export function CallsClient({ calls, openId }: { calls: CallRow[]; openId?: string | null }) {
  const linked = openId ? calls.find((c) => c.id === openId) : undefined;
  const [src, setSrc] = useState<'all' | 'bolna' | 'live' | 'arena'>(linked?.source === 'arena' ? 'arena' : 'all');
  const [open, setOpen] = useState<string | null>(linked?.id ?? null);
  useEffect(() => { if (linked) document.getElementById(`call-${linked.id}`)?.scrollIntoView({ block: 'start' }); }, [linked]);
  const rows = useMemo(() => calls.filter((c) => src === 'all' ? c.source !== 'arena' : c.source === src), [calls, src]);
  return (
    <>
      <PageHeader eyebrow="Call history" title={<>Call recordings</>}>Every finished call: phone calls placed through Bolna (with audio), calls people made on this site, and arena runs. Open one to read the transcript, the guard’s notes and the WhatsApp follow-up.</PageHeader>
      <CButtonGroup size="sm" className="mb-3">
        {(['all', 'bolna', 'live', 'arena'] as const).map((s) => <CButton key={s} color="primary" variant={src === s ? undefined : 'outline'} onClick={() => setSrc(s)}>{s === 'all' ? 'Phone + browser' : SRC[s]}</CButton>)}
      </CButtonGroup>
      {rows.length === 0 && <CCard><CCardBody>No calls here yet. Start one from the <a href="/queue">call queue</a>.</CCardBody></CCard>}
      {rows.map((c) => (
        <CCard key={c.id} id={`call-${c.id}`} className="mb-2" style={{ scrollMarginTop: '5rem' }}>
          <CCardBody className="py-2">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div>
                <b>{c.name ?? c.account_id}</b> <span className="small text-body-secondary">· {SRC[c.source]} · {c.language} · {c.agent_kind === 'llm' ? '✨ AI' : c.agent_kind === 'scripted' ? '📜 script' : 'Bolna'}{c.persona ? ` · ${c.persona}` : ''} · {new Date(c.created_at).toLocaleString()}</span>
                <div className="small">{c.summary ?? c.status}</div>
              </div>
              <div className="d-flex gap-2 align-items-center">
                {c.outcome && <CBadge color={c.outcome === 'promise' ? 'success' : 'info'}>{OUT[c.outcome]}</CBadge>}
                <WhatsAppStatus status={c.whatsapp_status} error={c.whatsapp_error} />
                <AlertStatus status={c.escalation_status} error={c.escalation_error} />
                {c.blocked_replies + c.offers_corrected > 0 && <CBadge color="warning">🛡️ {c.blocked_replies + c.offers_corrected} fixed</CBadge>}
                <CButton size="sm" color="secondary" variant="outline" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>{open === c.id ? 'Close' : 'Open'}</CButton>
              </div>
            </div>
            {open === c.id && (
              <CRow className="g-3 mt-1">
                <CCol md={7}>
                  {c.recording_url && <audio controls src={c.recording_url} className="w-100 mb-2" />}
                  <div className="transcript">{c.transcript.map((t, i) => <div key={i} className={`bubble ${t.role}`}><div className="who">{t.role === 'agent' ? 'Asha' : 'Borrower'}</div>{t.text}{t.guard && <div className="guard-note">🛡️ {t.guard.join(' · ')}</div>}</div>)}</div>
                </CCol>
                <CCol md={5}>
                  {c.next_action && <p className="small"><b>Next step:</b> {c.next_action}</p>}
                  {c.escalation_status && <p className="small"><AlertStatus status={c.escalation_status} error={c.escalation_error} /> <span className="text-body-secondary">account id, first name, reason and strategy only, no amounts or phone numbers</span></p>}
                  <ComplianceChecklist flags={c.compliance_flags} violations={c.source === 'bolna' ? c.compliance_flags : []} />
                  {c.whatsapp && <div className="mt-2"><WhatsAppBubble text={c.whatsapp} rtl={c.language === 'ar'} status={c.whatsapp_status} error={c.whatsapp_error} callId={c.outcome === 'promise' && c.source !== 'arena' ? c.id : undefined} /></div>}
                  {c.cost_usd !== null && <p className="small mt-2">Call cost reported by Bolna: {c.cost_usd}</p>}
                </CCol>
              </CRow>
            )}
          </CCardBody>
        </CCard>
      ))}
    </>
  );
}
