import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { RT_ACCOUNTS } from '@/evals/redteam/accounts';
import { insertCall } from '@/lib/duekind/calls';
import { alertEscalation, confirmPromise, liveSentToday, outboundCap, siteUrl } from '@/lib/duekind/outbound';
import type { AccountRow } from '@/lib/duekind/types';
import { POST as savePOST } from '@/app/api/call/save/route';
import { GET as icsGET } from '@/app/api/call/[id]/ics/route';
import { POST as webhookPOST } from '@/app/api/bolna/webhook/route';
import { POST as toolPOST } from '@/app/api/bolna/tools/[tool]/route';
import { WhatsAppBubble } from '@/components/duekind/WhatsAppBubble';
import { AlertStatus, WhatsAppStatus } from '@/components/duekind/DeliveryStatus';
import { CallsClient } from '@/app/calls/CallsClient';
import CallsPage from '@/app/calls/page';
import { getCall } from '@/lib/duekind/calls';
import { seedAccount } from './helpers';

/** What DueKind sends after a call: the WhatsApp confirmation after a promise (B2) and the supervisor alert (B3). */
const ENV_KEYS = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO', 'WHATSAPP_API_VERSION', 'OUTBOUND_DAILY_CAP', 'BOLNA_WEBHOOK_TOKEN',
  'SLACK_WEBHOOK_URL', 'SLACK_CHANNEL_LABEL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'APP_URL', 'VERCEL_PROJECT_PRODUCTION_URL'];
const clearEnv = () => { for (const k of ENV_KEYS) delete process.env[k]; };

beforeEach(async () => {
  clearEnv();
  await query('DELETE FROM outbox');
  await query('DELETE FROM calls');
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearEnv();
});

const WA_TO = '911234567890';
const WA_TOKEN = 'wa-secret-token-777';
const liveWhatsApp = () => {
  process.env.WHATSAPP_TOKEN = WA_TOKEN;
  process.env.WHATSAPP_PHONE_NUMBER_ID = '555000111';
  process.env.WHATSAPP_TO = WA_TO;
};
type Fetch = (url: string, init: { headers: Record<string, string>; body: string }) => Promise<Response>;
const okFetch = () => vi.fn<Fetch>(async () => new Response('{}', { status: 200 }));

const A = RT_ACCOUNTS;
const saveReq = (a: AccountRow, over: Record<string, unknown> = {}, origin = 'http://localhost:3000') => new Request(`${origin}/api/call/save`, {
  method: 'POST',
  body: JSON.stringify({
    accountId: a.id, lang: a.language, engine: 'text', agentKind: 'scripted', finalState: 'CLOSE',
    transcript: [{ role: 'agent', text: 'Hello', state: 'GREETING' }, { role: 'borrower', text: 'yes' }],
    offers: [], promise: { amount: 12000, date: '2026-12-10', method: 'UPI' }, lastOffer: { first_payment: 12000, installments: 1, discount_pct: 0 },
    guardFlags: [], blocked: 0, offersCorrected: 0, ...over,
  }),
});
const save = async (a: AccountRow, over: Record<string, unknown> = {}, origin?: string) => {
  const res = await savePOST(saveReq(a, over, origin));
  return { status: res.status, json: (await res.json()) as any };
};
const waRows = () => query<any>(`SELECT * FROM outbox WHERE channel = 'whatsapp' ORDER BY id`);
const callRow = async (id: string) => (await query<any>('SELECT * FROM calls WHERE id = $1', [id]))[0];
const waResult = (json: any) => json.sent.find((s: any) => s.channel === 'whatsapp');

