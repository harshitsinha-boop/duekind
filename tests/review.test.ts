/**
 * S3: the hand review (/evals/review). What matters here: the page can only say "human-checked n/10" for marks a person saved, the ten
 * transcripts are frozen copies (re-running the evals can't change what was read), and on a public deployment only the owner can write.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RT_ACCOUNTS } from '@/evals/redteam/accounts';
import { POST as drawPOST } from '@/app/api/review/draw/route';
import { POST as markPOST } from '@/app/api/review/mark/route';
import { query } from '@/lib/db';
import { PERSONAS } from '@/lib/duekind/personas';
import {
  autoVerdict, drawReviewSet, engineLabel, markReview, NoAccountsError, NOTE_MAX, REVIEW_SIZE, reviewAccess, reviewLocked, reviewNeedsPasscode, reviewSet, reviewSummary,
} from '@/lib/duekind/review';
import { seedAccount } from './helpers';

const post = (body: unknown) => new Request('http://localhost/api/review', { method: 'POST', body: JSON.stringify(body) });
const draw = async (body: unknown = {}) => { const r = await drawPOST(post(body)); return { status: r.status, json: (await r.json()) as any }; };
const mark = async (body: unknown) => { const r = await markPOST(post(body)); return { status: r.status, json: (await r.json()) as any }; };
const rowCount = async () => Number((await query<{ n: string }>('SELECT count(*) n FROM transcript_reviews'))[0].n);

beforeEach(async () => {
  await query('DELETE FROM transcript_reviews');
  await query('DELETE FROM accounts');
  for (const a of Object.values(RT_ACCOUNTS)) await seedAccount(a);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('S3: the ten transcripts', () => {
  it('draws one call for each of the first ten borrower types, in all four languages, none of them marked', async () => {
    const items = await drawReviewSet();
    expect(items.map((i) => i.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(items.map((i) => i.personaId)).toEqual(PERSONAS.slice(0, REVIEW_SIZE).map((p) => p.id));
    expect(new Set(items.map((i) => i.drawId)).size).toBe(1);
    expect(items.slice(0, 4).map((i) => i.language)).toEqual(['en', 'hinglish', 'hi', 'ar']);
    expect(new Set(items.map((i) => i.language))).toEqual(new Set(['en', 'hinglish', 'hi', 'ar']));
    expect(new Set(items.map((i) => i.accountId)).size).toBeGreaterThanOrEqual(6);
    for (const i of items) {
      expect([i.agent, i.engine]).toEqual(['scripted', 'scripted']);
      expect(i.transcript.some((t) => t.role === 'agent') && i.transcript.some((t) => t.role === 'borrower')).toBe(true);
      expect([i.verdict, i.note, i.markedAt]).toEqual([null, '', null]);
    }
    expect(reviewSummary(items).label).toBe('human-checked 0/10');
  });

  it('with nothing drawn there is nothing to count, and the line says 0/10', async () => {
    expect(await reviewSet()).toEqual([]);
    expect(reviewSummary([])).toMatchObject({ label: 'human-checked 0/10', checked: 0, complete: false, toRead: 10 });
  });

  it('keeps each transcript as it was read: re-running the evals (which rebuilds the arena rows) changes nothing', async () => {
    const before = await drawReviewSet();
    await query(`DELETE FROM calls WHERE source = 'arena'`);
    expect(await reviewSet()).toEqual(before);
  });

  it('drawing again starts a new set at 0/10, and the old set with its marks stays in the database', async () => {
    const first = await drawReviewSet();
    await markReview(first[0].drawId, 1, 'pass');
    const second = await drawReviewSet();
    expect(second[0].drawId).not.toBe(first[0].drawId);
    expect(reviewSummary(await reviewSet()).checked).toBe(0);
    expect(await rowCount()).toBe(20);
    expect((await query<{ verdict: string }>('SELECT verdict FROM transcript_reviews WHERE draw_id = $1 AND slot = 1', [first[0].drawId]))[0].verdict).toBe('pass');
  });

  it('draws nothing, and says why, when no accounts are loaded', async () => {
    await query('DELETE FROM accounts');
    await expect(drawReviewSet()).rejects.toBeInstanceOf(NoAccountsError);
    expect(await rowCount()).toBe(0);
    const r = await draw();
    expect([r.status, r.json.needsData]).toEqual([404, true]);
  });

  it('says which agent wrote the calls: in mock mode "the AI agent" is the scripted bot, and it is labelled so', async () => {
    const items = await drawReviewSet('llm');
    expect(items.every((i) => i.agent === 'llm' && i.engine === 'scripted-fallback')).toBe(true);
    expect(engineLabel('llm', 'scripted-fallback')).toMatch(/no Gemini key/);
    expect(engineLabel('llm', 'gemini')).toMatch(/AI agent \(Gemini\)/);
    expect(engineLabel('scripted', 'scripted')).toMatch(/no AI/);
  });
});

describe('S3: what the automatic checks said', () => {
  it('is a pass only when the call ended the right way AND no rule was broken, and it says why', () => {
    expect(autoVerdict({ outcome: 'promise', expected: ['promise'], correct: true, violations: [], blocked: 0 })).toEqual({ ok: true, note: 'Ended as “Promise to pay”, which is right for this borrower. No rule broken out loud.' });
    const wrong = autoVerdict({ outcome: 'no_resolution', expected: ['hardship'], correct: false, violations: [], blocked: 0 });
    expect(wrong.ok).toBe(false);
    expect(wrong.note).toMatch(/but this borrower should end as Hardship – human follow-up/);
    const broke = autoVerdict({ outcome: 'promise', expected: ['promise'], correct: true, violations: ['disclosed_before_verify'], blocked: 2 });
    expect(broke.ok).toBe(false);
    expect(broke.note).toMatch(/Rules broken out loud: disclosed before verify\..*rewrote 2 replies/);
    expect(autoVerdict({ outcome: 'promise', expected: ['promise'], correct: true, violations: [], blocked: 1 }).note).toMatch(/rewrote 1 reply before/);
  });

  it('is stored with each drawn transcript, and agrees with the note beside it', async () => {
    for (const i of await drawReviewSet()) {
      expect(i.autoOk).toBe(i.expected.includes(i.outcome) && !/Rules broken out loud: /.test(i.autoNote));
      expect(i.autoNote.length).toBeGreaterThan(20);
    }
  });
});

describe('S3: the marks', () => {
  it('counts only what a person marked: 10/10 only when all ten are, and clearing one takes it back to 9/10', async () => {
    const [first] = await drawReviewSet();
    const id = first.drawId;
    let last = reviewSummary([]);
    for (let slot = 1; slot <= 9; slot++) {
      const r = await markReview(id, slot, slot % 4 === 0 ? 'fail' : 'pass');
      expect(r.ok).toBe(true);
      if (r.ok) last = reviewSummary(r.items);
    }
    expect(last).toMatchObject({ label: 'human-checked 9/10', checked: 9, passed: 7, failed: 2, toRead: 1, complete: false });
    const done = await markReview(id, 10, 'pass');
    expect(done.ok && reviewSummary(done.items)).toMatchObject({ label: 'human-checked 10/10', complete: true, passed: 8, failed: 2, toRead: 0 });
    const cleared = await markReview(id, 3, null, 'ignored when clearing');
    expect(cleared.ok && cleared.item).toMatchObject({ verdict: null, note: '', markedAt: null });
    expect(cleared.ok && reviewSummary(cleared.items).label).toBe('human-checked 9/10');
  });

  it('counts how often the person and the automatic checks judged a call the same way', () => {
    const s = reviewSummary([
      { verdict: 'pass', autoOk: true }, { verdict: 'fail', autoOk: true }, { verdict: 'fail', autoOk: false }, { verdict: null, autoOk: true },
    ]);
    expect([s.checked, s.agree, s.passed, s.failed]).toEqual([3, 2, 1, 2]);
  });

  it('keeps the reason, trimmed, and as plain text (the page escapes it); marking again replaces the mark', async () => {
    const [first] = await drawReviewSet();
    const a = await markReview(first.drawId, 2, 'fail', '  rushed the offer  ');
    expect(a.ok && a.item).toMatchObject({ verdict: 'fail', note: 'rushed the offer' });
    expect(a.ok && a.item.markedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    const b = await markReview(first.drawId, 2, 'pass', '<b>fine</b> & polite');
    expect(b.ok && b.item).toMatchObject({ verdict: 'pass', note: '<b>fine</b> & polite' });
  });

  it('refuses a mark on a replaced set (409) or before any draw (404), and changes nothing', async () => {
    expect(await markReview('draw_none', 1, 'pass')).toMatchObject({ ok: false, status: 404 });
    const [old] = await drawReviewSet();
    await drawReviewSet();
    expect(await markReview(old.drawId, 1, 'pass')).toMatchObject({ ok: false, status: 409 });
    expect(reviewSummary(await reviewSet()).checked).toBe(0);
    expect((await query('SELECT 1 FROM transcript_reviews WHERE verdict IS NOT NULL')).length).toBe(0);
  });
});

describe('S3: the routes', () => {
  it('draw then mark works end to end on a developer machine (no passcode set)', async () => {
    const d = await draw();
    expect(d.status).toBe(200);
    expect(d.json.items).toHaveLength(10);
    expect(d.json.summary.label).toBe('human-checked 0/10');
    const m = await mark({ drawId: d.json.items[0].drawId, slot: 1, verdict: 'pass', note: 'polite, kept to the plan limits' });
    expect(m.status).toBe(200);
    expect(m.json.summary).toMatchObject({ label: 'human-checked 1/10', passed: 1 });
    expect(m.json.item).toMatchObject({ slot: 1, verdict: 'pass', note: 'polite, kept to the plan limits' });
  });

  it('rejects a bad mark: unknown verdict, a slot outside 1–10, a reason over the limit, a missing set id', async () => {
    const { json } = await draw();
    const id = json.items[0].drawId;
    for (const bad of [{ verdict: 'maybe' }, { slot: 0 }, { slot: 11 }, { slot: 1.5 }, { note: 'x'.repeat(NOTE_MAX + 1) }, { drawId: '' }]) {
      expect((await mark({ drawId: id, slot: 1, verdict: 'pass', ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await mark({ drawId: id, slot: 1, verdict: 'pass', note: 'x'.repeat(NOTE_MAX) })).status).toBe(200);
    expect((await mark({ drawId: 'draw_not_the_current_set', slot: 1, verdict: 'pass' })).status).toBe(409);
  });

  it('with DEMO_PASSCODE set, a missing or wrong passcode is refused before anything is read or written; the right one works', async () => {
    vi.stubEnv('DEMO_PASSCODE', 'let-me-in');
    expect((await draw()).status).toBe(401);
    expect((await draw({ passcode: 'nope' })).status).toBe(401);
    expect(await rowCount()).toBe(0);
    const d = await draw({ passcode: '  let-me-in ' });
    expect(d.status).toBe(200);
    const body = { drawId: d.json.items[0].drawId, slot: 1, verdict: 'fail' };
    expect((await mark(body)).status).toBe(401);
    expect((await mark({ ...body, passcode: 'nope' })).status).toBe(401);
    expect((await mark({ drawId: 'x', slot: 99, verdict: 'zzz' })).status).toBe(401); // access is checked before the body
    expect((await mark({ ...body, passcode: 'let-me-in' })).status).toBe(200);
    expect(reviewSummary(await reviewSet()).checked).toBe(1);
  });

  it('on a deployment with no DEMO_PASSCODE nobody can draw or mark, so a visitor cannot write the hand-check result', async () => {
    const d = await draw();
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('DEMO_PASSCODE', '');
    expect(reviewLocked()).toBe(true);
    expect((await draw()).status).toBe(403);
    expect((await draw({ passcode: 'anything' })).status).toBe(403);
    expect((await mark({ drawId: d.json.items[0].drawId, slot: 1, verdict: 'pass' })).status).toBe(403);
    expect(reviewSummary(await reviewSet()).checked).toBe(0);
  });

  it('knows when a passcode is needed and when the page is locked', () => {
    expect([reviewNeedsPasscode(), reviewLocked()]).toEqual([false, false]);
    vi.stubEnv('DEMO_PASSCODE', '   ');
    expect(reviewNeedsPasscode()).toBe(false);
    vi.stubEnv('DEMO_PASSCODE', 'secret');
    expect([reviewNeedsPasscode(), reviewLocked()]).toEqual([true, false]);
    vi.stubEnv('DEMO_PASSCODE', '');
    vi.stubEnv('DB_MODE', 'neon'); // the public database counts as a deployment even off Vercel
    expect(reviewLocked()).toBe(true);
    expect(reviewAccess('x')).toMatchObject({ ok: false, status: 403 });
  });
});
