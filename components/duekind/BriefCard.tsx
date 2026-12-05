'use client';
import { CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { AiDraftCard } from '@/components/AiDraftCard';
import { Explain } from '@/components/ExplainTooltip';
import { KpiCard } from '@/components/KpiCard';
import { StatusPill, type Tone } from '@/components/StatusPill';
import type { StoredBrief } from '@/lib/duekind/brief';
import { coverage, plural, promisedText } from '@/lib/duekind/brief-format';
import type { Channel, SendStatus } from '@/lib/integrations/types';

const CHANNEL: Record<Channel, string> = { slack: 'Slack', telegram: 'Telegram', email: 'Email', whatsapp: 'WhatsApp' };
const TONE: Record<SendStatus, Tone> = { sent: 'good', mocked: 'neutral', failed: 'bad' };
const MARK: Record<SendStatus, string> = { sent: '● sent', mocked: '○ mocked', failed: '✕ failed' };

/** Fixed zone and locale, so the server and the browser print the same time. */
const when = (iso: string) => `${new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} IST`;

/** The latest daily brief, as the team receives it: four numbers, the top objections, and the AI note with its sources. */
export function BriefCard({ brief: b }: { brief: StoredBrief }) {
  const split = [b.calls.live ? `${b.calls.live} browser demo` : '', b.calls.bolna ? `${b.calls.bolna} phone` : '', b.calls.notConnected ? `${b.calls.notConnected} never connected` : ''].filter(Boolean).join(' · ');
  const g = b.guard;
  return (
    <CCard className="mb-4" aria-label="Latest daily brief"><CCardBody>
      <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
        <div>
          <h2 className="h5 mb-0">Latest daily brief · {coverage(b)}</h2>
          <div className="small text-body-secondary" suppressHydrationWarning>{b.trigger === 'cron' ? 'Scheduled run' : 'Manual run'} · built {when(b.generatedAt)} · totals only: no names, no phone numbers</div>
        </div>
        <div className="d-flex gap-2 flex-wrap">
          {b.sent.map((s) => <StatusPill key={`${s.channel}-${s.targetLabel}`} tone={TONE[s.status]}>{CHANNEL[s.channel]} · {s.targetLabel} · {MARK[s.status]}</StatusPill>)}
        </div>
      </div>
      {b.note && <div className="alert alert-info py-2 small mt-3 mb-0" role="note">{b.note}</div>}

      {b.calls.total === 0 ? (
        <p className="mt-3 mb-0">No calls were logged on {coverage(b)}. Place one from the <a href="/queue">call queue</a>, then press Run now again.</p>
      ) : (
        <>
          <CRow className="g-3 mt-0 mb-1">
            <CCol sm={6} lg={3}><KpiCard label="Calls" value={b.calls.total} sub={split} /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Promises to pay" term="promise to pay" value={b.promises.count} tone="success" sub={b.promises.count ? `${Math.round((b.promises.rate ?? 0) * 100)}% of calls · ${promisedText(b.promises)}` : 'none yet'} /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Handed to a human" term="escalation" value={b.escalations.total} tone="warning" sub={`hardship ${b.escalations.hardship} · dispute ${b.escalations.dispute} · do-not-call ${b.escalations.dnc}`} /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Guard stepped in" term="guard" value={g.interventions} tone="info" sub={g.interventions ? `in ${plural(g.calls, 'call')}: ${plural(g.rewritten, 'reply', 'replies')} rewritten, ${plural(g.offersCorrected, 'offer')} corrected` : 'nothing needed fixing'} /></CCol>
          </CRow>
          <p className="small text-body-secondary mb-3">Promised amounts are first payments{b.promises.fx ? `. AED is converted at the day’s rate: ${b.promises.fx}` : ''}.</p>
          <CRow className="g-3">
            <CCol md={5}>
              <CCard className="h-100"><CCardBody>
                <div className="fw-semibold mb-2"><Explain term="objection">Top objections</Explain></div>
                {b.objections.length ? (
                  <ol className="ps-3 mb-2">{b.objections.map((o) => <li key={o.id}>{o.label} <span className="text-body-secondary">· {plural(o.calls, 'call')}</span></li>)}</ol>
                ) : <p className="text-body-secondary">None detected.</p>}
                <div className="small text-body-secondary">Read from what borrowers said, by keyword matching in English, Hinglish, Hindi and Arabic: a guide, not a verdict.</div>
              </CCardBody></CCard>
            </CCol>
            <CCol md={7}>
              <AiDraftCard
                title="What to change tomorrow"
                body={b.advice.text ?? undefined}
                basedOn={[`${plural(b.calls.total, 'call')} on ${coverage(b)}`, 'promise, escalation and objection counts', 'guard fixes']}
                meta={{ mode: b.advice.mode, model: b.advice.model, latencyMs: b.advice.latencyMs ?? 0, note: b.advice.note }}
                emptyHint={b.advice.note ?? 'No AI note for this brief.'}
              />
            </CCol>
          </CRow>
        </>
      )}
    </CCardBody></CCard>
  );
}
export default BriefCard;