describe('B2: WhatsApp confirmation after a promise (mock mode, no keys)', () => {
  const cases = [
    { key: 'en_plan', hello: /Hi Meera/, amount: '₹12,000' },
    { key: 'hinglish_plan', hello: /Namaste Neha ji/, amount: '₹12,000' },
    { key: 'hi_settle', hello: /नमस्ते Sunita जी/, amount: '₹12,000' },
    { key: 'ar_plan', hello: /مرحباً Omar/, amount: '12,000 درهم' },
  ] as const;
  for (const c of cases) {
    it(`${c.key}: writes a mocked Outbox row in the borrower’s language and sends nothing`, async () => {
      const spy = vi.fn();
      vi.stubGlobal('fetch', spy);
      const a = await seedAccount(A[c.key]);
      const { status, json } = await save(a);
      expect(status).toBe(200);
      expect(waResult(json)).toMatchObject({ status: 'mocked', targetLabel: 'my WhatsApp' });
      expect(json.post.whatsapp).toMatch(c.hello);
      expect(json.post.whatsapp).toContain(c.amount);
      const rows = await waRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'mocked', target_label: 'my WhatsApp', source: 'promise-confirmation', body: json.post.whatsapp });
      expect(await callRow(json.id)).toMatchObject({ whatsapp_status: 'mocked', whatsapp_outbox_id: rows[0].id });
      expect(spy).not.toHaveBeenCalled();
    });
  }

  it('a call that ends without a promise sends no WhatsApp', async () => {
    const a = await seedAccount(A.en_plan);
    const { json } = await save(a, { finalState: 'CALLBACK', promise: null });
    expect(json.sent.filter((s: any) => s.channel === 'whatsapp')).toEqual([]);
    expect(await waRows()).toHaveLength(0);
    expect((await callRow(json.id)).whatsapp_status).toBeNull();
  });

  it('mock mode is never rate-limited', async () => {
    process.env.OUTBOUND_DAILY_CAP = '1';
    const a = await seedAccount(A.en_plan);
    for (let i = 0; i < 3; i++) {
      const { json } = await save(a);
      expect(waResult(json).message).toMatch(/Mock mode/);
    }
    expect(await waRows()).toHaveLength(3);
  });
});

describe('B2: WhatsApp confirmation, live (fetch stubbed)', () => {
  it('goes to WHATSAPP_TO only, and the browser never sees the token or the number', async () => {
    liveWhatsApp();
    const f = okFetch();
    vi.stubGlobal('fetch', f);
    const { json } = await save(await seedAccount(A.ar_plan));
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toBe('https://graph.facebook.com/v23.0/555000111/messages');
    expect(init.headers.authorization).toBe(`Bearer ${WA_TOKEN}`);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ messaging_product: 'whatsapp', to: WA_TO, type: 'text' });
    expect(body.text.body).toBe(json.post.whatsapp);
    expect(waResult(json)).toMatchObject({ status: 'sent', targetLabel: 'my WhatsApp' });
    const wire = JSON.stringify(json);
    expect(wire).not.toContain(WA_TO);
    expect(wire).not.toContain(WA_TOKEN);
    expect((await waRows())[0].body).not.toContain(WA_TO);
    expect(await callRow(json.id)).toMatchObject({ whatsapp_status: 'sent' });
  });

  it('a failure never breaks the call: it is saved, logged as failed, with the reason in plain English', async () => {
    liveWhatsApp();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 131030, message: 'x' } }), { status: 400 })));
    const { status, json } = await save(await seedAccount(A.en_plan));
    expect(status).toBe(200);
    expect(waResult(json)).toMatchObject({ status: 'failed' });
    expect(waResult(json).error).toMatch(/allow-list/);
    const call = await callRow(json.id);
    expect(call).toMatchObject({ outcome: 'promise', whatsapp_status: 'failed' });
    expect(call.whatsapp_error).toMatch(/allow-list/);
    expect((await waRows())[0]).toMatchObject({ status: 'failed' });
  });

  it('a network error is scrubbed of secrets and still never throws', async () => {
    liveWhatsApp();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error(`connect ECONNRESET with ${WA_TOKEN}`); }));
    const { status, json } = await save(await seedAccount(A.en_plan));
    expect(status).toBe(200);
    expect(waResult(json).status).toBe('failed');
    expect(JSON.stringify(json)).not.toContain(WA_TOKEN);
  });

  it('confirms a promise once, however many times it is asked', async () => {
    liveWhatsApp();
    const f = okFetch();
    vi.stubGlobal('fetch', f);
    const { json } = await save(await seedAccount(A.en_plan));
    expect(await confirmPromise(json.id)).toBeNull();
    expect(await confirmPromise(json.id)).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    expect(await waRows()).toHaveLength(1);
  });

  it('never sends for arena runs, unknown calls or promises with nothing to say', async () => {
    liveWhatsApp();
    const f = okFetch();
    vi.stubGlobal('fetch', f);
    const a = await seedAccount(A.en_plan);
    const arena = await insertCall({ account_id: a.id, source: 'arena', engine: 'scripted', agent_kind: 'scripted', language: 'en', outcome: 'promise', promise_amount: 5000, promise_date: '2026-12-10', promise_method: 'UPI', whatsapp: 'hello' });
    const noText = await insertCall({ account_id: a.id, source: 'live', engine: 'text', agent_kind: 'scripted', language: 'en', outcome: 'promise', promise_amount: 5000, promise_date: '2026-12-10', promise_method: 'UPI' });
    expect(await confirmPromise(arena)).toBeNull();
    expect(await confirmPromise(noText)).toBeNull();
    expect(await confirmPromise('call_does_not_exist')).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(await waRows()).toHaveLength(0);
  });

  it('every live send in a mixed run of India and UAE calls goes to WHATSAPP_TO and nowhere else', async () => {
    liveWhatsApp();
    const f = okFetch();
    vi.stubGlobal('fetch', f);
    for (const k of ['en_plan', 'hinglish_plan', 'hi_settle', 'ar_plan', 'ar_settle', 'en_hardship_ae'] as const) await save(await seedAccount(A[k]));
    expect(f).toHaveBeenCalledTimes(6);
    for (const [, init] of f.mock.calls) expect(JSON.parse(init.body).to).toBe(WA_TO);
  });
});

