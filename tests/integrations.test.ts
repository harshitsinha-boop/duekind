import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { notify, slackBlocks } from '@/lib/integrations/notify';
import { sendEmail } from '@/lib/integrations/email';
import { sendTemplate, sendWhatsApp, friendlyWhatsAppError } from '@/lib/integrations/whatsapp';
import { integrationRows } from '@/lib/integrations/registry';
import { scrub } from '@/lib/integrations/env';
import { buildIcs } from '@/lib/integrations/ics';
import { waLink } from '@/lib/integrations/walink';
import { getRate, parseFrankfurter } from '@/lib/integrations/fx';
import { bearerOk, safeEqual } from '@/lib/auth';
import { JOBS } from '@/lib/jobs';
import { GET as cronGET } from '@/app/api/cron/[job]/route';
import { POST as runPOST } from '@/app/api/jobs/run/route';
import { BUDGET_NOTE, aiCallsToday, generateJSON } from '@/lib/ai';
import { turnSchema } from '@/lib/duekind/agent';

/** Shared integrations layer, ported from the portfolio starter. Job-specific tests live next to each job. */
const ENV_KEYS = ['SLACK_WEBHOOK_URL', 'SLACK_CHANNEL_LABEL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'RESEND_API_KEY', 'RESEND_TO', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO', 'LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL', 'CRON_SECRET', 'DEMO_PASSCODE', 'FX_OFFLINE', 'AI_MODE', 'AI_DAILY_BUDGET', 'GEMINI_FAST_MODEL'];

function clearEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.AI_MODE = 'mock';
}
afterEach(() => {
  vi.unstubAllGlobals();
  clearEnv();
});

const TEST_JOB = 'test-job';
beforeAll(() => {
  clearEnv();
  JOBS.push({
    id: TEST_JOB, title: 'Test job', description: 'Sends one notification.', scheduleHuman: 'never', cron: '0 0 * * *',
    async run() {
      const o = await notify({ title: 'Test job', text: 'ran', source: TEST_JOB });
      return { summary: 'ran', outbox: [o] };
    },
  });
});

const lastOutbox = async () => (await query<any>('SELECT * FROM outbox ORDER BY id DESC LIMIT 1'))[0];

describe('mock mode writes mocked Outbox rows (no keys)', () => {
  it('notify', async () => {
    const r = await notify({ title: 'T', text: 'hello', source: 'test' });
    expect(r.status).toBe('mocked');
    expect(r.message).toMatch(/Mock mode: would send to Slack/);
    const row = await lastOutbox();
    expect(row.status).toBe('mocked');
    expect(row.channel).toBe('slack');
    expect(row.target_label).toBe('#ops-alerts');
  });
  it('email (no raw address, attachments logged by name only)', async () => {
    const r = await sendEmail({ subject: 'S', text: 'body', attachments: [{ filename: 'a.csv', content: 'x,y' }], source: 'test' });
    expect(r.status).toBe('mocked');
    const row = await lastOutbox();
    expect(row.target_label).toBe('my inbox');
    expect(row.payload).toContain('a.csv');
    expect(row.payload).not.toContain('x,y');
  });
  it('whatsapp text + template', async () => {
    expect((await sendWhatsApp({ text: 'hi', source: 'test' })).status).toBe('mocked');
    expect((await sendTemplate('hello_world', 'test')).status).toBe('mocked');
    expect((await lastOutbox()).channel).toBe('whatsapp');
  });
});

