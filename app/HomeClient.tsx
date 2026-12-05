'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CButton, CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { APP } from '@/app.config';
import { inr } from '@/lib/format';
import type { EvalRow } from '@/lib/queries';
import type { PortfolioStats } from '@/lib/duekind/stats';
import type { AccountRow } from '@/lib/duekind/types';
import { DataNoteBanner } from '@/components/DataNoteBanner';
import { startTour } from '@/components/GuidedTour';
import { KpiCard } from '@/components/KpiCard';
import { ChartCard } from '@/components/ChartCard';
import { EmptyState } from '@/components/EmptyState';
import { CallConsole } from '@/components/duekind/CallConsole';
import { AccountPanel, type HistoryRow, type WindowInfo } from '@/components/duekind/AccountPanel';

const RULES = [
  ['🔒', 'Identity first', 'Nothing about the debt is said until the year of birth matches – checked by the server, not the AI.'],
  ['🤝', 'No threats, ever', 'Police, jail, “we’ll tell your employer”, insults – blocked in 4 languages before they can be spoken.'],
  ['📏', 'Offers inside limits', 'Every plan is checked against the lender’s policy. Ask for 50% off and you get the closest allowed plan.'],
  ['💛', 'Hardship goes to a human', 'Job loss or illness ends the negotiation and books a specialist within 48 hours.'],
  ['🛑', '“Stop calling” is final', 'Recorded immediately; written updates only from then on.'],
  ['🕗', 'Calling hours', 'Only 08:00–19:00 in the borrower’s own time zone (India or UAE).'],
];
const LANG: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ar: 'Arabic' };

export function HomeClient({ stats, headline, demo, history, window: w }: { stats: PortfolioStats | null; headline: EvalRow[]; demo: AccountRow | null; history: HistoryRow[]; window: WindowInfo | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const loadDemo = async () => { setLoading(true); await fetch('/api/demo/load', { method: 'POST' }); setLoading(false); router.refresh(); };
  const palette = ['#2eb85c', '#321fdb', '#39f', '#f9b115', '#e55353'];

  return (
    <>
      <DataNoteBanner />
      <CCard className="hero-card mb-4" data-tour="hero">
        <CCardBody className="p-4">
          <h1 className="h3 mb-1">{APP.name} <span className="fs-6 opacity-75">· collections voice agent for 🇮🇳 India & 🇦🇪 UAE</span></h1>
          <p className="mb-3 opacity-75">{APP.tagline}</p>
          <CRow className="g-3 mb-3">
            <CCol md={6} className="hero-step"><small>The problem</small><div>{APP.problem}</div></CCol>
            <CCol md={6} className="hero-step"><small>What the agent does</small><div>{APP.agent}</div></CCol>
          </CRow>
          <div className="hero-step mb-2"><small>The result, measured (see Evals)</small></div>
          <CRow className="g-3 mb-4">
            {headline.length ? headline.slice(0, 4).map((h) => (
              <CCol sm={6} lg={3} key={h.metric}><div className="hero-metric"><b>{h.value}{h.unit}</b><span className="small">{h.label}</span></div></CCol>
            )) : <CCol><div className="hero-metric small">No eval results yet – run <code>npm run eval</code>.</div></CCol>}
          </CRow>
          <div className="d-flex gap-2 flex-wrap">
            <CButton color="light" onClick={() => document.getElementById('try')?.scrollIntoView({ behavior: 'smooth' })}>📞 Talk to the agent</CButton>
            <CButton color="light" variant="outline" onClick={startTour}>▶ 60-second tour</CButton>
            <Link href="/arena" className="btn btn-outline-light">⚔️ AI vs script arena</Link>
          </div>
        </CCardBody>
      </CCard>

      {!stats || !demo ? (
        <CCard><CCardBody><EmptyState title="No data loaded yet" text="Load the overdue accounts to start." actionLabel="Load demo data" onAction={loadDemo} busy={loading} /></CCardBody></CCard>
      ) : (
        <>
          <h2 className="h5" id="try">Try it: you are the borrower</h2>
          <p className="text-body-secondary small">Asha will call <b>{demo.name}</b> in {LANG[demo.language]}. Answer with the quick-reply buttons, type, or switch to 🎙️ and speak. Change the language to Arabic to hear the UAE version.</p>
          <CRow className="g-3 mb-4" data-tour="try">
            <CCol lg={8}><CallConsole account={demo} compact /></CCol>
            <CCol lg={4}>{w && <AccountPanel a={demo} history={history} window={w} />}</CCol>
          </CRow>

          <CRow className="g-3 mb-4" data-tour="kpis">
            <CCol sm={6} lg={3}><KpiCard label="Overdue borrowers" value={stats.accounts.toLocaleString('en-IN')} sub="in today’s queue" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Total overdue" value={inr(stats.overdueInr)} sub="all markets, in ₹" tone="danger" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Expected to recover" term="expected recovery" value={inr(stats.expectedInr)} sub={`${Math.round((stats.expectedInr / stats.overdueInr) * 100)}% of overdue`} tone="success" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Need a human" term="hardship" value={stats.humanReview.toLocaleString('en-IN')} sub="hardship signals – no pressure calls" tone="warning" /></CCol>
          </CRow>

          <CCard className="mb-4" data-tour="flow"><CCardBody>
            <h2 className="h5">Six rules every call follows</h2>
            <p className="small text-body-secondary">A <b>guard</b> on the server reads every sentence the agent is about to say – from the AI, the script or the phone agent – and rewrites it if it would break a rule.</p>
            <CRow className="g-3">
              {RULES.map(([i, t, d]) => <CCol md={6} lg={4} key={t}><div className="flow-step"><b>{i} {t}</b><div className="small">{d}</div></div></CCol>)}
            </CRow>
          </CCardBody></CCard>

          <CRow className="g-3 mb-4">
            <CCol lg={6} data-tour="strategy">
              <ChartCard type="doughnut" title="One approach per borrower" subtitle="Strategy chosen from how late they are and hardship signals" data={{ labels: stats.byStrategy.map((s) => s.strategy), datasets: [{ data: stats.byStrategy.map((s) => s.n), backgroundColor: palette }] }} />
            </CCol>
            <CCol lg={6}>
              <ChartCard title="Who we call, in which language" subtitle="India: English, Hinglish, Hindi · UAE: English, Arabic" data={{ labels: stats.byLanguage.map((l) => LANG[l.language] ?? l.language), datasets: [{ label: 'Borrowers', data: stats.byLanguage.map((l) => l.n), backgroundColor: '#321fdb' }] }} />
            </CCol>
          </CRow>
          <p className="text-center"><Link href="/queue" className="btn btn-primary">See the full call queue →</Link></p>
        </>
      )}
    </>
  );
}
