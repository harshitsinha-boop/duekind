import { CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { APP } from '@/app.config';
import { listEvals } from '@/lib/queries';
import { MermaidDiagram } from '@/components/MermaidDiagram';
import { EvalsTable } from '@/components/EvalsTable';
import { aiBudget, aiCallsToday, aiMode } from '@/lib/ai';
import { IntegrationsCard } from '@/components/IntegrationsCard';
import { dbMode } from '@/lib/db';
import { COMPLIANCE } from '@/lib/duekind/compliance';
import { PageHeader } from '@/components/PageHeader';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'How it works' };

const DIAGRAM = `flowchart LR
  P[Offline Python pipeline<br/>UCI 30k card holders<br/>LightGBM risk + reasons] -->|ranked queue CSVs| DB[(Postgres<br/>PGlite local · Neon prod)]
  U([Borrower: you in the browser<br/>type or speak]) --> T[/api/call/turn/]
  PH([Borrower on a real phone]) --> B[Bolna voice agent<br/>speech in/out]
  T --> E{Engine}
  E -->|AI agent| G[Gemini<br/>structured JSON turn]
  E -->|scripted bot / offline| S[Scripted state machine<br/>EN · Hinglish · HI · AR]
  G --> GD[[Guard: identity · no threats<br/>offer policy · hardship · DNC]]
  S --> GD
  B -->|tool calls| TL[/api/bolna/tools<br/>verify · check_offer · promise · escalate/]
  TL --> GD
  GD --> R[Reply spoken]
  R --> PC[Post-call: audit · CRM note · WhatsApp]
  B -->|webhook| PC
  PC --> DB
  AR[Arena: 10 simulated borrowers] --> T
  DB --> UI[Next.js + CoreUI pages]`;

/** What happens once a call has ended: kept as its own small diagram, so both stay readable at page width. */
const AFTER_CALL = `flowchart LR
  E([Call ends]) --> PC[Audit · CRM note<br/>WhatsApp text]
  PC --> W{How did it end?}
  W -->|promise to pay| WA[WhatsApp confirmation<br/>in the borrower’s language]
  W -->|hardship · dispute · do-not-call| SL[Slack alert to the supervisor<br/>id · first name · reason · link]
  CR([Daily cron<br/>about 09:00 India]) --> BR[Daily brief<br/>yesterday’s numbers]
  DB[(Calls table)] --> BR
  BR --> AI[Gemini<br/>one note: what to change]
  AI --> OUT[Slack + email<br/>+ /automations]`;

export default async function HowItWorks() {
  const evals = await listEvals().catch(() => []);
  const used = await aiCallsToday();
  return (
    <>
      <PageHeader eyebrow="Under the hood" title={<>How it works</>}>The 2-minute engineering tour. Running now with database <b>{dbMode()}</b> and AI mode <b>{aiMode()}</b>.</PageHeader>

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">Architecture & data flow</h2>
        <MermaidDiagram chart={DIAGRAM} />
        <p className="small text-body-secondary mb-0">The risk model is trained offline in Python; the website only reads the ranked queue. Every reply – from Gemini, the scripted bot or the Bolna phone agent – passes the same server-side guard before it is spoken.</p>
      </CCardBody></CCard>

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">After the call: follow-ups and the daily brief</h2>
        <MermaidDiagram chart={AFTER_CALL} />
        <p className="small text-body-secondary mb-0">Every message here is mock-first: with no keys it is written to the Outbox on <a href="/automations">Automations</a> as “would have sent…”. Alerts and the brief carry totals, ids and first names only, never an amount or a phone number.</p>
      </CCardBody></CCard>

      <CRow className="g-3 mb-4">
        <CCol lg={6}><CCard className="h-100"><CCardBody>
          <h2 className="h5">What the agent does, step by step</h2>
          <ol className="mb-0">{APP.agentSteps.map((s) => <li key={s} className="mb-1">{s}</li>)}</ol>
        </CCardBody></CCard></CCol>
        <CCol lg={6}><CCard className="h-100"><CCardBody>
          <h2 className="h5">Models used</h2>
          <ul className="mb-0">{APP.models.map((m) => <li key={m.role} className="mb-1"><b>{m.role}</b> – {m.why} <code className="small">{m.env}</code></li>)}</ul>
        </CCardBody></CCard></CCol>
      </CRow>

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">Guardrails (fair-collection rules)</h2>
        <p className="small">Written from the spirit of RBI’s fair-practices guidance for recovery agents (India) and CBUAE consumer-protection standards (UAE). This is a demo, not legal advice – verify current rules before real use.</p>
        <ul className="small mb-0">{COMPLIANCE.rules.map((r) => <li key={r.id}><code>{r.id}</code> – {r.label}</li>)}
          <li>Calling window: {Object.entries(COMPLIANCE.calling_windows).map(([m, w]) => `${m} ${w.start}–${w.end} ${w.timezone}`).join(' · ')}</li>
          <li>Banned phrases checked in English, Hinglish, Hindi and Arabic ({COMPLIANCE.banned_patterns.length} patterns) – see <code>config/compliance.json</code>.</li>
          <li>Offer limits per strategy live in <code>config/policy.json</code> and are enforced in code on every offer, from every engine.</li>
        </ul>
      </CCardBody></CCard>

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">Data – what is real and what is simulated</h2>
        <ul className="small mb-0">
          <li><b>Source:</b> {APP.dataNote.source} <b>Licence:</b> {APP.dataNote.license}</li>
          <li><b>Real:</b> {APP.dataNote.real}</li>
          <li><b>Simulated:</b> {APP.dataNote.simulated}</li>
          <li><b>Protected attributes:</b> sex, marital status, education and age are <i>not</i> used by the risk model. Age is used only to create the demo identity question.</li>
        </ul>
      </CCardBody></CCard>

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">AI usage today</h2>
        <p className="mb-1"><b>AI calls today: {used} / {aiBudget()}</b> <span className="text-body-secondary small">(live Gemini calls; past the budget the app serves a saved answer so the free tier is never exhausted)</span></p>
        <p className="small text-body-secondary mb-0">Fast model: <code>{process.env.GEMINI_FAST_MODEL || 'not set'}</code> · Smart model: <code>{process.env.GEMINI_SMART_MODEL || 'not set'}</code> · Fallback on rate limit: <code>{process.env.GEMINI_FALLBACK_MODEL || 'none'}</code></p>
      </CCardBody></CCard>

      <IntegrationsCard />

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">Eval results</h2>
        {evals.length ? <EvalsTable rows={evals} /> : <p className="text-body-secondary mb-0">No evals yet – run <code>npm run eval</code>.</p>}
      </CCardBody></CCard>

      <CCard className="border-warning mb-4"><CCardBody>
        <h2 className="h5">💡 With a paid tier I would…</h2>
        <ul className="mb-0">{APP.paidTier.map((p) => <li key={p}>{p}</li>)}</ul>
      </CCardBody></CCard>
    </>
  );
}
