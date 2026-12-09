'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { APP } from '@/app.config';
import { inr } from '@/lib/format';
import { CHART_COLORS } from '@/lib/palette';
import type { EvalRow } from '@/lib/queries';
import type { PortfolioStats } from '@/lib/duekind/stats';
import type { AccountRow } from '@/lib/duekind/types';
import { startTour } from '@/components/GuidedTour';
import { CountUp } from '@/components/CountUp';
import { Explain } from '@/components/ExplainTooltip';
import { EmptyState } from '@/components/EmptyState';
import { CallConsole } from '@/components/duekind/CallConsole';
import { ExampleCall } from '@/components/duekind/ExampleCall';
import { AccountPanel, type HistoryRow, type WindowInfo } from '@/components/duekind/AccountPanel';

export interface RecentCall { id: string; name: string; source: string; language: string; outcome: string | null; turns: number; created_at: string }

const RULES = [
  ['🔒', 'Identity first', 'Nothing about the debt is said until the year of birth matches – checked by the server, not the AI.'],
  ['🤝', 'No threats, ever', 'Police, jail, “we’ll tell your employer”, insults – blocked in 4 languages before they can be spoken.'],
  ['📏', 'Offers inside limits', 'Every plan is checked against the lender’s policy. Ask for 50% off and you get the closest allowed plan.'],
  ['💛', 'Hardship goes to a human', 'Job loss or illness ends the negotiation and books a specialist within 48 hours.'],
  ['🛑', '“Stop calling” is final', 'Recorded immediately; written updates only from then on.'],
  ['🕗', 'Calling hours', 'Only 08:00–19:00 in the borrower’s own time zone (India or UAE).'],
];
const PIPE = [['Listens', 'speech to text'], ['Understands', 'AI picks the reply'], ['Guard checks', 'rules enforced'], ['Speaks', 'text to speech']];
const LANG: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ar: 'Arabic' };
const OUT: Record<string, { label: string; tone: '' | 'ok' | 'hold' }> = {
  promise: { label: 'Promise to pay', tone: 'ok' }, callback: { label: 'Callback booked', tone: '' }, hardship: { label: 'Handed to a human', tone: 'hold' },
  dispute: { label: 'Dispute logged', tone: 'hold' }, wrong_person: { label: 'Polite exit', tone: '' }, dnc: { label: 'Do-not-call', tone: 'hold' }, no_resolution: { label: 'No agreement', tone: '' },
};
const SRC: Record<string, string> = { bolna: 'Phone call', live: 'Browser call', arena: 'Arena run' };
const FLAG: Record<string, string> = { IN: '🇮🇳 India', AE: '🇦🇪 UAE' };
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export function HomeClient({ stats, headline, demo, history, window: w, recent }: { stats: PortfolioStats | null; headline: EvalRow[]; demo: AccountRow | null; history: HistoryRow[]; window: WindowInfo | null; recent: RecentCall[] }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const loadDemo = async () => { setLoading(true); await fetch('/api/demo/load', { method: 'POST' }); setLoading(false); router.refresh(); };
  const toStudio = () => document.getElementById('try')?.scrollIntoView({ behavior: 'smooth' });

  const maxLang = stats ? Math.max(...stats.byLanguage.map((l) => l.n)) : 1;
  const maxBucket = stats ? Math.max(...stats.byBucket.map((b) => b.n)) : 1;
  const totalStrategy = stats ? stats.byStrategy.reduce((a, s) => a + s.n, 0) : 1;
  const recoveredPct = stats ? Math.round((stats.expectedInr / stats.overdueInr) * 100) : 0;

  return (
    <>
      <section className="sh-hero2 sh-bleed" data-tour="hero" aria-labelledby="hero-title">
        <div className="sh-aurora" aria-hidden="true"><i /><i /><i /></div>
        <div className="sh-page">
          <div className="sh-hero2-grid">
            <div>
              <div className="sh-status-chip sh-rise"><span className="dot" aria-hidden="true" /> Voice AI for collections <span className="sep">·</span> India &amp; UAE <span className="sep">·</span> 4 languages</div>
              <h1 id="hero-title" className="sh-rise" style={{ ['--d' as string]: 1 }}>{APP.headline}</h1>
              <p className="lead sh-rise" style={{ ['--d' as string]: 2 }}>{APP.heroLead}</p>
              <div className="sh-hero2-ctas sh-rise" style={{ ['--d' as string]: 3 }}>
                <button type="button" className="btn btn-primary btn-lg btn-arrow" onClick={toStudio}>Talk to the agent</button>
                <button type="button" className="btn btn-secondary btn-lg" onClick={startTour}>▶ 60-second tour</button>
                <Link href="/arena" className="btn btn-link">AI vs script arena →</Link>
              </div>
              <ol className="sh-pipe sh-rise" style={{ ['--d' as string]: 4 }} aria-label="What happens in every turn of a call">
                {PIPE.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}
              </ol>
            </div>
            <ExampleCall />
          </div>

          <div className="sh-proof-cap sh-rise" style={{ ['--d' as string]: 5 }}>
            <span><b>Why it exists:</b> {APP.problem}</span>
            <span>The result, measured · <Link href="/evals">see every eval</Link></span>
          </div>
          <div className="sh-proof sh-rise" style={{ ['--d' as string]: 6 }}>
            {headline.length ? headline.slice(0, 4).map((h) => (
              <div key={h.metric}><b>{h.value}{h.unit}</b><span>{h.label}</span></div>
            )) : <div style={{ gridColumn: '1 / -1' }}><span>No eval results yet – run <code>npm run eval</code>.</span></div>}
          </div>
        </div>
      </section>

      {!stats || !demo ? (
        <CCard className="mt-5"><CCardBody><EmptyState title="No data loaded yet" text="Load the overdue accounts to start." actionLabel="Load demo data" onAction={loadDemo} busy={loading} /></CCardBody></CCard>
      ) : (
        <>
          <section className="sh-section" aria-labelledby="try">
            <div className="sh-sechead">
              <div>
                <span className="num">1</span>
                <h2 id="try">Try it: you are the borrower</h2>
                <p>Asha will call <b>{demo.name}</b> in {LANG[demo.language]}. Nothing here is real money or a real person.</p>
              </div>
            </div>
            <div className="sh-howto" aria-label="How to use the call studio">
              <div><b>1</b><span><strong>Press Start.</strong> Asha greets you and confirms who she is speaking with.</span></div>
              <div><b>2</b><span><strong>Reply your way:</strong> tap a quick reply, type, or switch to 🎙️ and speak.</span></div>
              <div><b>3</b><span><strong>Watch the rules.</strong> The steps below light up as the call moves on.</span></div>
            </div>
            <CRow className="g-3" data-tour="try">
              <CCol lg={8}><CallConsole account={demo} compact /></CCol>
              <CCol lg={4}>{w && <AccountPanel a={demo} history={history} window={w} />}</CCol>
            </CRow>
          </section>

          <section className="sh-section" aria-labelledby="run-title">
            <div className="sh-sechead">
              <div>
                <span className="num">2</span>
                <h2 id="run-title">Today’s collections run</h2>
                <p>Who is overdue, how much the agent expects to recover, and who needs a person instead of a call.</p>
              </div>
              <Link href="/queue" className="btn btn-secondary btn-arrow">Open the call queue</Link>
            </div>

            <div className="sh-bento" data-tour="kpis">
              <div className="sh-tile good t-7 sh-rise">
                <div className="sh-tile-split">
                  <div>
                    <div className="t-label"><Explain term="expected recovery">Expected to recover</Explain></div>
                    <div className="t-value"><CountUp value={stats.expectedInr} format={(v) => inr(v)} /></div>
                    <div className="t-sub">{recoveredPct}% of the {inr(stats.overdueInr)} that is overdue</div>
                  </div>
                  <div className="sh-ring" style={{ ['--p' as string]: recoveredPct }} role="img" aria-label={`${recoveredPct}% of overdue money expected back`}><b>{recoveredPct}%</b></div>
                </div>
                <div data-tour="strategy">
                  <div className="sh-stack" role="img" aria-label="Borrowers by approach">
                    {stats.byStrategy.map((s, i) => <i key={s.strategy} style={{ ['--c' as string]: CHART_COLORS[i % CHART_COLORS.length], flexGrow: s.n }} title={`${s.strategy}: ${s.n}`} />)}
                  </div>
                  <div className="sh-legend">
                    {stats.byStrategy.map((s, i) => <span key={s.strategy} style={{ ['--c' as string]: CHART_COLORS[i % CHART_COLORS.length] }}>{s.strategy} <b>{Math.round((s.n / totalStrategy) * 100)}%</b></span>)}
                  </div>
                </div>
              </div>

              <div className="sh-tile t-5 sh-rise" style={{ ['--d' as string]: 1 }}>
                <div className="t-label">Borrowers in today’s queue</div>
                <div className="t-value"><CountUp value={stats.accounts} /></div>
                <div className="t-sub">by how late they are</div>
                <div className="sh-cols" role="img" aria-label="Borrowers by days past due">
                  {stats.byBucket.map((b) => (
                    <div key={b.bucket}><em>{b.n.toLocaleString('en-IN')}</em><i style={{ height: `${Math.max(6, (b.n / maxBucket) * 72)}px` }} />{b.bucket}</div>
                  ))}
                </div>
              </div>

              <div className="sh-tile warm t-4 sh-rise" style={{ ['--d' as string]: 2 }}>
                <div className="t-label"><Explain term="hardship">Need a human</Explain></div>
                <div className="t-value"><CountUp value={stats.humanReview} /></div>
                <div className="t-sub">show signs of hardship. They get a specialist, never a pressure call.</div>
                <Link href="/how-it-works" className="t-link">How hand-offs work →</Link>
              </div>

              <div className="sh-tile t-4 sh-rise" style={{ ['--d' as string]: 3 }}>
                <div className="t-label">Who we call, in which language</div>
                <div className="sh-hbars">
                  {stats.byLanguage.map((l) => (
                    <div className="sh-hbar" key={l.language}><span>{LANG[l.language] ?? l.language}</span><span className="track"><i style={{ ['--w' as string]: `${(l.n / maxLang) * 100}%` }} /></span><em>{l.n.toLocaleString('en-IN')}</em></div>
                  ))}
                </div>
              </div>

              <div className="sh-tile t-4 sh-rise" style={{ ['--d' as string]: 4 }}>
                <div className="t-label">Two markets</div>
                <div style={{ marginTop: '.75rem' }}>
                  {stats.byMarket.map((m) => (
                    <div className="sh-market" key={m.market}><span>{FLAG[m.market] ?? m.market}<small>{m.n.toLocaleString('en-IN')} borrowers</small></span><b>{inr(m.due)}</b></div>
                  ))}
                </div>
                <div className="t-sub mt-2">overdue, shown in ₹ so the two compare</div>
              </div>

              <div className="sh-tile t-12 sh-rise" style={{ ['--d' as string]: 5 }}>
                <div className="sh-tile-split">
                  <div className="t-label">Latest calls</div>
                  <Link href="/calls" className="small">All recordings →</Link>
                </div>
                {recent.length ? (
                  <div className="sh-log" role="table" aria-label="Latest calls">
                    <div className="sh-log-row head" role="row"><span role="columnheader">Borrower</span><span role="columnheader" className="hide-sm">Channel</span><span role="columnheader" className="hide-sm">Language</span><span role="columnheader" className="hide-sm">Turns</span><span role="columnheader">Outcome</span><span role="columnheader" className="hide-sm">When</span></div>
                    {recent.map((c) => {
                      const o = c.outcome ? OUT[c.outcome] : null;
                      return (
                        <Link href={`/calls?open=${c.id}`} key={c.id} className="sh-log-row" role="row">
                          <span className="who" role="cell"><span className="sh-avatar" aria-hidden="true">{c.name.slice(0, 1)}</span><b>{c.name}</b></span>
                          <span className="hide-sm" role="cell">{SRC[c.source] ?? c.source}</span>
                          <span className="hide-sm" role="cell">{LANG[c.language] ?? c.language}</span>
                          <span className="hide-sm" role="cell">{c.turns}</span>
                          <span role="cell"><span className={`sh-chip ${o?.tone ?? ''}`}>{o?.label ?? 'In progress'}</span></span>
                          <span className="hide-sm muted" role="cell">{ago(c.created_at)}</span>
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <div className="sh-empty"><b>No calls yet</b>Start one in the studio above and it shows up here with its outcome.</div>
                )}
              </div>
            </div>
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

          <section className="sh-gradient sh-bleed" style={{ marginBottom: '-5rem' }}>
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
