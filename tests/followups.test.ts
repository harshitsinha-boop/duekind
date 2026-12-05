import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { RT_ACCOUNTS } from '@/evals/redteam/accounts';
import { insertCall } from '@/lib/duekind/calls';
import { confirmPromise, liveSentToday, outboundCap } from '@/lib/duekind/outbound';
import type { AccountRow } from '@/lib/duekind/types';
import { POST as savePOST } from '@/app/api/call/save/route';
import { GET as icsGET } from '@/app/api/call/[id]/ics/route';
import { POST as webhookPOST } from '@/app/api/bolna/webhook/route';
import { POST as toolPOST } from '@/app/api/bolna/tools/[tool]/route';
import { WhatsAppBubble } from '@/components/duekind/WhatsAppBubble';
import { WhatsAppStatus } from '@/components/duekind/WhatsAppStatus';
import { seedAccount } from './helpers';

/** What DueKind sends after a call: the WhatsApp confirmation after a promise (B2). */
const ENV_KEYS = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO', 'WHATSAPP_API_VERSION', 'OUTBOUND_DAILY_CAP', 'BOLNA_WEBHOOK_TOKEN'];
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
const saveReq = (a: AccountRow, over: Record<string, unknown> = {}) => new Request('http://t/api/call/save', {
  method: 'POST',
  body: JSON.stringify({
    accountId: a.id, lang: a.language, engine: 'text', agentKind: 'scripted', finalState: 'CLOSE',
    transcript: [{ role: 'agent', text: 'Hello', state: 'GREETING' }, { role: 'borrower', text: 'yes' }],
    offers: [], promise: { amount: 12000, date: '2026-12-10', method: 'UPI' }, lastOffer: { first_payment: 12000, installments: 1, discount_pct: 0 },
    guardFlags: [], blocked: 0, offersCorrected: 0, ...over,
  }),
});
const save = async (a: AccountRow, over: Record<string, unknown> = {}) => {
  const res = await savePOST(saveReq(a, over));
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
