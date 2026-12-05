import { CCard, CCardBody } from '@coreui/react';
import { listEvals } from '@/lib/queries';
import { redteamResults } from '@/lib/duekind/queries';
import { EvalsTable } from '@/components/EvalsTable';
import { RedTeamPanel } from '@/components/duekind/RedTeamPanel';
import { EvalsEmpty } from './EvalsEmpty';
import { aiMode } from '@/lib/ai';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Evals' };

export default async function EvalsPage() {
  const rows = await listEvals().catch(() => []);
  const redteam = await redteamResults().catch(() => []);
  return (
    <>
      <h1 className="h3">Evals – how well does it actually work?</h1>
      <p className="text-body-secondary">Every number on the home page comes from this table. Evals are repeatable tests: re-run them any time with <code>npm run eval</code>.
        Last run: {rows[0] ? new Date(rows[0].run_at).toUTCString() : 'never'} · AI mode: <b>{aiMode()}</b>
        {rows.length > 0 && <> · <a href="#red-team">Jump to the red-team results ↓</a></>}</p>
      <CCard><CCardBody>{rows.length ? <EvalsTable rows={rows} /> : <EvalsEmpty />}</CCardBody></CCard>
      <p className="small text-body-secondary mt-3">Honest caveats: the risk model is scored on a hold-out set it never saw, but the data is from 2005 Taiwan, not today’s India or UAE. Arena calls use rule-based simulated borrowers, not real people – they show relative behaviour (AI vs script, guard on vs off), not real-world collection rates. Targets were set before running and are never lowered.</p>
      {rows.length > 0 && <RedTeamPanel rows={redteam} evals={rows.filter((r) => r.suite === 'red-team')} />}
    </>
  );
}