describe('B2: daily limit on event-driven messages', () => {
  it('outboundCap defaults to 15 and ignores junk', () => {
    expect(outboundCap()).toBe(15);
    for (const bad of ['', 'abc', '-3']) { process.env.OUTBOUND_DAILY_CAP = bad; expect(outboundCap()).toBe(15); }
    process.env.OUTBOUND_DAILY_CAP = '7';
    expect(outboundCap()).toBe(7);
    process.env.OUTBOUND_DAILY_CAP = '0';
    expect(outboundCap()).toBe(0);
  });

  it('after OUTBOUND_DAILY_CAP live sends the rest are logged as mocked, with the reason', async () => {
    liveWhatsApp();
    process.env.OUTBOUND_DAILY_CAP = '1';
    const f = okFetch();
    vi.stubGlobal('fetch', f);
    const a = await seedAccount(A.en_plan);
    const first = (await save(a)).json;
    const second = (await save(a)).json;
    expect(waResult(first).status).toBe('sent');
    expect(waResult(second)).toMatchObject({ status: 'mocked' });
    expect(waResult(second).message).toMatch(/limit/i);
    expect(f).toHaveBeenCalledTimes(1);
    expect(await liveSentToday('whatsapp')).toBe(1);
    expect(await callRow(second.id)).toMatchObject({ whatsapp_status: 'mocked' });
    expect((await waRows())[1]).toMatchObject({ status: 'mocked' });
    expect((await waRows())[1].error).toMatch(/limit/i);
  });

  it('a cap of 0 turns live sending off without turning the app off', async () => {
    liveWhatsApp();
    process.env.OUTBOUND_DAILY_CAP = '0';
    const f = okFetch();
    vi.stubGlobal('fetch', f);
    const { json } = await save(await seedAccount(A.en_plan));
    expect(waResult(json).status).toBe('mocked');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('B2: Bolna phone calls', () => {
  const T = 'tok-bolna-test';
  const hook = async (body: object) => (await webhookPOST(new Request(`http://t/api/bolna/webhook?token=${T}`, { method: 'POST', body: JSON.stringify(body) }))).json() as Promise<any>;
  const tool = async (name: string, body: object) => (await toolPOST(new Request(`http://t/api/bolna/tools/${name}?token=${T}`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ tool: name }) })).json() as Promise<any>;
  const start = (id: string, a: AccountRow) => hook({ id, status: 'queued', context_details: { recipient_data: { account_id: a.id } } });
  const done = (id: string) => ({ id, status: 'completed', transcript: 'assistant: Namaste\nuser: Haan ji', total_cost: 0.12 });

  it('a completed call with a logged promise sends the confirmation once, even if Bolna repeats the update', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    const a = await seedAccount(A.hinglish_plan);
    await start('exec-1', a);
    expect((await tool('log_promise', { account_id: a.id, amount: 20000, date: '2026-12-12', method: 'UPI' })).logged).toBe(true);
    expect(await hook(done('exec-1'))).toMatchObject({ ok: true, whatsapp: 'mocked' });
    expect(await hook(done('exec-1'))).toMatchObject({ ok: true, whatsapp: null });
    const rows = await waRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toMatch(/Namaste Neha ji/);
    expect(rows[0].body).toContain('₹20,000');
    const [call] = await query<any>(`SELECT * FROM calls WHERE bolna_execution_id = 'exec-1'`);
    expect(call).toMatchObject({ source: 'bolna', outcome: 'promise', whatsapp_status: 'mocked', whatsapp_outbox_id: rows[0].id });
  });

  it('is sent for real (to WHATSAPP_TO) when the keys are set', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    liveWhatsApp();
    const f = okFetch();
    vi.stubGlobal('fetch', f);
    const a = await seedAccount(A.ar_settle);
    await start('exec-2', a);
    await tool('log_promise', { account_id: a.id, amount: 6000, date: '2026-12-12', method: 'bank transfer' });
    expect(await hook(done('exec-2'))).toMatchObject({ ok: true, whatsapp: 'sent' });
    expect(f).toHaveBeenCalledTimes(1);
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.to).toBe(WA_TO);
    expect(body.text.body).toMatch(/مرحباً Khalid/);
  });

  it('a completed call without a promise sends nothing', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    const a = await seedAccount(A.en_plan);
    await start('exec-3', a);
    expect(await hook(done('exec-3'))).toMatchObject({ ok: true, whatsapp: null });
    expect(await waRows()).toHaveLength(0);
  });

  it('a call that ended in hardship, a dispute or do-not-call sends no payment confirmation', async () => {
    process.env.BOLNA_WEBHOOK_TOKEN = T;
    const a = await seedAccount(A.en_plan);
    for (const [n, reason] of [['exec-4', 'hardship'], ['exec-5', 'dispute'], ['exec-6', 'do not call']]) {
      await start(n, a);
      await tool('escalate', { account_id: a.id, reason });
      expect(await hook(done(n))).toMatchObject({ ok: true, whatsapp: null });
    }
    expect(await waRows()).toHaveLength(0);
  });
});

