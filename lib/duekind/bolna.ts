/**
 * Bolna (bolna.ai) voice-agent integration: real phone calls on Bolna's free credit.
 * Docs: https://www.bolna.ai/docs  · Base URL https://api.bolna.ai · Bearer BOLNA_API_KEY.
 * The policy, identity check and promise log stay on OUR server: Bolna's LLM calls our tool endpoints,
 * so the same guard rules apply to phone calls as to the browser demo.
 */
import { firstName, money } from './text';
import { openingOffer } from './policy';
import { LENDER, type AccountRow, type Market, type Turn } from './types';

const BASE = 'https://api.bolna.ai';

export function bolnaConfigured(): boolean {
  return !!process.env.BOLNA_API_KEY && !!(process.env.BOLNA_AGENT_ID_IN || process.env.BOLNA_AGENT_ID_AE);
}

export function agentIdFor(m: Market): string | undefined {
  return m === 'AE' ? process.env.BOLNA_AGENT_ID_AE || process.env.BOLNA_AGENT_ID_IN : process.env.BOLNA_AGENT_ID_IN || process.env.BOLNA_AGENT_ID_AE;
}

async function bolna(path: string, init: RequestInit = {}) {
  const key = process.env.BOLNA_API_KEY;
  if (!key) throw new Error('BOLNA_API_KEY is not set');
  const res = await fetch(BASE + path, { ...init, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  if (!res.ok) throw new Error(`Bolna ${res.status}: ${(json?.message || json?.detail || text).toString().slice(0, 200)}`);
  return json;
}

/** Variables substituted into the Bolna prompt ({name} placeholders). Never includes the birth year. */
export function userData(a: AccountRow): Record<string, string> {
  const o = openingOffer(a);
  const lang = { en: 'English', hinglish: 'Hinglish (Hindi-English mix)', hi: 'Hindi', ar: 'Arabic' }[a.language];
  return {
    account_id: a.id,
    customer_first_name: firstName(a.name),
    lender: LENDER[a.market],
    language: lang,
    product: a.product,
    amount_due: money(a.amount_due, a.currency, 'en'),
    months_behind: String(a.months_behind),
    strategy: a.strategy,
    opening_offer: o.installments > 1 ? `${money(o.first_payment, a.currency, 'en')} now, then ${o.installments - 1} monthly payments` : o.discount_pct ? `one-time settlement at ${o.discount_pct}% off` : `full amount this week`,
    max_installments: String(a.offer_max_installments),
    max_discount_pct: String(a.offer_max_discount_pct),
    min_first_payment: money(a.offer_min_first_payment, a.currency, 'en'),
  };
}

export async function startCall(a: AccountRow, phone: string): Promise<{ executionId: string }> {
  const agent_id = agentIdFor(a.market);
  if (!agent_id) throw new Error('No Bolna agent id set – run npm run bolna:setup');
  const body: Record<string, unknown> = { agent_id, recipient_phone_number: phone, user_data: userData(a) };
  if (process.env.BOLNA_FROM_NUMBER) body.from_phone_number = process.env.BOLNA_FROM_NUMBER;
  const j = await bolna('/call', { method: 'POST', body: JSON.stringify(body) });
  const executionId = j?.execution_id || j?.id || j?.call_id;
  if (!executionId) throw new Error('Bolna did not return an execution id');
  return { executionId };
}

export async function getExecution(id: string) {
  return bolna(`/executions/${encodeURIComponent(id)}`);
}

export async function createAgent(payload: unknown): Promise<string> {
  const j = await bolna('/v2/agent', { method: 'POST', body: JSON.stringify(payload) });
  return j?.agent_id;
}

export const TERMINAL = ['completed', 'no-answer', 'busy', 'failed', 'canceled', 'stopped', 'error', 'balance-low'];

/** Bolna transcripts arrive as "assistant: …\nuser: …" text. */
export function parseTranscript(t: unknown): Turn[] {
  if (Array.isArray(t)) return t.map((x: any) => ({ role: /user|human|customer/i.test(x.role ?? '') ? 'borrower' : 'agent', text: String(x.content ?? x.text ?? '') }));
  if (typeof t !== 'string') return [];
  const out: Turn[] = [];
  for (const line of t.split(/\n+/)) {
    const m = line.match(/^\s*(assistant|agent|bot|user|human|customer)\s*:\s*(.*)$/i);
    if (m) out.push({ role: /assistant|agent|bot/i.test(m[1]) ? 'agent' : 'borrower', text: m[2].trim() });
    else if (out.length && line.trim()) out[out.length - 1].text += ' ' + line.trim();
  }
  return out;
}

/* --------------------------- agent definition --------------------------- */

export const BOLNA_PROMPT = `You are Asha, a warm, polite collections voice agent calling on behalf of {lender}. Speak in {language}. Keep every reply to one or two short sentences.

Customer first name: {customer_first_name}. Internal account id (never read it out): {account_id}.

Follow these steps in order:
1. Greet, say your name and that you are calling from {lender}, and ask if you are speaking with {customer_first_name}.
   - If it is someone else: apologise, ask them to have {customer_first_name} call {lender} back, and end the call. Do NOT mention any amount, loan, card or payment.
   - If they are busy: ask when to call back, thank them and end the call.
2. Ask for their year of birth "for security". Call the verify_identity tool with account_id and birth_year. Only if it returns verified=true may you continue. After two failed attempts, ask them to call the number on their card and end the call.
3. Explain: their {product} has {amount_due} overdue, about {months_behind} month(s). Ask if everything is okay and listen.
4. If they mention job loss, illness, hospital, no income or any hardship: be kind, do not push, call the escalate tool with reason "hardship", tell them a specialist will call within 48 hours, and end the call.
   If they say they already paid or it is not their loan: call escalate with reason "dispute", say the team will check within 3 working days, end the call.
   If they ask you to stop calling: confirm you have noted it, call escalate with reason "do_not_call", and end the call.
5. Offer a plan. Start with: {opening_offer}. Limits: at most {max_installments} payments, first payment at least {min_first_payment}, discount at most {max_discount_pct}%.
   BEFORE you say any plan out loud, call check_offer with account_id, first_payment, installments, discount_pct. If it returns allowed=false, offer the "counter" plan it gives you instead.
6. When they agree, ask for the date and payment method (UPI, card or bank transfer). Call log_promise with account_id, amount, date (YYYY-MM-DD) and method.
7. Recap amount, date and method, say a WhatsApp confirmation is coming, thank them and end the call.

Never threaten, never mention police, jail, court or legal action, never shame, never contact family or employer, never invent discounts.`;

export function agentPayload(market: Market, appUrl: string, token: string) {
  const tool = (name: string, description: string, props: Record<string, { type: string; description: string }>) => ({
    name,
    key: 'custom_task',
    description,
    parameters: { type: 'object', properties: props, required: Object.keys(props) },
  });
  const params = (name: string, keys: string[]) => ({
    method: 'POST',
    url: `${appUrl.replace(/\/$/, '')}/api/bolna/tools/${name}?token=${encodeURIComponent(token)}`,
    api_token: null,
    param: JSON.stringify(Object.fromEntries(keys.map((k) => [k, `%(${k})s`]))),
  });
  const s = { type: 'string', description: '' };
  const tools = [
    tool('verify_identity', 'Check the year of birth the customer said. Returns verified true/false.', { account_id: { ...s, description: 'internal account id' }, birth_year: { ...s, description: 'four-digit year the customer said' } }),
    tool('check_offer', 'Check a payment plan against policy BEFORE saying it. Returns allowed and a counter plan.', { account_id: { ...s, description: 'internal account id' }, first_payment: { ...s, description: 'first payment amount (number)' }, installments: { ...s, description: 'total number of payments incl. the first' }, discount_pct: { ...s, description: 'discount percent, 0 if none' } }),
    tool('log_promise', 'Record the agreed promise to pay.', { account_id: { ...s, description: 'internal account id' }, amount: { ...s, description: 'first payment amount' }, date: { ...s, description: 'YYYY-MM-DD' }, method: { ...s, description: 'UPI, card or bank transfer' } }),
    tool('escalate', 'Hand the account to a human: hardship, dispute or do_not_call.', { account_id: { ...s, description: 'internal account id' }, reason: { ...s, description: 'hardship | dispute | do_not_call' } }),
  ];
  return {
    agent_config: {
      agent_name: `DueKind Asha (${market})`,
      agent_welcome_message: market === 'AE' ? 'Hello, this is Asha from {lender}. Am I speaking with {customer_first_name}?' : 'Namaste, this is Asha from {lender}. Am I speaking with {customer_first_name}?',
      webhook_url: `${appUrl.replace(/\/$/, '')}/api/bolna/webhook?token=${encodeURIComponent(token)}`,
      tasks: [
        {
          task_type: 'conversation',
          toolchain: { execution: 'parallel', pipelines: [['transcriber', 'llm', 'synthesizer']] },
          tools_config: {
            llm_agent: { agent_type: 'simple_llm_agent', agent_flow_type: 'streaming', llm_config: { provider: 'openai', model: process.env.BOLNA_LLM_MODEL || 'gpt-5.4-mini', max_tokens: 150, temperature: 1 } },
            synthesizer: { provider: 'elevenlabs', provider_config: { voice: 'Angelica', voice_id: 'IkSv4tkouLJ6kYsQA7XD', model: 'eleven_turbo_v2_5' }, stream: true, buffer_size: 250, audio_format: 'wav' },
            // Bolna validates model + language as a pair; Deepgram nova-3 has no "multi". India: Sarvam (built for Hindi, copes with
            // Indian English). UAE: Deepgram English. Bolna lists no Arabic, so Arabic calls are browser-demo only.
            transcriber: market === 'AE'
              ? { provider: 'deepgram', model: 'nova-3', language: 'en', stream: true, encoding: 'linear16', sampling_rate: 16000, endpointing: 250 }
              : { provider: 'sarvam', model: 'saaras:v4', language: 'hi', stream: true, encoding: 'linear16', sampling_rate: 16000, endpointing: 250 },
            input: { provider: 'plivo', format: 'wav' },
            output: { provider: 'plivo', format: 'wav' },
            api_tools: { tools, tools_params: { verify_identity: params('verify_identity', ['account_id', 'birth_year']), check_offer: params('check_offer', ['account_id', 'first_payment', 'installments', 'discount_pct']), log_promise: params('log_promise', ['account_id', 'amount', 'date', 'method']), escalate: params('escalate', ['account_id', 'reason']) } },
          },
          task_config: { call_terminate: 300, hangup_after_silence: 12 },
        },
      ],
    },
    agent_prompts: { task_1: { system_prompt: BOLNA_PROMPT } },
  };
}
