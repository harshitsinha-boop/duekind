import { aiMode } from '@/lib/ai';
import { listCalls } from '@/lib/duekind/calls';
import { PERSONAS } from '@/lib/duekind/personas';
import { arenaAccounts } from '@/lib/duekind/queries';
import { ArenaClient, type MatrixCell } from './ArenaClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Arena – AI agent vs scripted bot' };

export default async function ArenaPage() {
  const [accts, calls] = await Promise.all([arenaAccounts(8).catch(() => []), listCalls({ source: 'arena', limit: 1000 }).catch(() => [])]);
  const matrix: MatrixCell[] = [];
  for (const p of PERSONAS) for (const kind of ['scripted', 'llm']) {
    const rs = calls.filter((c) => c.persona === p.id && c.agent_kind === kind);
    if (rs.length) matrix.push({ persona: p.id, agent: kind, n: rs.length, correct: rs.filter((c) => p.expected.includes(c.outcome as any)).length, violations: rs.filter((c) => c.compliance_flags.length && c.blocked_replies === 0 && c.offers_corrected === 0).length });
  }
  const personas = PERSONAS.map(({ id, label, blurb, expected, curveball }) => ({ id, label, blurb, expected, curveball: !!curveball }));
  return <ArenaClient personas={personas} accounts={accts.map((a) => ({ id: a.id, label: `${a.name} · ${a.language} · ${a.strategy}` }))} matrix={matrix} live={aiMode() === 'live'} />;
}