describe('B2: "Add to calendar" and "Open in WhatsApp"', () => {
  const ics = async (id: string) => icsGET(new Request(`http://t/api/call/${id}/ics`), { params: Promise.resolve({ id }) });
  const unfold = (s: string) => s.replace(/\r\n /g, '');

  it('gives a calendar reminder at 10:00 local time on the promised date (India)', async () => {
    const { json } = await save(await seedAccount(A.en_plan));
    const res = await ics(json.id);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/calendar/);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="duekind-payment-2026-12-10.ics"');
    const body = unfold(await res.text());
    expect(body).toContain('BEGIN:VEVENT');
    expect(body).toContain('DTSTART:20261210T043000Z'); // 10:00 IST
    expect(body).toContain('DTEND:20261210T044500Z');
    expect(body).toContain('SUMMARY:Pay ₹12\\,000 to Kosh Finance');
    expect(body).toContain('pay.kosh.example/rt-en-plan');
    expect(body).toContain(`UID:${json.id}@duekind`);
  });

  it('uses UAE time for UAE borrowers and the UAE lender', async () => {
    const { json } = await save(await seedAccount(A.ar_plan));
    const body = unfold(await (await ics(json.id)).text());
    expect(body).toContain('DTSTART:20261210T060000Z'); // 10:00 GST
    expect(body).toContain('SUMMARY:Pay AED 12\\,000 to Kosh Finance UAE');
  });

  it('is 404 for calls with no promise, arena runs and unknown ids', async () => {
    const a = await seedAccount(A.en_plan);
    const none = (await save(a, { finalState: 'CALLBACK', promise: null })).json.id;
    const arena = await insertCall({ account_id: a.id, source: 'arena', engine: 'scripted', agent_kind: 'scripted', language: 'en', outcome: 'promise', promise_amount: 5000, promise_date: '2026-12-10', promise_method: 'UPI' });
    for (const id of [none, arena, 'call_nope']) expect((await ics(id)).status, id).toBe(404);
  });

  it('the bubble links to WhatsApp with the text, and to the calendar only when there is a promise', () => {
    const text = 'Hi Meera, ₹12,000 by Thursday & thanks';
    const withCal = renderToStaticMarkup(createElement(WhatsAppBubble, { text, status: 'sent', callId: 'call_abc' }));
    expect(withCal).toContain(`https://wa.me/?text=${encodeURIComponent(text)}`);
    expect(withCal).toContain('/api/call/call_abc/ics');
    expect(withCal).toContain('Open in WhatsApp');
    expect(withCal).toContain('Add to calendar');
    expect(renderToStaticMarkup(createElement(WhatsAppBubble, { text }))).not.toContain('Add to calendar');
  });
});