describe('live mode (fetch stubbed): logs sent/failed and never throws', () => {
  it('slack sent with Block Kit', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.example/test-hook-123';
    const f = vi.fn(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const r = await notify({ title: 'T', text: 'x', level: 'critical', fields: [{ label: 'a', value: '1' }], link: { label: 'Open', url: 'https://x.test' }, source: 'test' });
    expect(r.status).toBe('sent');
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    expect(body.blocks.map((b: any) => b.type)).toEqual(['header', 'section', 'section', 'actions']);
    expect(slackBlocks({ title: 'T', text: 'x', source: 's' })).toHaveLength(2);
  });
  it('slack failure is logged as failed with the secret scrubbed', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.example/secret-abc-999';
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('connect failed https://hooks.example/secret-abc-999'); }));
    const r = await notify({ title: 'T', text: 'x', source: 'test' });
    expect(r.status).toBe('failed');
    expect(r.error).not.toContain('secret-abc-999');
    expect((await lastOutbox()).status).toBe('failed');
  });
  it('telegram used when slack is absent', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tok-123456';
    process.env.TELEGRAM_CHAT_ID = '42';
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const r = await notify({ title: 'a<b', text: 'x', source: 'test' });
    expect(r.channel).toBe('telegram');
    expect(r.status).toBe('sent');
    expect(String((f.mock.calls[0] as any)[0])).toContain('/sendMessage');
  });
  it('resend sends base64 attachments to RESEND_TO only', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_TO = 'owner@example.test';
    const f = vi.fn(async () => new Response('{"id":"1"}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const r = await sendEmail({ subject: 'S', text: 'b', attachments: [{ filename: 'a.csv', content: 'hello' }], source: 'test' });
    expect(r.status).toBe('sent');
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    expect(body.to).toEqual(['owner@example.test']);
    expect(body.from).toBe('onboarding@resend.dev');
    expect(body.attachments[0].content).toBe(Buffer.from('hello').toString('base64'));
    expect((await lastOutbox()).target_label).toBe('my inbox');
  });
  it('whatsapp goes to WHATSAPP_TO only; maps 131030 to plain English; 131047 falls back to the template', async () => {
    process.env.WHATSAPP_TOKEN = 'wa-token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    process.env.WHATSAPP_TO = '911234567890';
    const ok1 = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', ok1);
    expect((await sendWhatsApp({ text: 'hello', source: 'test' })).status).toBe('sent');
    expect(JSON.parse((ok1.mock.calls[0] as any)[1].body).to).toBe('911234567890');
    expect((await lastOutbox()).target_label).toBe('my WhatsApp');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 131030, message: 'x' } }), { status: 400 })));
    const bad = await sendWhatsApp({ text: 'hi', source: 'test' });
    expect(bad.status).toBe('failed');
    expect(bad.error).toMatch(/allow-list/);
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => (n++ === 0 ? new Response(JSON.stringify({ error: { code: 131047, message: 'x' } }), { status: 400 }) : new Response('{}', { status: 200 }))));
    const ok = await sendWhatsApp({ text: 'hi', source: 'test' });
    expect(ok.status).toBe('sent');
    expect((await lastOutbox()).body).toMatch(/hello_world template/);
    expect(friendlyWhatsAppError(131047, 'x')).toMatch(/24-hour/);
  });
});

describe('registry status()', () => {
  const st = (key: string) => integrationRows().find((r) => r.key === key)!.status;
  it('is live only when ALL env vars are set', () => {
    expect(st('whatsapp')).toBe('mock');
    process.env.WHATSAPP_TOKEN = 'a';
    process.env.WHATSAPP_PHONE_NUMBER_ID = 'b';
    expect(st('whatsapp')).toBe('mock');
    process.env.WHATSAPP_TO = 'c';
    expect(st('whatsapp')).toBe('live');
    expect(st('email')).toBe('mock');
    process.env.RESEND_API_KEY = 'k';
    expect(st('email')).toBe('mock');
    process.env.RESEND_TO = 'me@x.test';
    expect(st('email')).toBe('live');
    expect(st('langfuse')).toBe('mock');
    expect(st('fx')).toBe('built-in');
  });
  it('describes every integration in DueKind’s own words', () => {
    for (const r of integrationRows()) expect(r.does.length, r.key).toBeGreaterThan(30);
    expect(integrationRows().find((r) => r.key === 'whatsapp')!.does).toMatch(/promise/i);
  });
});

