'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { APP } from '@/app.config';
import { inr } from '@/lib/format';
import { CHART_COLORS, CHART_PRIMARY } from '@/lib/palette';
import type { EvalRow } from '@/lib/queries';
import type { PortfolioStats } from '@/lib/duekind/stats';
import type { AccountRow } from '@/lib/duekind/types';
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

  return (
    <>
      <section className="sh-hero sh-bleed" data-tour="hero" aria-labelledby="hero-title">
        <div className="sh-page">
          <div className="sh-hero-grid">
            <div className="sh-glass left"><div className="k">The problem</div><p>{APP.problem}</p></div>
            <div className="sh-hero-center center">
              <div className="sh-eyebrow">{APP.name} · collections voice agent for 🇮🇳 India &amp; 🇦🇪 UAE</div>
              <h1 id="hero-title" className="display">{APP.headline}</h1>
              <p className="lead">{APP.tagline}</p>
              <div className="sh-hero-ctas">
                <button type="button" className="btn btn-primary btn-lg btn-arrow" onClick={() => document.getElementById('try')?.scrollIntoView({ behavior: 'smooth' })}>Talk to the agent</button>
                <button type="button" className="btn btn-secondary btn-lg" onClick={startTour}>▶ Take the 60-second tour</button>
                <Link href="/arena" className="btn btn-outline-secondary btn-lg">AI vs script arena</Link>
              </div>
            </div>
            <div className="sh-glass right"><div className="k">What the agent does</div><p>{APP.agent}</p></div>
          </div>
          <div className="sh-eyebrow text-center mt-5">The result, measured (see <Link href="/evals">Evals</Link>)</div>
          <div className="sh-hero-metrics mt-3">
            {headline.length ? headline.slice(0, 4).map((h) => (
              <div className="sh-glass sh-metric" key={h.metric}><b>{h.value}{h.unit}</b><span>{h.label}</span></div>
            )) : <div className="sh-glass sh-metric" style={{ gridColumn: '1 / -1' }}><span>No eval results yet – run <code>npm run eval</code>.</span></div>}
          </div>
        </div>
      </section>

      {!stats || !demo ? (
        <CCard className="mt-5"><CCardBody><EmptyState title="No data loaded yet" text="Load the overdue accounts to start." actionLabel="Load demo data" onAction={loadDemo} busy={loading} /></CCardBody></CCard>
      ) : (
        <>
          <section className="sh-section" aria-labelledby="try">
            <h2 className="h2 mb-2" id="try">Try it: you are the borrower</h2>
            <p className="text-body-secondary mb-4" style={{ maxWidth: '44rem' }}>Asha will call <b>{demo.name}</b> in {LANG[demo.language]}. Answer with the quick-reply buttons, type, or switch to 🎙️ and speak. Change the language to Arabic to hear the UAE version.</p>
            <CRow className="g-3" data-tour="try">
              <CCol lg={8}><CallConsole account={demo} compact /></CCol>
              <CCol lg={4}>{w && <AccountPanel a={demo} history={history} window={w} />}</CCol>
            </CRow>
          </section>

          <section className="sh-section" aria-label="Today’s portfolio">
            <CRow className="g-3" data-tour="kpis">
              <CCol sm={6} lg={3}><KpiCard label="Overdue borrowers" value={stats.accounts.toLocaleString('en-IN')} sub="in today’s queue" /></CCol>
              <CCol sm={6} lg={3}><KpiCard label="Total overdue" value={inr(stats.overdueInr)} sub="all markets, in ₹" tone="danger" /></CCol>
              <CCol sm={6} lg={3}><KpiCard label="Expected to recover" term="expected recovery" value={inr(stats.expectedInr)} sub={`${Math.round((stats.expectedInr / stats.overdueInr) * 100)}% of overdue`} tone="success" /></CCol>
              <CCol sm={6} lg={3}><KpiCard label="Need a human" term="hardship" value={stats.humanReview.toLocaleString('en-IN')} sub="hardship signals – no pressure calls" tone="warning" /></CCol>
            </CRow>
          </section>

          <section className="sh-lagoon sh-bleed" data-tour="flow" aria-labelledby="rules-title">
            <div className="art" aria-hidden="true"><i /><i /><i /></div>
            <div className="sh-page">
              <div className="sh-lagoon-grid">
                <div>
                  <div className="sh-eyebrow" style={{ color: 'rgba(255,255,255,.7)' }}>Guardrails</div>
                  <h2 id="rules-title" className="sh-h-lg mt-2 mb-3">Six rules every call follows</h2>
                  <p>A <b>guard</b> on the server reads every sentence the agent is about to say – from the AI, the script or the phone agent – and rewrites it if it would break a rule.</p>
                  <Link href="/how-it-works" className="btn-ghost-light d-inline-block mt-2">See how the guard works</Link>
                </div>
                <div className="sh-rule-grid">
                  {RULES.map(([i, t, d]) => <div className="sh-rule" key={t}><b>{i} {t}</b><div>{d}</div></div>)}
                </div>
              </div>
            </div>
          </section>

          <section className="sh-section">
            <CRow className="g-3">
              <CCol lg={6} data-tour="strategy">
                <ChartCard type="doughnut" title="One approach per borrower" subtitle="Strategy chosen from how late they are and hardship signals" data={{ labels: stats.byStrategy.map((s) => s.strategy), datasets: [{ data: stats.byStrategy.map((s) => s.n), backgroundColor: CHART_COLORS, borderWidth: 0 }] }} />
              </CCol>
              <CCol lg={6}>
                <ChartCard title="Who we call, in which language" subtitle="India: English, Hinglish, Hindi · UAE: English, Arabic" data={{ labels: stats.byLanguage.map((l) => LANG[l.language] ?? l.language), datasets: [{ label: 'Borrowers', data: stats.byLanguage.map((l) => l.n), backgroundColor: CHART_PRIMARY, borderRadius: 6 }] }} />
              </CCol>
            </CRow>
          </section>

          <section className="sh-gradient sh-bleed" style={{ marginBottom: '-4rem' }}>
            <div className="sh-page"><div className="row-flex">
              <h2 className="sh-h-lg">See who gets called first, and why.</h2>
              <Link href="/queue" className="btn btn-primary btn-lg btn-arrow">See the full call queue</Link>
            </div></div>
          </section>
        </>
      )}
    </>
  );
}
