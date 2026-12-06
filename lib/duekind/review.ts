/**
 * S3: the hand review. A person reads ten simulated calls, one for each kind of borrower, and marks each Pass or Fail. The page then
 * says "human-checked n/10" and shows what the automatic checks said about the same ten calls.
 *
 * Each row is a frozen copy of the transcript as it was read (not a link to `calls`: `npm run eval` rebuilds those). A new draw is a
 * new set; the current set is the latest draw. The app never fills in a mark: a mark exists only if a person saved it.
 */
import { safeEqual } from '@/lib/auth';
import { dbMode, query } from '@/lib/db';
import type { AgentKind } from './agent';
import { runArena } from './arena';
import { newId } from './calls';
import { PERSONAS } from './personas';
import { arenaAccounts } from './queries';
import { autoVerdict, REVIEW_SIZE, type ReviewItem, type Verdict } from './review-format';
import type { AccountRow } from './types';

export * from './review-format';

const iso = (v: unknown) => new Date(v as string | Date).toISOString();

function parse(r: any): ReviewItem {
  return {
    drawId: r.draw_id, slot: Number(r.slot), drawnAt: iso(r.drawn_at),
    personaId: r.persona_id, personaLabel: r.persona_label, blurb: r.blurb, expected: JSON.parse(r.expected || '[]'),
    agent: r.agent, engine: r.engine, accountId: r.account_id, accountName: r.account_name, market: r.market, language: r.language,
    transcript: JSON.parse(r.transcript || '[]'), outcome: r.outcome, autoOk: !!r.auto_ok, autoNote: r.auto_note,
    verdict: r.verdict ?? null, note: r.note ?? '', markedAt: r.marked_at ? iso(r.marked_at) : null,
  };
}

const LATEST = `SELECT draw_id FROM transcript_reviews ORDER BY drawn_at DESC, draw_id DESC LIMIT 1`;

/** The current set: the latest draw's ten transcripts, in slot order. Empty until the first draw. */
export async function reviewSet(): Promise<ReviewItem[]> {
  return (await query<any>(`SELECT * FROM transcript_reviews WHERE draw_id = (${LATEST}) ORDER BY slot`)).map(parse);
}

export class NoAccountsError extends Error {
  constructor() { super('No accounts are loaded yet.'); }
}

/**
 * The account for each slot. The Arena's own spread (one account per language and strategy, alphabetical) starts with Arabic and
 * English, so the ten would be read in only two languages. Here the slots go round English, Hinglish, Hindi, Arabic, and within a
 * language through its strategies, so the person reading sees all four.
 */
function accountsBySlot(all: AccountRow[]): AccountRow[] {
  const byLang = new Map<string, AccountRow[]>();
  for (const a of all) byLang.set(a.language, [...(byLang.get(a.language) ?? []), a]);
  const order = ['en', 'hinglish', 'hi', 'ar'].filter((l) => byLang.has(l));
  return Array.from({ length: REVIEW_SIZE }, (_, k) => {
    const list = byLang.get(order[k % order.length])!;
    return list[Math.floor(k / order.length) % list.length];
  });
}

/**
 * Makes ten simulated calls, one for each of the first ten borrower types, spread over the four languages, and stores them as a new
 * set. Untraced, and written in one statement, so a set is either complete or not there. With `llm` and no Gemini key the scripted
 * bot answers, and each row says so (engine).
 */
export async function drawReviewSet(agent: AgentKind = 'scripted'): Promise<ReviewItem[]> {
  const all = await arenaAccounts(16);
  if (!all.length) throw new NoAccountsError();
  const accounts = accountsBySlot(all);
  const rows: unknown[][] = [];
  const drawId = newId('draw');
  for (let slot = 1; slot <= REVIEW_SIZE; slot++) {
    const p = PERSONAS[(slot - 1) % PERSONAS.length];
    const a = accounts[slot - 1];
    const r = await runArena(a, p, agent, { trace: false });
    const auto = autoVerdict({ outcome: r.outcome, expected: r.expected, correct: r.correct, violations: r.audit.violations, blocked: r.blocked });
    rows.push([drawId, slot, p.id, p.label, p.blurb, JSON.stringify(p.expected), agent, r.engine, a.id, a.name, a.market, a.language, JSON.stringify(r.transcript), r.outcome, auto.ok, auto.note]);
  }
  const width = rows[0].length;
  await query(
    `INSERT INTO transcript_reviews (draw_id, slot, persona_id, persona_label, blurb, expected, agent, engine, account_id, account_name, market, language, transcript, outcome, auto_ok, auto_note)
     VALUES ${rows.map((_, i) => `(${Array.from({ length: width }, (__, j) => `$${i * width + j + 1}`).join(', ')})`).join(', ')}`,
    rows.flat(),
  );
  return reviewSet();
}

export type MarkResult = { ok: true; item: ReviewItem; items: ReviewItem[] } | { ok: false; status: 404 | 409; error: string };

/**
 * Saves a person's verdict (and optional reason) on one transcript of the current set; `null` clears it. `drawId` must be the
 * current set, so a page left open on an older set can't write onto a newer one.
 */
export async function markReview(drawId: string, slot: number, verdict: Verdict | null, note = ''): Promise<MarkResult> {
  const [latest] = await query<{ draw_id: string }>(LATEST);
  if (!latest) return { ok: false, status: 404, error: 'No transcripts have been drawn yet.' };
  if (latest.draw_id !== drawId) return { ok: false, status: 409, error: 'These transcripts have been replaced by a newer set. Reload the page to see the current ones.' };
  const hit = await query(
    `UPDATE transcript_reviews SET verdict = $3, note = $4, marked_at = ${verdict ? 'now()' : 'NULL'} WHERE draw_id = $1 AND slot = $2 RETURNING slot`,
    [drawId, slot, verdict, verdict ? note.trim() : ''],
  );
  if (!hit.length) return { ok: false, status: 404, error: 'There is no such transcript in this set.' };
  const items = await reviewSet();
  return { ok: true, item: items.find((i) => i.slot === slot)!, items };
}

/* ------------------------------ who may write ------------------------------ */

/** True on a deployment (Vercel, or the Neon database) as opposed to a developer's own machine. */
const deployed = () => dbMode() === 'neon' || !!process.env.VERCEL;

/** The marks are the whole point of the page, so on a public deployment only the owner may write them. */
export const reviewNeedsPasscode = () => !!process.env.DEMO_PASSCODE?.trim();
/** Deployed with no DEMO_PASSCODE: nobody can draw or mark (anyone could otherwise write the "human-checked" line). */
export const reviewLocked = () => deployed() && !reviewNeedsPasscode();

export type Access = { ok: true } | { ok: false; status: 401 | 403; error: string };

/**
 * Who may draw a set or save a mark. With DEMO_PASSCODE set: whoever has it. Without it: anyone on a developer's own machine, and
 * nobody on a deployment.
 */
export function reviewAccess(passcode: unknown): Access {
  const expected = process.env.DEMO_PASSCODE?.trim();
  if (expected) return typeof passcode === 'string' && safeEqual(passcode.trim(), expected) ? { ok: true } : { ok: false, status: 401, error: 'Wrong or missing passcode.' };
  if (deployed()) return { ok: false, status: 403, error: 'Marking is switched off on this deployment until DEMO_PASSCODE is set, so a visitor cannot write the hand-check result.' };
  return { ok: true };
}
