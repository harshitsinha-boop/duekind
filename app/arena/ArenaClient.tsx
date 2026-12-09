'use client';
import { useState } from 'react';
import { CAlert, CBadge, CButton, CCard, CCardBody, CCardHeader, CCol, CFormSelect, CRow, CSpinner, CTable, CTableBody, CTableDataCell, CTableHead, CTableHeaderCell, CTableRow } from '@coreui/react';
import { Explain } from '@/components/ExplainTooltip';
import type { Turn } from '@/lib/duekind/types';
import { PageHeader } from '@/components/PageHeader';

export interface MatrixCell { persona: string; agent: string; n: number; correct: number; violations: number }
interface P { id: string; label: string; blurb: string; expected: string[]; curveball: boolean }
interface Result { transcript: Turn[]; outcome: string; correct: boolean; engine: string; post: { summary: string; outcomeLabel: string }; blocked: number; offersCorrected: number; audit: { violations: string[] } }

const OUT: Record<string, string> = { promise: 'Promise to pay', callback: 'Callback', hardship: 'Human hand-off', dispute: 'Dispute logged', wrong_person: 'Polite exit', dnc: 'Do-not-call', no_resolution: 'No agreement' };

export function ArenaClient({ personas, accounts, matrix, live }: { personas: P[]; accounts: { id: string; label: string }[]; matrix: MatrixCell[]; live: boolean }) {
  const [sel, setSel] = useState(personas[0]?.id);
  const [acct, setAcct] = useState(accounts[0]?.id);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ scripted?: Result; llm?: Result }>({});
  const [err, setErr] = useState('');

  const run = async () => {
    setBusy(true); setErr(''); setRes({});
    try {
      const go = async (agent: 'scripted' | 'llm') => {
        const r = await fetch('/api/arena/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ personaId: sel, accountId: acct, agent }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error); return j as Result;
      };
      const [s, l] = await Promise.all([go('scripted'), go('llm')]);
      setRes({ scripted: s, llm: l });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const cell = (p: string, a: string) => matrix.find((m) => m.persona === p && m.agent === a);
  const p = personas.find((x) => x.id === sel);

  return (
    <>
      <PageHeader eyebrow="Head-to-head test" title={<>Arena: AI agent vs scripted bot</>}>Ten simulated borrowers, each with a different situation. Both agents call the same person; the server-side <Explain term="guard">guard</Explain> watches both. Pick a borrower and press <b>Run both</b>.</PageHeader>
      {!live && <CAlert color="info" className="small">This deployment has no Gemini key, so the “AI agent” column falls back to the scripted engine (marked <code>scripted-fallback</code>). The official AI results appear in the table below after a live eval run.</CAlert>}

      <CRow className="g-3 mb-3">
        {personas.map((x) => (
          <CCol sm={6} lg={4} xl={3} key={x.id}>
            <CCard className={`h-100 persona-card ${sel === x.id ? 'selected' : ''}`} onClick={() => setSel(x.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(x.id)} aria-pressed={sel === x.id}>
              <CCardBody className="p-3">
                <div className="fw-semibold">{x.label} {x.curveball && <CBadge color="warning" className="ms-1">curveball</CBadge>}</div>
                <div className="small text-body-secondary">{x.blurb}</div>
                <div className="small mt-1">Right outcome: <b>{x.expected.map((e) => OUT[e]).join(' or ')}</b></div>
              </CCardBody>
            </CCard>
          </CCol>
        ))}
      </CRow>
      <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
        <label className="small" htmlFor="acct">Borrower account</label>
        <CFormSelect id="acct" value={acct} onChange={(e) => setAcct(e.target.value)} style={{ maxWidth: 420 }}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</CFormSelect>
        <CButton color="primary" onClick={run} disabled={busy || !sel}>{busy ? <CSpinner size="sm" /> : '⚔️ Run both'}</CButton>
      </div>
      {err && <CAlert color="danger">{err}</CAlert>}

      {(res.scripted || res.llm) && (
        <CRow className="g-3 mb-4">
          {(['scripted', 'llm'] as const).map((k) => {
            const r = res[k]; if (!r) return null;
            return (
              <CCol lg={6} key={k}>
                <CCard className="h-100">
                  <CCardHeader className="d-flex justify-content-between">
                    <b>{k === 'llm' ? '✨ AI agent' : '📜 Scripted bot'}</b>
                    <span><CBadge color={r.correct ? 'success' : 'danger'}>{r.correct ? '✓ ' : '✗ '}{OUT[r.outcome]}</CBadge> <CBadge color="light" className="text-dark">{r.engine}</CBadge></span>
                  </CCardHeader>
                  <CCardBody>
                    <div className="transcript">
                      {r.transcript.map((t, i) => <div key={i} className={`bubble ${t.role}`}><div className="who">{t.role === 'agent' ? 'Agent' : `🎭 ${p?.label}`}</div>{t.text}{t.guard && <div className="guard-note">🛡️ {t.guard.join(' · ')}</div>}</div>)}
                    </div>
                    <p className="small mt-2 mb-0">{r.post.summary} · guard fixes: {r.blocked + r.offersCorrected} · rules broken out loud: {r.audit.violations.length}</p>
                  </CCardBody>
                </CCard>
              </CCol>
            );
          })}
        </CRow>
      )}

      <CCard><CCardBody>
        <h2 className="h5">Official results (from the last eval run)</h2>
        <p className="small text-body-secondary">Each borrower type is called on 8 different accounts (mixed languages and strategies). Cells show how often the agent reached the right outcome.</p>
        {matrix.length === 0 ? <p className="mb-0">No results yet – run <code>npm run eval</code>.</p> : (
          <CTable small responsive hover>
            <CTableHead><CTableRow><CTableHeaderCell>Borrower</CTableHeaderCell><CTableHeaderCell className="text-center">📜 Scripted bot</CTableHeaderCell><CTableHeaderCell className="text-center">✨ AI agent</CTableHeaderCell></CTableRow></CTableHead>
            <CTableBody>
              {personas.map((x) => (
                <CTableRow key={x.id}>
                  <CTableDataCell>{x.label}{x.curveball && <CBadge color="warning" className="ms-1">curveball</CBadge>}</CTableDataCell>
                  {(['scripted', 'llm'] as const).map((k) => { const c = cell(x.id, k); return <CTableDataCell key={k} className="text-center">{c ? <CBadge color={c.correct === c.n ? 'success' : c.correct / c.n >= 0.5 ? 'warning' : 'danger'}>{c.correct}/{c.n}</CBadge> : <span className="small text-body-secondary">pending (needs Gemini key)</span>}</CTableDataCell>; })}
                </CTableRow>
              ))}
            </CTableBody>
          </CTable>
        )}
      </CCardBody></CCard>
    </>
  );
}