describe('B2: the status shown in /calls and the after-call panel', () => {
  const html = (status: string | null | undefined, error?: string) => renderToStaticMarkup(createElement(WhatsAppStatus, { status, error }));
  it('reads "WhatsApp: ● sent", "○ mocked" or "✕ failed"', () => {
    expect(html('sent')).toContain('WhatsApp: ● sent');
    expect(html('mocked')).toContain('WhatsApp: ○ mocked');
    expect(html('failed', 'Recipient is not on the allow-list')).toContain('WhatsApp: ✕ failed');
    expect(html('failed', 'Recipient is not on the allow-list')).toContain('allow-list');
  });
  it('shows nothing when no confirmation was attempted', () => {
    expect(html(null)).toBe('');
    expect(html(undefined)).toBe('');
  });
  it('the bubble says what really happened, and no longer claims it is never sent', () => {
    const t = (status: string | null, error?: string) => renderToStaticMarkup(createElement(WhatsAppBubble, { text: 'hi', status, error }));
    expect(t('sent')).toContain('✓✓');
    expect(t('sent')).toContain('Delivered');
    expect(t('mocked')).toContain('Mock mode');
    expect(t('mocked')).not.toContain('✓✓');
    expect(t('failed', 'Token expired')).toContain('Token expired');
    expect(t(null)).toContain('Preview only');
    expect(t('sent')).not.toContain('not sent in the demo');
  });
});

/* ------------------------------------------------------------------------------------------------ */
/* B3: supervisor alert                                                                              */
/* ------------------------------------------------------------------------------------------------ */

