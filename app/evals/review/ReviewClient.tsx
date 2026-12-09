'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CAlert, CButton, CCard, CCardBody, CCardHeader, CFormInput, CProgress } from '@coreui/react';
import { EmptyState } from '@/components/EmptyState';
import { Explain } from '@/components/ExplainTooltip';
import { StatusPill } from '@/components/StatusPill';
import { engineLabel, NOTE_MAX, PASS_MEANS, reviewSummary, type ReviewItem, type Verdict } from '@/lib/duekind/review-format';
import { PageHeader } from '@/components/PageHeader';

const LANG: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ar: 'Arabic' };

function VerdictPill({ v }: { v: Verdict | null }) {
  return v === 'pass' ? <StatusPill tone="good">✓ Pass</StatusPill> : v === 'fail' ? <StatusPill tone="bad">✗ Fail</StatusPill> : <StatusPill tone="neutral">Not read yet</StatusPill>;
}

async function post<T>(path: string, payload: unknown): Promise<T> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; needsData?: boolean };
  if (!r.ok) throw Object.assign(new Error(j.error ?? `Something went wrong (HTTP ${r.status}).`), { needsData: !!j.needsData });
  return j;
}

/** The hand-check: ten frozen transcripts, each marked Pass or Fail by a person. Visitors can read; only the owner can mark. */
export function ReviewClient({ initial, needsPasscode, locked }: { initial: ReviewItem[]; needsPasscode: boolean; locked: boolean }) {
  const [items, setItems] = useState(initial);
  const [drafts, setDrafts] = useState<Record<number, string>>(() => Object.fromEntries(initial.map((i) => [i.slot, i.note])));
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [needsData, setNeedsData] = useState(false);
  const [confirmDraw, setConfirmDraw] = useState(false);
  const s = useMemo(() => reviewSummary(items), [items]);
  const canWrite = !locked && (!needsPasscode || passcode.trim().length > 0);

  const adopt = (next: ReviewItem[]) => { setItems(next); setDrafts(Object.fromEntries(next.map((i) => [i.slot, i.note]))); };

  async function run(work: () => Promise<void>) {
    setBusy(true); setErr('');
    try { await work(); } catch (e) { setErr((e as Error).message); setNeedsData(!!(e as { needsData?: boolean }).needsData); } finally { setBusy(false); }
  }
  const draw = () => run(async () => { adopt((await post<{ items: ReviewItem[] }>('/api/review/draw', { passcode })).items); setConfirmDraw(false); setNeedsData(false); });
  const mark = (i: ReviewItem, verdict: Verdict | null) => run(async () => {
    const r = await post<{ items: ReviewItem[] }>('/api/review/mark', { drawId: i.drawId, slot: i.slot, verdict, note: drafts[i.slot] ?? '', passcode });
    setItems(r.items);
    setDrafts((d) => ({ ...d, [i.slot]: r.items.find((x) => x.slot === i.slot)?.note ?? '' }));
  });
  const loadDemo = () => run(async () => { await fetch('/api/demo/load', { method: 'POST' }); setNeedsData(false); await draw(); });

  return (
    <>
      <p className="small mb-1"><Link href="/evals">← Evals</Link></p>
      <PageHeader eyebrow="Human review" title={<>Hand-check: ten calls, read by a person <Explain term="human check" iconOnly /></>}>The automatic checks can say that a reply broke a rule. They can’t say whether a call felt right. So a person reads ten calls, one for each kind of borrower, and marks each <b>Pass</b> or <b>Fail</b>.</PageHeader>

      <CCard className="mb-3"><CCardBody>
        <div className="d-flex flex-wrap align-items-center gap-3">
          <div>
            <div className="display-6 fw-bold" role="status" aria-live="polite" data-testid="human-checked">{s.label}</div>
            <div className="small text-body-secondary">{s.checked ? `${s.passed} passed · ${s.failed} failed · ${s.toRead} still to read` : items.length ? 'Nobody has marked any of these yet.' : 'No transcripts drawn yet.'}</div>
          </div>
          <div className="flex-grow-1" style={{ minWidth: 200 }}>
            <CProgress value={(s.checked / s.total) * 100} color={s.complete ? 'success' : 'primary'} aria-label={`${s.checked} of ${s.total} transcripts hand-checked`} />
          </div>
        </div>
        {s.checked > 0 && <div className="small mt-2">On {s.agree} of the {s.checked} marked, the person and the automatic checks judged the call the same way.</div>}
      </CCardBody></CCard>

      <CAlert color="info" className="small">
        Ten calls is a spot-check, not a statistic. The borrowers are simulated (they follow rules; they are not real people), and the calls below were written by: <b>{items[0] ? engineLabel(items[0].agent, items[0].engine) : 'the scripted bot, unless you draw them with the AI agent'}</b>.
        A mark exists only if a person saved it; the app never fills one in.
      </CAlert>

      <CCard className="mb-3"><CCardBody>
        <h2 className="h6">What counts as a pass</h2>
        <ul className="small mb-0">{PASS_MEANS.map((m) => <li key={m}>{m}</li>)}</ul>
      </CCardBody></CCard>

      {err && <CAlert color="danger" role="alert">{err}</CAlert>}
      {locked && <CAlert color="warning" className="small">Marking is switched off on this deployment (no <code>DEMO_PASSCODE</code> is set), so this page is read-only.</CAlert>}

      {!locked && (
        <details className="mb-3">
          <summary className="small">Builder tools{needsPasscode ? ' (passcode needed to mark or draw)' : ''}</summary>
          <div className="d-flex flex-wrap gap-2 align-items-center mt-2">
            {needsPasscode && <CFormInput type="password" size="sm" placeholder="Passcode" aria-label="Owner passcode" autoComplete="off" value={passcode} onChange={(e) => setPasscode(e.target.value)} style={{ maxWidth: 180 }} />}
            {items.length > 0 && !confirmDraw && <CButton size="sm" color="secondary" variant="outline" disabled={busy || !canWrite} onClick={() => (s.checked > 0 ? setConfirmDraw(true) : draw())}>Draw a new set of ten</CButton>}
            {confirmDraw && (
              <span className="small">This replaces the ten calls and this page starts again at 0/10 (the old marks stay in the database).{' '}
                <CButton size="sm" color="danger" disabled={busy} onClick={draw}>Yes, draw a new set</CButton>{' '}
                <CButton size="sm" color="link" onClick={() => setConfirmDraw(false)}>Keep these</CButton></span>
            )}
          </div>
          <p className="small text-body-secondary mt-2 mb-0">This button draws with the scripted bot. For a set written by the AI agent, run <code>npm run review:draw -- llm</code> once the keys are set.</p>
        </details>
      )}

      {items.length === 0 ? (
        <CCard><CCardBody>
          <EmptyState
            title={locked ? 'Nothing to read yet' : 'No transcripts to check yet'}
            text={locked ? 'No set of transcripts has been drawn on this deployment, and drawing is switched off until DEMO_PASSCODE is set.' : 'Draw ten simulated calls, one for each kind of borrower, and read them. It works offline: the scripted bot makes the calls.'}
            actionLabel={locked || needsData || !canWrite ? undefined : 'Draw the ten transcripts'}
            onAction={locked ? undefined : draw}
            busy={busy}
          />
          {!locked && needsPasscode && !canWrite && <p className="small text-center text-body-secondary">Enter the passcode under “Builder tools” first.</p>}
          {needsData && <div className="text-center"><CButton color="primary" disabled={busy} onClick={loadDemo}>Load demo data</CButton></div>}
        </CCardBody></CCard>
      ) : items.map((i) => (
        <CCard key={i.slot} className="mb-3" data-slot={i.slot}>
          <CCardHeader className="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span><b>{i.slot}. {i.personaLabel}</b> <span className="text-body-secondary small">· {LANG[i.language] ?? i.language} · {i.market === 'AE' ? 'UAE' : 'India'}</span></span>
            <VerdictPill v={i.verdict} />
          </CCardHeader>
          <CCardBody>
            <p className="small text-body-secondary fst-italic mb-2">{i.blurb}</p>
            <div className="transcript" tabIndex={0} role="region" aria-label={`Transcript ${i.slot}: ${i.personaLabel}`}>
              {i.transcript.map((t, n) => <div key={n} className={`bubble ${t.role}`}><div className="who">{t.role === 'agent' ? 'Asha' : 'Borrower'}</div>{t.text}{t.guard && <div className="guard-note">🛡️ {t.guard.join(' · ')}</div>}</div>)}
            </div>
            <div className="small mt-2"><span aria-hidden>{i.autoOk ? '✓' : '✗'}</span> <b>Automatic checks:</b> {i.autoNote}</div>
            {canWrite ? (
              <div className="d-flex flex-wrap gap-2 align-items-center mt-3">
                <CButton size="sm" color="success" variant={i.verdict === 'pass' ? undefined : 'outline'} aria-pressed={i.verdict === 'pass'} disabled={busy} onClick={() => mark(i, 'pass')}>✓ Pass</CButton>
                <CButton size="sm" color="danger" variant={i.verdict === 'fail' ? undefined : 'outline'} aria-pressed={i.verdict === 'fail'} disabled={busy} onClick={() => mark(i, 'fail')}>✗ Fail</CButton>
                <CFormInput size="sm" className="flex-grow-1" style={{ minWidth: 200, maxWidth: 420 }} placeholder="Why? (optional)" maxLength={NOTE_MAX} aria-label={`Reason for transcript ${i.slot}`} value={drafts[i.slot] ?? ''} onChange={(e) => setDrafts((d) => ({ ...d, [i.slot]: e.target.value }))} />
                {i.verdict && (drafts[i.slot] ?? '') !== i.note && <CButton size="sm" color="primary" variant="outline" disabled={busy} onClick={() => mark(i, i.verdict)}>Save reason</CButton>}
                {i.verdict && <CButton size="sm" color="link" disabled={busy} onClick={() => mark(i, null)}>Clear</CButton>}
              </div>
            ) : (
              i.verdict && i.note && <div className="small mt-2"><b>Reason:</b> {i.note}</div>
            )}
          </CCardBody>
        </CCard>
      ))}
    </>
  );
}
