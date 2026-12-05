/** Persisting calls (live, arena, Bolna) and the daily live-call quota. */
import { query } from '@/lib/db';
import type { ArenaResult } from './arena';
import type { Outcome, Turn } from './types';

/** How a follow-up message went. 'sending' is the short-lived claim that keeps a repeated webhook from sending it twice. */
export type DeliveryState = 'sent' | 'mocked' | 'failed' | 'sending';

export interface CallRow {
  id: string; account_id: string; source: string; engine: string; agent_kind: string; persona: string | null; language: string; status: string;
  transcript: Turn[]; outcome: Outcome | null; promise_amount: number | null; promise_date: string | null; promise_method: string | null;
  objection: string | null; sentiment: string | null; compliance_flags: string[]; blocked_replies: number; offers_corrected: number; turns: number;
  summary: string | null; crm_note: string | null; whatsapp: string | null; next_action: string | null; bolna_execution_id: string | null;
  recording_url: string | null; cost_usd: number | null; created_at: string; name?: string; currency?: string;
  /** null = nothing attempted: no promise (WhatsApp), not an escalation (alert), or an arena run. */
  whatsapp_status: DeliveryState | null; whatsapp_error: string | null; whatsapp_outbox_id: number | null;
  escalation_status: DeliveryState | null; escalation_error: string | null; escalation_outbox_id: number | null;
}

export const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export async function insertCall(c: Partial<CallRow> & { account_id: string; source: string; engine: string; agent_kind: string; language: string }): Promise<string> {
  const id = c.id ?? newId('call');
  await query(
    `INSERT INTO calls (id, account_id, source, engine, agent_kind, persona, language, status, transcript, outcome, promise_amount, promise_date, promise_method,
      objection, sentiment, compliance_flags, blocked_replies, offers_corrected, turns, summary, crm_note, whatsapp, next_action, bolna_execution_id, recording_url, cost_usd)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
    [id, c.account_id, c.source, c.engine, c.agent_kind, c.persona ?? null, c.language, c.status ?? 'completed', JSON.stringify(c.transcript ?? []), c.outcome ?? null,
      c.promise_amount ?? null, c.promise_date ?? null, c.promise_method ?? null, c.objection ?? null, c.sentiment ?? null, JSON.stringify(c.compliance_flags ?? []),
      c.blocked_replies ?? 0, c.offers_corrected ?? 0, c.turns ?? 0, c.summary ?? null, c.crm_note ?? null, c.whatsapp ?? null, c.next_action ?? null,
      c.bolna_execution_id ?? null, c.recording_url ?? null, c.cost_usd ?? null],
  );
  return id;
}

export async function saveArenaResult(r: ArenaResult): Promise<string> {
  return insertCall({
    id: r.callId, account_id: r.accountId, source: 'arena', engine: r.engine, agent_kind: r.agent, persona: r.personaId, language: r.language, transcript: r.transcript,
    outcome: r.outcome, promise_amount: r.promise?.amount, promise_date: r.promise?.date, promise_method: r.promise?.method,
    compliance_flags: [...new Set([...r.guardFlags, ...r.audit.violations])], blocked_replies: r.blocked, offers_corrected: r.offersCorrected, turns: r.turns,
    summary: r.post.summary, crm_note: r.post.crmNote, whatsapp: r.post.whatsapp, next_action: r.post.nextAction,
  });
}

function parse(r: any): CallRow {
  return {
    ...r,
    transcript: JSON.parse(r.transcript || '[]'),
    compliance_flags: JSON.parse(r.compliance_flags || '[]'),
    promise_amount: r.promise_amount === null ? null : Number(r.promise_amount),
    cost_usd: r.cost_usd === null ? null : Number(r.cost_usd),
    blocked_replies: Number(r.blocked_replies), offers_corrected: Number(r.offers_corrected), turns: Number(r.turns),
    whatsapp_status: r.whatsapp_status ?? null, whatsapp_error: r.whatsapp_error ?? null,
    whatsapp_outbox_id: r.whatsapp_outbox_id === null || r.whatsapp_outbox_id === undefined ? null : Number(r.whatsapp_outbox_id),
    escalation_status: r.escalation_status ?? null, escalation_error: r.escalation_error ?? null,
    escalation_outbox_id: r.escalation_outbox_id === null || r.escalation_outbox_id === undefined ? null : Number(r.escalation_outbox_id),
    created_at: String(r.created_at),
  };
}

export async function listCalls(opts: { source?: string; limit?: number } = {}): Promise<CallRow[]> {
  const rows = await query<any>(
    `SELECT c.*, a.name, a.currency FROM calls c LEFT JOIN accounts a ON a.id = c.account_id
     ${opts.source ? 'WHERE c.source = $2' : ''} ORDER BY c.created_at DESC LIMIT $1`,
    opts.source ? [opts.limit ?? 100, opts.source] : [opts.limit ?? 100],
  );
  return rows.map(parse);
}

export async function getCall(id: string): Promise<CallRow | null> {
  const [r] = await query<any>(`SELECT c.*, a.name, a.currency FROM calls c LEFT JOIN accounts a ON a.id = c.account_id WHERE c.id = $1`, [id]);
  return r ? parse(r) : null;
}

export async function callByExecution(execId: string): Promise<CallRow | null> {
  const [r] = await query<any>(`SELECT * FROM calls WHERE bolna_execution_id = $1`, [execId]);
  return r ? parse(r) : null;
}

export async function updateCall(id: string, patch: Partial<CallRow>): Promise<void> {
  const keys = Object.keys(patch) as (keyof CallRow)[];
  if (!keys.length) return;
  const vals = keys.map((k) => (k === 'transcript' || k === 'compliance_flags' ? JSON.stringify(patch[k]) : patch[k]));
  await query(`UPDATE calls SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...vals]);
}

export async function latestBolnaCallFor(accountId: string): Promise<CallRow | null> {
  const [r] = await query<any>(`SELECT * FROM calls WHERE account_id = $1 AND source = 'bolna' ORDER BY created_at DESC LIMIT 1`, [accountId]);
  return r ? parse(r) : null;
}

/** Daily cap on real phone calls so the free Bolna credit can't be drained. Returns false when the cap is hit. */
export async function takeQuota(cap: number): Promise<{ ok: boolean; used: number }> {
  const day = new Date().toISOString().slice(0, 10);
  await query(`INSERT INTO live_call_quota (day, used) VALUES ($1, 0) ON CONFLICT (day) DO NOTHING`, [day]);
  const rows = await query<{ used: number }>(`UPDATE live_call_quota SET used = used + 1 WHERE day = $1 AND used < $2 RETURNING used`, [day, cap]);
  if (!rows.length) {
    const [r] = await query<{ used: number }>(`SELECT used FROM live_call_quota WHERE day = $1`, [day]);
    return { ok: false, used: Number(r?.used ?? cap) };
  }
  return { ok: true, used: Number(rows[0].used) };
}

export async function quotaUsed(): Promise<number> {
  const [r] = await query<{ used: number }>(`SELECT used FROM live_call_quota WHERE day = $1`, [new Date().toISOString().slice(0, 10)]);
  return Number(r?.used ?? 0);
}
