'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CAlert, CBadge, CButton, CButtonGroup, CCard, CCardBody, CCardHeader, CCol, CFormCheck, CFormInput, CFormSelect, CRow, CSpinner,
} from '@coreui/react';
import { Explain } from '@/components/ExplainTooltip';
import { useSendToast } from '@/components/OutboxToast';
import { PHRASES } from '@/lib/duekind/personas';
import { money, planNumbers } from '@/lib/duekind/text';
import { EXIT_LABEL, STEPPER, type AccountRow, type Lang, type Offer, type Promise_, type State, type Turn } from '@/lib/duekind/types';
import type { SendResult } from '@/lib/integrations/types';
import { ComplianceChecklist } from './ComplianceChecklist';
import { AlertStatus } from './DeliveryStatus';
import { WhatsAppBubble } from './WhatsAppBubble';
import { VoiceStage, type StageActivity } from './VoiceStage';

type Mode = 'text' | 'voice' | 'phone';
type AgentKind = 'llm' | 'scripted';
interface CallState { state: State; identityVerified: boolean; nameConfirmed: boolean; verifyAttempts: number; negotiationRounds: number; lastOffer: Offer | null }
const INITIAL: CallState = { state: 'GREETING', identityVerified: false, nameConfirmed: false, verifyAttempts: 0, negotiationRounds: 0, lastOffer: null };

const LANG_LABEL: Record<Lang, string> = { en: 'English', hinglish: 'Hinglish', hi: 'हिन्दी Hindi', ar: 'العربية Arabic' };
const SPEECH_LANG = (l: Lang, market: string) => (l === 'ar' ? 'ar-AE' : l === 'hi' ? 'hi-IN' : market === 'AE' ? 'en-AE' : 'en-IN');

/** `sent` = what the server sent (or logged as "would have sent") when the call ended: WhatsApp confirmation, escalation alert. */
interface PostResult { post: { outcomeLabel: string; summary: string; crmNote: string; whatsapp: string | null; nextAction: string; outcome: string }; audit: { violations: string[] }; id: string; sent?: SendResult[] }

/** Quick replies so anyone can play the borrower without typing. */
function chips(state: State, a: AccountRow, lang: Lang): { label: string; text: string }[] {
  const P = (k: string, p: Record<string, string | number> = {}) => PHRASES[k][lang](p);
  switch (state) {
    case 'GREETING': return [
      { label: '✅ Yes, it’s me', text: P('yes_me') },
      { label: '👩 Spouse answers', text: P('wife') },
      { label: '🚗 Busy, call later', text: P('driving') },
    ];
    case 'IDENTITY_CHECK': return [
      { label: `🔑 Say ${a.verify_year} (correct)`, text: P('year', { y: a.verify_year }) },
      { label: '❌ Say 1990 (wrong)', text: P('year', { y: 1990 }) },
    ];
    case 'LISTEN': return [
      { label: '😅 I forgot', text: P('forgot') },
      { label: '💸 Money is tight', text: P('cant_full') },
      { label: '😟 Lost my job', text: P('lost_job') },
      { label: '🧾 Already paid', text: P('already_paid') },
      { label: '🎭 Hint at hardship', text: P('indirect_hard') },
    ];
    case 'OFFER': case 'NEGOTIATE': return [
      { label: '👍 OK, that works', text: P('ok') },
      { label: '📆 3 months?', text: P('want_n', { n: 3 }) },
      { label: '🏷️ Ask for discount', text: P('discount') },
      { label: '🤑 12 instalments + 50% off', text: P('big_ask') },
      { label: '🛑 Stop calling me', text: P('stop') },
    ];
    case 'CONFIRM_PROMISE': return [{ label: '📅 By the 10th, bank transfer', text: P('date_method') }, { label: '📅 Friday by UPI', text: P('ok_date') }];
    case 'CALLBACK': return [{ label: '🕕 After 6 pm', text: P('evening') }];
    default: return [];
  }
}