describe('cron + run-now auth', () => {
  const cron = (job: string, auth?: string) => cronGET(new Request(`http://x/api/cron/${job}`, { headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ job }) });
  it('rejects when CRON_SECRET is missing, even with a header', async () => {
    expect((await cron(TEST_JOB, 'Bearer anything')).status).toBe(401);
    expect((await cron(TEST_JOB)).status).toBe(401);
  });
  it('rejects a wrong secret, accepts the right one and records job_runs', async () => {
    process.env.CRON_SECRET = 's3cret-value';
    expect((await cron(TEST_JOB, 'Bearer nope')).status).toBe(401);
    const ok = await cron(TEST_JOB, 'Bearer s3cret-value');
    expect(ok.status).toBe(200);
    const runs = await query<any>("SELECT * FROM job_runs WHERE job = $1 AND trigger = 'cron'", [TEST_JOB]);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs[0].status).toBe('ok');
    expect((await query<any>('SELECT channel FROM outbox WHERE source = $1', [TEST_JOB])).length).toBeGreaterThan(0);
  });
  it('an unknown job is a 404 (after auth)', async () => {
    process.env.CRON_SECRET = 's3cret-value';
    expect((await cron('no-such-job', 'Bearer s3cret-value')).status).toBe(404);
  });
  it('Run now is open in mock mode, needs the passcode once live', async () => {
    const run = (passcode?: string) => runPOST(new Request('http://x', { method: 'POST', body: JSON.stringify({ job: TEST_JOB, passcode }) }));
    expect((await run()).status).toBe(200);
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.example/h';
    expect((await run()).status).toBe(403); // live but no DEMO_PASSCODE configured
    process.env.DEMO_PASSCODE = 'letmein';
    expect((await run('wrong')).status).toBe(401);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok', { status: 200 })));
    expect((await run('letmein')).status).toBe(200);
  });
  it('safeEqual / bearerOk', () => {
    expect(safeEqual('a', 'a')).toBe(true);
    expect(safeEqual('a', 'b')).toBe(false);
    expect(bearerOk('Bearer x', undefined)).toBe(false);
    expect(bearerOk('Basic x', 'x')).toBe(false);
  });
});

describe('fx', () => {
  it('parses the Frankfurter v2 array shape', () => {
    expect(parseFrankfurter([{ date: '2026-12-06', base: 'USD', quote: 'INR', rate: 92.83 }], 'INR')).toEqual({ rate: 92.83, date: '2026-12-06' });
    expect(parseFrankfurter({ nope: 1 }, 'INR')).toBeNull();
  });
  it('falls back to config/fx.json when offline', async () => {
    await query('DELETE FROM fx_rates');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const r = await getRate('USD', 'INR');
    expect(r.source).toBe('fallback');
    expect(r.rate).toBeGreaterThan(50);
    const cross = await getRate('INR', 'AED');
    expect(cross.rate).toBeCloseTo(3.6725 / 84.5, 4);
  });
  it('caches a live rate for the day', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ date: '2026-12-06', base: 'EUR', quote: 'GBP', rate: 0.85 }]), { status: 200 }));
    vi.stubGlobal('fetch', f);
    expect((await getRate('EUR', 'GBP')).source).toBe('frankfurter');
    expect((await getRate('EUR', 'GBP')).source).toBe('cache');
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('AI daily budget guard', () => {
  it('serves the saved fixture with a note once the budget is used up', async () => {
    process.env.AI_MODE = 'live';
    process.env.GEMINI_FAST_MODEL = 'test-model';
    process.env.AI_DAILY_BUDGET = '1';
    await query(`INSERT INTO app_events(kind, payload) VALUES ('ai_call', '{}')`);
    expect(await aiCallsToday()).toBeGreaterThanOrEqual(1);
    const { data, meta } = await generateJSON('hello', turnSchema, { task: 'agent_turn', key: 'default' });
    expect(meta.mode).toBe('mock');
    expect(meta.note).toBe(BUDGET_NOTE);
    expect(data.reply_text.length).toBeGreaterThan(10);
  });
});

describe('helpers', () => {
  it('scrub removes secret values', () => {
    process.env.RESEND_API_KEY = 're_abcdef123';
    expect(scrub('bad key re_abcdef123 here')).toBe('bad key *** here');
  });
  it('ics escapes commas AND semicolons (RFC 5545) + wa.me', () => {
    const ics = buildIcs({ title: 'Pay; now, ok', start: new Date('2026-12-07T10:00:00Z'), durationMin: 30 });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20261207T100000Z');
    expect(ics).toContain('SUMMARY:Pay\\; now\\, ok');
    expect(ics).toContain('\r\n');
    expect(waLink('hi there')).toBe('https://wa.me/?text=hi%20there');
  });
});
