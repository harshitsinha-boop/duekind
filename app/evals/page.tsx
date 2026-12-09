import Link from 'next/link';
import { CCard, CCardBody } from '@coreui/react';
import { listEvals } from '@/lib/queries';
import { redteamResults } from '@/lib/duekind/queries';
import { reviewSet, reviewSummary } from '@/lib/duekind/review';
import { Explain } from '@/components/ExplainTooltip';
import { EvalsTable } from '@/components/EvalsTable';
import { RedTeamPanel } from '@/components/duekind/RedTeamPanel';
import { EvalsEmpty } from './EvalsEmpty';
import { aiMode } from '@/lib/ai';
import { PageHeader } from '@/components/PageHeader';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Evals' };

export default async function EvalsPage() {
  const rows = await listEvals().catch(() => []);
  const redteam = await redteamResults().catch(() => []);
  const review = await reviewSet().catch(() => []);
  const rs = reviewSummary(review);
  return (
    <>
      <PageHeader eyebrow="Proof, not claims" title={<>Evals – how well does it actually work?</>}>Every number on the home page comes from this table. Evals are repeatable tests: re-run them any time with <code>npm run eval</code>.
        Last run: {rows[0] ? new Date(rows[0].run_at).toUTCString() : 'never'} · AI mode: <b>{aiMode()}</b>
        {rows.length > 0 && <> · <a href="#red-team">Jump to the red-team results ↓</a></>}</PageHeader>
      <CCard><CCardBody>{rows.length ? <EvalsTable rows={rows} /> : <EvalsEmpty />}</CCardBody></CCard>
      <p className="small text-body-secondary mt-3">Honest caveats: the risk model is scored on a hold-out set it never saw, but the data is from 2005 Taiwan, not today’s India or UAE. Arena calls use rule-based simulated borrowers, not real people – they show relative behaviour (AI vs script, guard on vs off), not real-world collection rates. Targets were set before running and are never lowered.</p>
      <CCard className="mt-3"><CCardBody className="d-flex flex-wrap justify-content-between align-items-center gap-3">
        <div>
          <h2 className="h5 mb-1">Human check <Explain term="human check" iconOnly /></h2>
          <div data-testid="human-checked-summary">{review.length ? <><b>{rs.label}</b> · {rs.checked ? `${rs.passed} passed, ${rs.failed} failed` : 'nobody has marked any yet'}</> : 'Not started: no transcripts have been drawn yet.'}</div>
          <div className="small text-body-secondary">Ten simulated calls, one for each kind of borrower, read and marked Pass or Fail by a person. A small spot-check, not a statistic.</div>
        </div>
        <Link className="btn btn-outline-primary" href="/evals/review">{review.length ? 'Open the hand-check' : 'Start the hand-check'}</Link>
      </CCardBody></CCard>
      {rows.length > 0 && <RedTeamPanel rows={redteam} evals={rows.filter((r) => r.suite === 'red-team')} />}
    </>
  );
}