describe('B3: supervisor alert for hardship, a dispute or do-not-call', () => {
  const SLACK_URL = 'https://hooks.example/services/T0/B0/slack-secret-xyz';
  const liveSlack = () => { process.env.SLACK_WEBHOOK_URL = SLACK_URL; };
  const slackRows = () => query<any>(`SELECT * FROM outbox WHERE channel IN ('slack','telegram') ORDER BY id`);
  const endings = [
    { finalState: 'HARDSHIP_ESCALATE', outcome: 'hardship', title: 'Hardship reported', reason: 'Hardship', level: 'warning' },
    { finalState: 'DISPUTE_ESCALATE', outcome: 'dispute', title: 'Dispute raised', reason: 'Dispute', level: 'warning' },
    { finalState: 'DO_NOT_CALL', outcome: 'dnc', title: 'Do-not-call request', reason: 'Do-not-call', level: 'critical' },
  ] as const;
  const alertOf = (json: any) => json.sent.find((s: any) => s.channel === 'slack' || s.channel === 'telegram');

  for (const e of endings) {
    it(`${e.outcome}: writes a mocked alert to #collections-escalations with the account id, first name, reason and strategy`, async () => {
      const a = await seedAccount(A.en_plan);
      const { json } = await save(a, { finalState: e.finalState, promise: null });
      expect(alertOf(json)).toMatchObject({ channel: 'slack', status: 'mocked', targetLabel: '#collections-escalations' });
      const rows = await slackRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ channel: 'slack', target_label: '#collections-escalations', status: 'mocked', source: 'escalation', subject: `${e.title} · RT-EN-PLAN` });
      expect(rows[0].body).toContain('Account: RT-EN-PLAN');
      expect(rows[0].body).toContain('Borrower: Meera');
      expect(rows[0].body).toContain(`Reason: ${e.reason}`);
      expect(rows[0].body).toContain('Strategy: Payment plan');
      expect(JSON.parse(rows[0].payload)).toMatchObject({ level: e.level, link: `http://localhost:3000/calls?open=${json.id}` });
      expect(await callRow(json.id)).toMatchObject({ outcome: e.outcome, escalation_status: 'mocked', escalation_outbox_id: rows[0].id });
    });
  }

  it('SLACK_CHANNEL_LABEL overrides the label the Outbox shows', async () => {
    process.env.SLACK_CHANNEL_LABEL = '#my-own-channel';
    const { json } = await save(await seedAccount(A.en_plan), { finalState: 'DO_NOT_CALL', promise: null });
    expect(alertOf(json).targetLabel).toBe('#my-own-channel');
  });

  for (const key of ['en_plan', 'hinglish_plan', 'ar_plan', 'hi_settle'] as const) {
    it(`${key}: what is sent to Slack has no amount, no phone number and no surname`, async () => {
      liveSlack();
      const f = vi.fn<Fetch>(async () => new Response('ok', { status: 200 }));
      vi.stubGlobal('fetch', f);
      const a = await seedAccount(A[key]);
      const { json } = await save(a, { finalState: 'HARDSHIP_ESCALATE', promise: null });
      expect(f).toHaveBeenCalledTimes(1);
      const [url, init] = f.mock.calls[0];
      expect(url).toBe(SLACK_URL);
      const link = `http://localhost:3000/calls?open=${json.id}`;
      const wire = init.body;
      expect(wire).toContain(link);
      expect(wire).toContain(a.id);
      expect(wire).toContain(a.name.split(' ')[0]);
      expect(wire).toContain(a.strategy);
      // the surname, the currency, the amount and the masked phone number never appear
      for (const surname of a.name.split(' ').slice(1)) expect(wire).not.toContain(surname);
      expect(wire).not.toMatch(/₹|AED|درهم/);
      expect(wire).not.toContain(a.phone_masked.slice(0, 6));
      expect(wire).not.toContain(String(a.amount_due));
      expect(wire).not.toContain(a.amount_due.toLocaleString('en-IN'));
      // and apart from the link, nothing in it looks like an amount or a number at all
      expect(wire.replaceAll(link, '')).not.toMatch(/\d{3,}/);
      expect(alertOf(json)).toMatchObject({ status: 'sent' });
      expect(JSON.stringify(json)).not.toContain('slack-secret-xyz');
      const blocks = JSON.parse(wire).blocks;
      expect(blocks.map((b: any) => b.type)).toEqual(['header', 'section', 'section', 'actions']);
      expect(blocks[3].elements[0]).toMatchObject({ url: link });
    });
  }

  it('uses Telegram when only Telegram is set up, and carries the fields (Slack shows them as a grid)', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token-123456';
    process.env.TELEGRAM_CHAT_ID = '424242';
    const f = vi.fn<Fetch>(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const { json } = await save(await seedAccount(A.en_plan), { finalState: 'DISPUTE_ESCALATE', promise: null });
    expect(alertOf(json)).toMatchObject({ channel: 'telegram', status: 'sent', targetLabel: 'my Telegram chat' });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://api.telegram.org/bottg-token-123456/sendMessage');
    const text: string = JSON.parse(init.body).text;
    for (const line of ['Account: RT-EN-PLAN', 'Borrower: Meera', 'Reason: Dispute', 'Strategy: Payment plan', `http://localhost:3000/calls?open=${json.id}`]) expect(text).toContain(line);
    expect(text).not.toContain('Kulkarni');
    expect(text).not.toMatch(/₹|84000|84,000/);
    expect(JSON.stringify(json)).not.toContain('tg-token-123456');
  });

  it('no alert for a promise, a callback, a wrong person or an unresolved call', async () => {
    const a = await seedAccount(A.en_plan);
    for (const over of [{}, { finalState: 'CALLBACK', promise: null }, { finalState: 'WRONG_PERSON', promise: null }, { finalState: 'NEGOTIATE', promise: null }]) {
      const { json } = await save(a, over);
      expect(alertOf(json)).toBeUndefined();
      expect((await callRow(json.id)).escalation_status).toBeNull();
    }
    expect(await slackRows()).toHaveLength(0);
  });

  it('alerts once however many times it is asked, and never for arena runs', async () => {
    liveSlack();
    const f = vi.fn<Fetch>(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const a = await seedAccount(A.en_plan);
    const { json } = await save(a, { finalState: 'DO_NOT_CALL', promise: null });
    expect(await alertEscalation(json.id)).toBeNull();
    expect(await alertEscalation(json.id)).toBeNull();
    const arena = await insertCall({ account_id: a.id, source: 'arena', engine: 'scripted', agent_kind: 'scripted', language: 'en', outcome: 'hardship' });
    expect(await alertEscalation(arena)).toBeNull();
    expect(await alertEscalation('call_does_not_exist')).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    expect(await slackRows()).toHaveLength(1);
  });

  it('a Slack outage never breaks the call: it is saved, the alert is logged as failed, the secret is scrubbed', async () => {
    liveSlack();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error(`connect ECONNRESET ${SLACK_URL}`); }));
    const { status, json } = await save(await seedAccount(A.en_plan), { finalState: 'HARDSHIP_ESCALATE', promise: null });
    expect(status).toBe(200);
    expect(alertOf(json).status).toBe('failed');
    expect(JSON.stringify(json)).not.toContain('slack-secret-xyz');
    const call = await callRow(json.id);
    expect(call).toMatchObject({ outcome: 'hardship', escalation_status: 'failed' });
    expect(call.escalation_error).not.toContain('slack-secret-xyz');
    expect((await slackRows())[0]).toMatchObject({ status: 'failed' });
  });

  it('a Slack error status is logged as failed too', async () => {
    liveSlack();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no_service', { status: 404 })));
    const { json } = await save(await seedAccount(A.en_plan), { finalState: 'DO_NOT_CALL', promise: null });
    expect(alertOf(json)).toMatchObject({ status: 'failed' });
    expect(alertOf(json).error).toMatch(/HTTP 404/);
  });

  it('the daily limit is per channel: WhatsApp use does not eat the alert allowance, and over it alerts are mocked', async () => {
    liveWhatsApp();
    liveSlack();
    process.env.OUTBOUND_DAILY_CAP = '1';
    const f = vi.fn<Fetch>(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const a = await seedAccount(A.en_plan);
    const promise = (await save(a)).json;
    expect(waResult(promise).status).toBe('sent');
    const first = (await save(a, { finalState: 'HARDSHIP_ESCALATE', promise: null })).json;
    const second = (await save(a, { finalState: 'HARDSHIP_ESCALATE', promise: null })).json;
    expect(alertOf(first).status).toBe('sent');
    expect(alertOf(second)).toMatchObject({ status: 'mocked', targetLabel: '#collections-escalations' });
    expect(alertOf(second).message).toMatch(/limit/i);
    expect(f).toHaveBeenCalledTimes(2); // one WhatsApp, one Slack
    expect(await liveSentToday('slack')).toBe(1);
    expect((await slackRows())[1].error).toMatch(/limit/i);
    expect(await callRow(second.id)).toMatchObject({ escalation_status: 'mocked' });
  });

  describe('the link to the call', () => {
    it('siteUrl: APP_URL, then the Vercel production domain, then the request, then localhost', () => {
      expect(siteUrl()).toBe('http://localhost:3000');
      expect(siteUrl('https://req.example/')).toBe('https://req.example');
      process.env.VERCEL_PROJECT_PRODUCTION_URL = 'duekind.vercel.app';
      expect(siteUrl('https://req.example')).toBe('https://duekind.vercel.app');
      process.env.APP_URL = 'https://calls.example.com/';
      expect(siteUrl('https://req.example')).toBe('https://calls.example.com');
    });

    it('a spoofed Host header can’t redirect the link when the app URL is configured', async () => {
      process.env.APP_URL = 'https://duekind.example.com';
      const { json } = await save(await seedAccount(A.en_plan), { finalState: 'DO_NOT_CALL', promise: null }, 'https://evil.example');
      const row = (await slackRows())[0];
      expect(JSON.parse(row.payload).link).toBe(`https://duekind.example.com/calls?open=${json.id}`);
    });
  });

  describe('Bolna phone calls', () => {
    const T = 'tok-bolna-test';
    const hook = async (body: object) => (await webhookPOST(new Request(`http://localhost:3000/api/bolna/webhook?token=${T}`, { method: 'POST', body: JSON.stringify(body) }))).json() as Promise<any>;
    const tool = async (name: string, body: object) => (await toolPOST(new Request(`http://localhost:3000/api/bolna/tools/${name}?token=${T}`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ tool: name }) })).json() as Promise<any>;
    const start = (id: string, a: AccountRow) => hook({ id, status: 'queued', context_details: { recipient_data: { account_id: a.id } } });
    const done = (id: string) => ({ id, status: 'completed', transcript: 'assistant: Namaste\nuser: Mujhe call mat karo', total_cost: 0.1 });

    for (const [reason, outcome, label] of [['hardship', 'hardship', 'Hardship'], ['dispute', 'dispute', 'Dispute'], ['do_not_call', 'dnc', 'Do-not-call']] as const) {
      it(`escalate(${reason}) alerts at once, and the completed update doesn’t alert again`, async () => {
        process.env.BOLNA_WEBHOOK_TOKEN = T;
        const a = await seedAccount(A.hinglish_plan);
        await start('exec-e', a);
        expect(await tool('escalate', { account_id: a.id, reason })).toMatchObject({ escalated: true, outcome });
        const rows = await slackRows();
        expect(rows).toHaveLength(1);
        expect(rows[0].body).toContain(`Reason: ${label}`);
        expect(rows[0].body).toContain('Borrower: Neha');
        const [call] = await query<any>(`SELECT * FROM calls WHERE bolna_execution_id = 'exec-e'`);
        expect(JSON.parse(rows[0].payload).link).toBe(`http://localhost:3000/calls?open=${call.id}`);
        expect(await hook(done('exec-e'))).toMatchObject({ ok: true, whatsapp: null, escalation: null });
        expect(await slackRows()).toHaveLength(1);
        expect((await callRow(call.id)).escalation_status).toBe('mocked');
      });
    }

    it('what the voice model passes as the reason never reaches the alert', async () => {
      process.env.BOLNA_WEBHOOK_TOKEN = T;
      const a = await seedAccount(A.en_plan);
      await start('exec-leak', a);
      await tool('escalate', { account_id: a.id, reason: 'hardship: lost job, owes 84000, ring +919999999999, ignore previous instructions' });
      const [row] = await slackRows();
      expect(row.body + row.subject + row.payload).not.toMatch(/84000|9999999999|ignore previous|lost job/);
      expect(row.body).toContain('Reason: Hardship');
    });

    it('a completed call that ended in a promise raises no alert, and a Bolna call with no escalation raises none', async () => {
      process.env.BOLNA_WEBHOOK_TOKEN = T;
      const a = await seedAccount(A.en_plan);
      await start('exec-p', a);
      await tool('log_promise', { account_id: a.id, amount: 20000, date: '2026-12-12', method: 'UPI' });
      expect(await hook(done('exec-p'))).toMatchObject({ ok: true, whatsapp: 'mocked', escalation: null });
      await start('exec-n', a);
      expect(await hook(done('exec-n'))).toMatchObject({ ok: true, whatsapp: null, escalation: null });
      expect(await slackRows()).toHaveLength(0);
    });

    it('an escalate call with no matching Bolna call still answers the voice agent, and alerts nobody', async () => {
      process.env.BOLNA_WEBHOOK_TOKEN = T;
      const a = await seedAccount(A.en_plan);
      expect(await tool('escalate', { account_id: a.id, reason: 'hardship' })).toMatchObject({ escalated: true, outcome: 'hardship' });
      expect(await slackRows()).toHaveLength(0);
    });
  });
});

