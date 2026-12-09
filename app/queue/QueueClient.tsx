'use client';
import { useState } from 'react';
import Link from 'next/link';
import { CBadge, CButton, CCard, CCardBody } from '@coreui/react';
import { DataTable, type Column } from '@/components/DataTable';
import { Explain } from '@/components/ExplainTooltip';
import { StatusPill, riskTone } from '@/components/StatusPill';
import { WhyPanel } from '@/components/WhyPanel';
import { money } from '@/lib/duekind/text';
import { PageHeader } from '@/components/PageHeader';

export interface QueueRow {
  rank: number; id: string; name: string; market: 'IN' | 'AE'; language: string; product: string; currency: 'INR' | 'AED'; amount_due: number; amount_due_inr: number;
  months_behind: number; dpd_bucket: string; strategy: string; risk_score: number; priority_score: number; expected_recovery: number; drivers: string[]; human_review: number;
}
const FLAG = { IN: '🇮🇳', AE: '🇦🇪' };
const LANG: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ar: 'Arabic' };

export function QueueClient({ rows, total }: { rows: QueueRow[]; total: number }) {
  const [why, setWhy] = useState<QueueRow | null>(null);
  const columns: Column<QueueRow>[] = [
    { key: 'rank', header: '#', align: 'end' },
    { key: 'name', header: 'Borrower', render: (r) => <span>{FLAG[r.market]} {r.name}<div className="small text-body-secondary">{r.product} · {LANG[r.language]}</div></span> },
    { key: 'amount_due_inr', header: 'Overdue', align: 'end', render: (r) => money(r.amount_due, r.currency, 'en') },
    { key: 'months_behind', header: 'Behind', hint: <Explain term="dpd" iconOnly />, align: 'center', render: (r) => r.dpd_bucket },
    { key: 'strategy', header: 'Strategy', hint: <Explain term="strategy" iconOnly />, render: (r) => <CBadge color={r.strategy === 'Hardship check' ? 'warning' : r.strategy === 'Partial settlement' ? 'info' : r.strategy === 'Payment plan' ? 'primary' : 'success'}>{r.strategy}</CBadge> },
    { key: 'risk_score', header: 'Risk', hint: <Explain term="risk score" iconOnly />, align: 'center', render: (r) => <StatusPill tone={riskTone(r.risk_score)}>{r.risk_score.toFixed(0)}</StatusPill> },
    { key: 'priority_score', header: 'Priority', hint: <Explain term="priority" iconOnly />, align: 'end', render: (r) => r.priority_score.toFixed(0) },
    { key: 'act', header: '', sortable: false, value: () => '', render: (r) => (
      <span className="d-flex gap-1 justify-content-end">
        <CButton size="sm" color="secondary" variant="outline" onClick={() => setWhy(r)}>Why?</CButton>
        <Link className="btn btn-sm btn-primary" href={`/call/${r.id}`}>📞 Call</Link>
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader eyebrow="Step 1 · Who to call first" title={<>Today’s call queue</>}>Everyone who is overdue right now, ranked so the first calls reach the most recoverable money. Showing the top {rows.length} of {total.toLocaleString('en-IN')}. Click <b>📞 Call</b> to play the borrower.</PageHeader>
      <CCard><CCardBody>
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} pageSize={15} filter={{ label: 'strategies', value: (r) => r.strategy }} defaultSort={{ key: 'rank', dir: 'asc' }} />
      </CCardBody></CCard>
      <WhyPanel open={!!why} onClose={() => setWhy(null)} title={why?.name ?? ''} value={why ? `Priority ${why.priority_score.toFixed(0)} · risk ${why.risk_score.toFixed(0)}` : undefined} drivers={why?.drivers ?? []}
        basedOn={why ? [`${money(why.amount_due, why.currency, 'en')} overdue`, `expected recovery ${money(why.expected_recovery, why.currency, 'en')}`, why.dpd_bucket] : []} />
    </>
  );
}