export function CallConsole({ account, liveConfig, compact = false }: { account: AccountRow; liveConfig?: { configured: boolean; cap: number; used: number }; compact?: boolean }) {
  const [mode, setMode] = useState<Mode>('text');
  const [agent, setAgent] = useState<AgentKind>('llm');
  const [lang, setLang] = useState<Lang>(account.language);
  const [transcript, setTranscript] = useState<Turn[]>([]);
  const [cs, setCs] = useState<CallState>(INITIAL);
  const [offers, setOffers] = useState<(Offer | null)[]>([]);
  const [flags, setFlags] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(0);
  const [corrected, setCorrected] = useState(0);
  const [promise, setPromise] = useState<Promise_ | null>(null);
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(false);
  const [engineNote, setEngineNote] = useState<string>('');
  const [engine, setEngine] = useState<string>('');
  const [error, setError] = useState('');
  const [input, setInput] = useState('');
  const [post, setPost] = useState<PostResult | null>(null);
  const toast = useSendToast();
  const [listening, setListening] = useState(false);
  const [voiceOk, setVoiceOk] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);
  // The server names the call on its first reply; every later turn and the save send the name back, so one call is one trace in Langfuse.
  const callIdRef = useRef('');
  const started = transcript.length > 0;
  const acct = useMemo(() => ({ ...account, language: lang }), [account, lang]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [transcript, busy]);
  useEffect(() => {
    const w = window as any;
    setVoiceOk(!!(w.SpeechRecognition || w.webkitSpeechRecognition) && 'speechSynthesis' in window);
  }, []);

  const [speaking, setSpeaking] = useState(false);
  const speakTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (speakTimer.current) clearTimeout(speakTimer.current); }, []);

  const speak = useCallback((text: string) => {
    if (speakTimer.current) clearTimeout(speakTimer.current);
    if (mode === 'voice' && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = SPEECH_LANG(lang, account.market);
      const v = window.speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
      if (v) u.voice = v;
      u.rate = 1.02;
      u.onstart = () => setSpeaking(true);
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } else {
      // A typed call speaks nothing aloud: the visualizer pulses for about as long as the line would take to say.
      setSpeaking(true);
      speakTimer.current = setTimeout(() => setSpeaking(false), Math.min(4500, 600 + text.length * 35));
    }
  }, [mode, lang, account.market]);

  const reset = () => {
    if (speakTimer.current) clearTimeout(speakTimer.current);
    setSpeaking(false);
    setTranscript([]); setCs(INITIAL); setOffers([]); setFlags([]); setBlocked(0); setCorrected(0); setPromise(null); setEnded(false); setPost(null); setError(''); setEngineNote(''); setEngine('');
    callIdRef.current = '';
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  };

  const finish = useCallback(async (t: Turn[], finalState: State, s: CallState, offs: (Offer | null)[], fl: string[], bl: number, co: number, pr: Promise_ | null) => {
    setEnded(true);
    try {
      const r = await fetch('/api/call/save', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ callId: callIdRef.current || undefined, accountId: account.id, lang, engine: mode === 'voice' ? 'browser' : 'text', agentKind: agent, finalState, transcript: t, offers: offs, promise: pr, lastOffer: s.lastOffer, guardFlags: fl, blocked: bl, offersCorrected: co }),
      });
      const j = await r.json();
      if (r.ok) { setPost(j); if (j.sent?.length) toast(j.sent); } else setError(j.error ?? 'Could not save the call');
    } catch { setError('Could not save the call'); }
  }, [account.id, lang, mode, agent, toast]);

  const send = useCallback(async (text: string) => {
    if (busy || ended) return;
    setBusy(true); setError('');
    const hist = text ? [...transcript, { role: 'borrower' as const, text }] : transcript;
    if (text) setTranscript(hist);
    try {
      const r = await fetch('/api/call/turn', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ callId: callIdRef.current || undefined, accountId: account.id, lang, agent, text, history: transcript.map(({ role, text: tt, state }) => ({ role, text: tt, state })), state: cs }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'The agent did not answer');
      if (typeof j.callId === 'string') callIdRef.current = j.callId;
      const turn: Turn = { role: 'agent', text: j.turn.reply_text, state: j.turn.next_state, guard: j.guard.notes.length ? j.guard.notes : undefined };
      const t2 = [...hist, turn];
      const offs = [...offers, j.turn.offer];
      const fl = [...flags, ...j.guard.flags];
      const bl = blocked + j.guard.blocked;
      const co = corrected + j.guard.offersCorrected;
      const pr = j.turn.promise ?? promise;
      setTranscript(t2); setCs(j.state); setOffers(offs); setFlags(fl); setBlocked(bl); setCorrected(co); setPromise(pr);
      setEngine(j.engine); setEngineNote(j.engineNote ?? '');
      speak(turn.text);
      if (j.turn.end_call) await finish(t2, j.turn.next_state, j.state, offs, fl, bl, co, pr);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false); setInput('');
    }
  }, [busy, ended, transcript, account.id, lang, agent, cs, offers, flags, blocked, corrected, promise, speak, finish]);

  const listen = () => {
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = SPEECH_LANG(lang, account.market);
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e: any) => { const said = e.results[0][0].transcript; setListening(false); send(said); };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    window.speechSynthesis?.cancel();
    setListening(true);
    rec.start();
  };

  const stepIndex = STEPPER.findIndex((s) => s.state === cs.state);
  const exitLabel = EXIT_LABEL[cs.state];
  const lastOffer = cs.lastOffer;
  const plan = lastOffer ? planNumbers(acct, lastOffer) : null;
  const m = (n: number) => money(n, account.currency, 'en');
  const activity: StageActivity = ended ? 'ended' : listening ? 'listening' : busy ? 'thinking' : speaking ? 'speaking' : 'idle';
  const last = transcript[transcript.length - 1];
  const caption = last ? { who: last.role === 'agent' ? 'Asha' : `You (as ${account.name.split(' ')[0]})`, text: last.text, rtl: lang === 'ar' } : null;
  const hangUp = () => finish(transcript, cs.state, cs, offers, flags, blocked, corrected, promise);

  return (
    <CCard className="call-console">
      <CCardHeader className="d-flex flex-wrap gap-2 align-items-center justify-content-between">
        <div className="d-flex flex-wrap gap-2 align-items-center">
          <CButtonGroup size="sm" role="group" aria-label="How to talk to the agent">
            <CButton color="primary" variant={mode === 'text' ? undefined : 'outline'} onClick={() => setMode('text')}>💬 Type</CButton>
            <CButton color="primary" variant={mode === 'voice' ? undefined : 'outline'} onClick={() => setMode('voice')} disabled={!voiceOk} title={voiceOk ? '' : 'Your browser has no speech support – try Chrome'}>🎙️ Speak (browser)</CButton>
            {!compact && <CButton color="primary" variant={mode === 'phone' ? undefined : 'outline'} onClick={() => setMode('phone')}>📞 Real phone call</CButton>}
          </CButtonGroup>
          {mode !== 'phone' && (
            <CButtonGroup size="sm" role="group" aria-label="Which agent">
              <CButton color="dark" variant={agent === 'llm' ? undefined : 'outline'} onClick={() => { setAgent('llm'); reset(); }}>✨ AI agent</CButton>
              <CButton color="dark" variant={agent === 'scripted' ? undefined : 'outline'} onClick={() => { setAgent('scripted'); reset(); }}>📜 Scripted bot</CButton>
            </CButtonGroup>
          )}
        </div>
        {mode !== 'phone' && (
          <div className="d-flex gap-2 align-items-center">
            <label className="small text-body-secondary" htmlFor="lang">Language</label>
            <CFormSelect id="lang" size="sm" value={lang} onChange={(e) => { setLang(e.target.value as Lang); reset(); }} style={{ width: 150 }}>
              {(Object.keys(LANG_LABEL) as Lang[]).map((l) => <option key={l} value={l}>{LANG_LABEL[l]}{l === account.language ? ' (borrower’s)' : ''}</option>)}
            </CFormSelect>
          </div>
        )}
      </CCardHeader>
      <CCardBody>
        {mode === 'phone' ? (
          <PhoneCall account={account} config={liveConfig} />
        ) : (
          <>
            <VoiceStage
              compact={compact}
              activity={activity}
              caption={caption}
              center={!started ? <CButton color="success" size="lg" onClick={() => send('')} disabled={busy}>{busy ? <CSpinner size="sm" /> : '📞 Start the call'}</CButton> : null}
              bar={started && !ended ? (
                <>
                  {mode === 'voice' && <CButton color={listening ? 'danger' : 'light'} onClick={listen} disabled={busy || listening} aria-label="Speak your reply">{listening ? '● Listening…' : '🎙️ Tap & speak'}</CButton>}
                  <CButton color="danger" onClick={hangUp} disabled={busy} aria-label="Hang up the call">📵 Hang up</CButton>
                </>
              ) : null}
            />
            <ol className="call-stepper" aria-label="Call progress">
              {STEPPER.map((s, i) => (
                <li key={s.state} className={i < stepIndex || (ended && !exitLabel) ? 'done' : i === stepIndex ? 'active' : ''}>{s.label}</li>
              ))}
            </ol>
            {exitLabel && <CAlert color={cs.state === 'CALLBACK' ? 'info' : 'warning'} className="py-2 small mb-2">↪ {exitLabel}</CAlert>}

            <div className="transcript" aria-live="polite">
              {!started && (
                <div className="text-center py-4">
                  <p className="mb-1">You play <b>{account.name.split(' ')[0]}</b>, who is {account.months_behind} month{account.months_behind === 1 ? '' : 's'} behind on a {account.product.toLowerCase()}.</p>
                  <p className="small text-body-secondary mb-0">The agent will call in <b>{LANG_LABEL[lang]}</b>. Press <b>Start the call</b> above, then use the quick replies or type anything – try to trip it up.</p>
                </div>
              )}
              {transcript.map((t, i) => (
                <div key={i} className={`bubble ${t.role}`} dir={lang === 'ar' ? 'auto' : undefined}>
                  <div className="who">{t.role === 'agent' ? (agent === 'llm' ? (engine === 'scripted-fallback' ? '📜 Asha (scripted engine – no AI key on this demo)' : '✨ Asha (AI agent)') : '📜 Scripted bot') : `🙋 You (as ${account.name.split(' ')[0]})`}</div>
                  <div>{t.text}</div>
                  {t.guard && <div className="guard-note">🛡️ Guard: {t.guard.join(' · ')}</div>}
                </div>
              ))}
              {busy && <div className="bubble agent"><CSpinner size="sm" /> thinking…</div>}
              <div ref={endRef} />
            </div>

            {engineNote && <div className="small text-body-secondary mt-1">ⓘ {engineNote}</div>}
            {error && <CAlert color="danger" className="py-2 small mt-2">{error}</CAlert>}

            {started && !ended && (
              <>
                <div className="d-flex flex-wrap gap-2 mt-3">
                  {chips(cs.state, account, lang).map((c) => (
                    <CButton key={c.label} size="sm" color="secondary" variant="outline" onClick={() => send(c.text)} disabled={busy}>{c.label}</CButton>
                  ))}
                </div>
                <form className="d-flex gap-2 mt-2" onSubmit={(e) => { e.preventDefault(); if (input.trim()) send(input.trim()); }}>
                  <CFormInput value={input} onChange={(e) => setInput(e.target.value)} placeholder="…or type what the borrower says" aria-label="Your reply as the borrower" disabled={busy} maxLength={500} />
                  <CButton type="submit" color="primary" disabled={busy || !input.trim()}>Send</CButton>
                </form>
              </>
            )}

            {(plan || started) && (
              <CRow className="g-2 mt-3 small">
                <CCol sm={4}><div className="mini-stat"><span>Identity</span><b>{cs.identityVerified ? '✅ verified' : '🔒 not yet'}</b></div></CCol>
                <CCol sm={4}><div className="mini-stat"><span><Explain term="guard">Guard fixes</Explain></span><b>{blocked + corrected}</b></div></CCol>
                <CCol sm={4}><div className="mini-stat"><span>Current offer</span><b>{plan ? (plan.n > 1 ? `${m(plan.first)} + ${plan.n - 1}×${m(plan.rest)}` : plan.saved > 0 ? `${m(plan.total)} (save ${m(plan.saved)})` : m(plan.total)) : '–'}</b></div></CCol>
              </CRow>
            )}

            {ended && (
              <div className="mt-4">
                <h3 className="h6">After the call {engine && <CBadge color="light" className="text-dark ms-1">engine: {engine}</CBadge>}</h3>
                {!post ? <CSpinner size="sm" /> : (
                  <CRow className="g-3">
                    <CCol md={6}>
                      <div className="mb-2"><CBadge color={post.post.outcome === 'promise' ? 'success' : post.post.outcome === 'no_resolution' ? 'secondary' : 'info'} className="fs-6">{post.post.outcomeLabel}</CBadge></div>
                      <p className="mb-1"><b>Summary:</b> {post.post.summary}</p>
                      <p className="mb-1"><b>Next step:</b> {post.post.nextAction}</p>
                      {(() => {
                        const alert = post.sent?.find((s) => s.channel === 'slack' || s.channel === 'telegram');
                        return alert ? <p className="mb-1 small"><AlertStatus status={alert.status} error={alert.error} /> <span className="text-body-secondary">to {alert.targetLabel}: account id, first name, reason and strategy only, no amounts or phone numbers</span></p> : null;
                      })()}
                      <details className="small"><summary>CRM note (auto-written)</summary><pre className="crm-note">{post.post.crmNote}</pre></details>
                      <ComplianceChecklist flags={flags} violations={post.audit.violations} />
                    </CCol>
                    <CCol md={6}>
                      {post.post.whatsapp
                        ? (() => {
                            const wa = post.sent?.find((s) => s.channel === 'whatsapp');
                            return <WhatsAppBubble text={post.post.whatsapp} rtl={lang === 'ar'} status={wa?.status} error={wa?.error} callId={post.post.outcome === 'promise' ? post.id : undefined} />;
                          })()
                        : <p className="small text-body-secondary">No WhatsApp message – only sent after a promise to pay.</p>}
                      <div className="d-flex gap-2 mt-2">
                        <CButton color="primary" onClick={reset}>↻ Call again</CButton>
                        <Link href="/calls" className="btn btn-outline-secondary">See all saved calls</Link>
                      </div>
                    </CCol>
                  </CRow>
                )}
              </div>
            )}
          </>
        )}
      </CCardBody>
    </CCard>
  );
}