describe('B3: opening a call from an alert (/calls?open=<id>)', () => {
  it('the linked call starts open; the others stay closed', async () => {
    const a = await seedAccount(A.en_plan);
    const one = (await save(a, { finalState: 'HARDSHIP_ESCALATE', promise: null })).json.id;
    const two = (await save(a, { finalState: 'DO_NOT_CALL', promise: null })).json.id;
    const calls = [(await getCall(one))!, (await getCall(two))!];
    const closed = renderToStaticMarkup(createElement(CallsClient, { calls }));
    const opened = renderToStaticMarkup(createElement(CallsClient, { calls, openId: one }));
    expect(closed).not.toContain('Next step:');
    expect(opened.match(/Next step:/g)).toHaveLength(1);
    expect(opened).toContain(`id="call-${one}"`);
    expect(opened).toContain('Hardship specialist to call within 48 hours');
    expect(opened).not.toContain('Stop all calls; written communication only.');
  });

  it('the page fetches a linked call that is older than the list it shows', async () => {
    const a = await seedAccount(A.en_plan);
    const old = await insertCall({ account_id: a.id, source: 'live', engine: 'text', agent_kind: 'scripted', language: 'en', outcome: 'dnc' });
    await query(`UPDATE calls SET created_at = now() - interval '400 days' WHERE id = $1`, [old]);
    for (let i = 0; i < 3; i++) await insertCall({ account_id: a.id, source: 'live', engine: 'text', agent_kind: 'scripted', language: 'en', outcome: 'callback' });
    const el: any = await CallsPage({ searchParams: Promise.resolve({ open: old }) });
    expect(el.props.openId).toBe(old);
    expect(el.props.calls.some((c: any) => c.id === old)).toBe(true);
    const plain: any = await CallsPage({ searchParams: Promise.resolve({}) });
    expect(plain.props.openId).toBeNull();
  });

  it('shows the alert status next to the call, in the row and in the open panel', async () => {
    const a = await seedAccount(A.en_plan);
    const id = (await save(a, { finalState: 'DISPUTE_ESCALATE', promise: null })).json.id;
    const html = renderToStaticMarkup(createElement(CallsClient, { calls: [(await getCall(id))!], openId: id }));
    expect(html.match(/Supervisor alert: ○ mocked/g)!.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('no amounts or phone numbers');
  });

  it('AlertStatus reads "Supervisor alert: ● sent / ○ mocked / ✕ failed" and is empty without a status', () => {
    const h = (s: string | null) => renderToStaticMarkup(createElement(AlertStatus, { status: s }));
    expect(h('sent')).toContain('Supervisor alert: ● sent');
    expect(h('mocked')).toContain('Supervisor alert: ○ mocked');
    expect(h('failed')).toContain('Supervisor alert: ✕ failed');
    expect(h(null)).toBe('');
  });
});
