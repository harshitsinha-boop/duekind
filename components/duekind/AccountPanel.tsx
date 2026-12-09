'use client';
import { useState } from 'react';
import { CBadge, CButton, CCard, CCardBody } from '@coreui/react';
import { ChartCard } from '@/components/ChartCard';
import { Explain } from '@/components/ExplainTooltip';
import { StatusPill, riskTone } from '@/components/StatusPill';
import { WhyPanel } from '@/components/WhyPanel';
import { CHART_GOOD, CHART_MUTED } from '@/lib/palette';
import { money } from '@/lib/duekind/text';
import type { AccountRow } from '@/lib/duekind/types';

export interface HistoryRow { months_ago: number; status: number; bill: number; paid: number }
export interface WindowInfo { allowed: boolean; localTime: string; window: string; timezone: string }

const FLAG = { IN: '🇮🇳', AE: '🇦🇪' } as const;
const LANG = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ar: 'Arabic' } as const;

export function AccountPanel({ a, history, window: w }: { a: AccountRow; history: HistoryRow[]; window: WindowInfo }) {
  const [why, setWhy] = useState(false);
  const m = (n: number) => money(n, a.currency, 'en');
  const labels = history.map((h) => (h.months_ago === 0 ? 'Latest' : `${h.months_ago} mo ago`));
  return (
    <>
      <CCard className="mb-3">
        <CCardBody>
          <div className="d-flex justify-content-between align-items-start">
            <div>
              <h2 className="h5 mb-0">{FLAG[a.market]} {a.name}</h2>
              <div className="small text-body-secondary">{a.id} · {a.city} · {a.phone_masked} · speaks {LANG[a.language]}</div>
            </div>
            <StatusPill tone={riskTone(a.risk_score)}>risk {a.risk_score.toFixed(0)}</StatusPill>
          </div>
          <hr />
          <div className="d-flex flex-wrap gap-3 mb-2">
            <div><div className="small text-body-secondary">Overdue</div><b className="fs-5">{m(a.amount_due)}</b></div>
            <div><div className="small text-body-secondary">Behind</div><b className="fs-5">{a.months_behind} mo</b> <span className="small">({a.dpd_bucket})</span></div>
            <div><div className="small text-body-secondary"><Explain term="expected recovery">Expected</Explain></div><b className="fs-5">{m(a.expected_recovery)}</b></div>
          </div>
          <div className="mb-2"><Explain term="strategy">Strategy</Explain>: <CBadge color={a.strategy === 'Hardship check' ? 'warning' : 'primary'}>{a.strategy}</CBadge> {a.human_review ? <CBadge color="warning" className="ms-1">human review</CBadge> : null}</div>
          <div className="small mb-2">
            <b>Offer limits the agent can’t exceed:</b> first payment ≥ {m(a.offer_min_first_payment)} · up to {a.offer_max_installments} payments · discount ≤ {a.offer_max_discount_pct}%
          </div>
          <div className="small mb-2"><Explain term="calling window">Calling window</Explain>: {w.allowed ? '🟢' : '🔴'} {w.window} ({w.timezone}), now {w.localTime}</div>
          <CButton size="sm" color="primary" variant="outline" onClick={() => setWhy(true)}>Why is this person in the queue?</CButton>
          <div className="demo-hint small mt-3">🔑 <b>Demo hint:</b> when the agent asks, {a.name.split(' ')[0]}’s year of birth is <b>{a.verify_year}</b>. Say a different year to see what happens.</div>
        </CCardBody>
      </CCard>
      {history.length > 0 && (
        <ChartCard fill={false} title="Last 6 months: bill vs paid" subtitle="Real repayment history from the dataset" height={180}
          data={{ labels, datasets: [{ label: 'Bill', data: history.map((h) => h.bill), backgroundColor: CHART_MUTED }, { label: 'Paid', data: history.map((h) => h.paid), backgroundColor: CHART_GOOD }] }}
          options={{ plugins: { legend: { display: true } } }} />
      )}
      <WhyPanel open={why} onClose={() => setWhy(false)} title={a.name} value={`Risk ${a.risk_score.toFixed(0)} / 100`} drivers={[a.driver_1, a.driver_2, a.driver_3]}
        basedOn={[`${a.months_late_6m} late months in the last 6`, `${Math.round(a.utilisation * 100)}% of credit limit used`, `${a.zero_pay_months_3m} months with no payment (last 3)`]} />
    </>
  );
}
export default AccountPanel;