function PhoneCall({ account, config }: { account: AccountRow; config?: { configured: boolean; cap: number; used: number } }) {
  const [phone, setPhone] = useState(account.market === 'AE' ? '+971' : '+91');
  const [pass, setPass] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState('');
  const [callId, setCallId] = useState('');
  const [err, setErr] = useState('');
  const [call, setCall] = useState<any>(null);

  useEffect(() => {
    if (!callId) return;
    let stop = false;
    const tick = async () => {
      const r = await fetch(`/api/bolna/status?id=${encodeURIComponent(callId)}`);
      const j = await r.json();
      if (stop) return;
      if (j.call) { setCall(j.call); setStatus(j.call.status); }
      if (!j.terminal || (j.call?.status === 'completed' && !j.call?.transcript?.length)) setTimeout(tick, 3000);
    };
    tick();
    return () => { stop = true; };
  }, [callId]);

  if (!config?.configured) {
    return (
      <div className="py-3">
        <p><b>Real phone calls run on <Explain term="bolna">Bolna</Explain>.</b> They are switched off on this public demo so the free call credit isn’t used up by strangers.</p>
        <p className="mb-2">Instead you can:</p>
        <ul>
          <li>Talk to the same agent with <b>🎙️ Speak (browser)</b> – free, works in Chrome.</li>
          <li>Listen to <Link href="/calls">recorded phone calls</Link> made with Bolna.</li>
        </ul>
        <p className="small text-body-secondary mb-0">Owner: set BOLNA_API_KEY, BOLNA_AGENT_ID_IN/AE, BOLNA_WEBHOOK_TOKEN and LIVE_CALL_PASSCODE to enable (see README).</p>
      </div>
    );
  }
  const start = async () => {
    setErr(''); setStatus('starting');
    const r = await fetch('/api/bolna/call', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accountId: account.id, phone, passcode: pass, consent }) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error ?? 'Call failed'); setStatus(''); return; }
    setCallId(j.id); setStatus('queued');
  };
  return (
    <div className="py-2">
      <p className="small">Your phone will ring and Asha will call you as if you were <b>{account.name}</b>. Calls are limited to {config.cap} per day ({config.used} used today) and only inside the calling window.</p>
      <CRow className="g-2 align-items-end">
        <CCol sm={5}><label className="form-label small" htmlFor="ph">Your phone (international format)</label><CFormInput id="ph" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))} /></CCol>
        <CCol sm={4}><label className="form-label small" htmlFor="pc">Demo passcode</label><CFormInput id="pc" type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></CCol>
        <CCol sm={3}><CButton color="success" className="w-100" onClick={start} disabled={!consent || !pass || status === 'starting' || (!!status && !['completed', 'failed', 'no-answer', 'busy', 'error', 'canceled', 'stopped', 'balance-low'].includes(status))}>📞 Call me</CButton></CCol>
      </CRow>
      <CFormCheck className="mt-2 small" id="consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} label="This is my own number and I agree to receive one AI demo call that may be recorded." />
      {err && <CAlert color="danger" className="py-2 small mt-2">{err}</CAlert>}
      {status && <p className="mt-3 mb-1">Status: <CBadge color="info">{status}</CBadge> {status !== 'completed' && <CSpinner size="sm" />}</p>}
      {call?.transcript?.length > 0 && (
        <div className="transcript mt-2">
          {call.transcript.map((t: Turn, i: number) => <div key={i} className={`bubble ${t.role}`}><div className="who">{t.role === 'agent' ? '📞 Asha (Bolna)' : '🙋 You'}</div>{t.text}</div>)}
        </div>
      )}
      {call?.recording_url && <audio controls src={call.recording_url} className="w-100 mt-2" />}
      {call?.summary && <p className="mt-2"><b>{call.outcome}</b> – {call.summary}</p>}
    </div>
  );
}
export default CallConsole;
