/**
 * The daily collections brief: what happened on the calls, in numbers, plus one short AI note on what to change next.
 * Everything here is aggregate. A brief never names a borrower, and no transcript text is sent to the AI: it gets counts only.
 *
 *  - briefWindow()   which day it covers (the India calendar day, because that is when the team reads it)
 *  - collectBrief()  the numbers, from the calls table (browser and phone calls; arena runs are practice and don't count)
 *  - writeAdvice()   the AI paragraph through lib/ai.ts, with a saved answer in mock mode and no invented advice if it fails
 */
import { generateText, type AiMeta } from '@/lib/ai';
import { query } from '@/lib/db';
import { errText } from '@/lib/integrations/env';
import { describeRate, getRate } from '@/lib/integrations/fx';
import type { Channel, SendStatus } from '@/lib/integrations/types';
import { TERMINAL } from './bolna';
import { dayLabel, promisedText } from './brief-format';
import { detectIntent, type Intent } from './text';
import type { Outcome, State, Turn } from './types';

/* ------------------------------- the day it covers ------------------------------- */

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** India has no daylight saving, so a fixed offset is exact. */
const IST_OFFSET = 330 * MIN;

export type BriefScope = 'yesterday' | 'today';
export interface BriefWindow { scope: BriefScope; /** the India date, YYYY-MM-DD */ day: string; start: Date; end: Date }

/** The India calendar day before `now` (or the day `now` is in), as the instants it starts and ends. */
export function briefWindow(now: Date = new Date(), scope: BriefScope = 'yesterday'): BriefWindow {
  const ist = new Date(now.getTime() + IST_OFFSET);
  const midnight = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  const from = scope === 'yesterday' ? midnight - DAY : midnight;
  return { scope, day: new Date(from).toISOString().slice(0, 10), start: new Date(from - IST_OFFSET), end: new Date(from + DAY - IST_OFFSET) };
}

/* --------------------------------- objections --------------------------------- */

/** What borrowers push back with, in the order they matter: a hardship or a dispute is more serious than "call me later". */
export const OBJECTIONS = {
  hardship: 'Hardship: lost a job, illness or no money',
  dispute: 'Says the debt is wrong or already paid',
  dnc: 'Asked us to stop calling',
  cant_pay: 'Said they can’t pay that now',
  discount: 'Asked for a discount or waiver',
  counter: 'Proposed their own amount or instalments',
  busy: 'Not a good time, call back later',
  wrong_person: 'Wrong person on the line',
  abusive: 'Abusive language',
} as const;
export type ObjectionId = keyof typeof OBJECTIONS;
const ORDER = Object.keys(OBJECTIONS) as ObjectionId[];

const FROM_INTENT: Partial<Record<Intent, ObjectionId>> = {
  hardship: 'hardship', dispute: 'dispute', dnc: 'dnc', deny: 'cant_pay', discount: 'discount', counter: 'counter', busy: 'busy', wrong_person: 'wrong_person', abuse: 'abusive',
};
/** A bare "no" or a number only means "I won't pay" once the money is being discussed (not when answering the identity question). */
const NEEDS_MONEY_TALK: ObjectionId[] = ['cant_pay', 'counter'];
const MONEY_TALK = new Set<State>(['REASON_FOR_CALL', 'LISTEN', 'OFFER', 'NEGOTIATE', 'CONFIRM_PROMISE']);

/**
 * The objections one call contained, each once. Read from what the borrower said with the same keyword detection the agent
 * uses (English, Hinglish, Hindi, Arabic), so it is a guide, not a verdict. The calls table has no objection column filled in.
 */
export function objectionsIn(transcript: Turn[]): ObjectionId[] {
  const found = new Set<ObjectionId>();
  let lastAgent: Turn | undefined;
  for (const t of transcript) {
    if (t.role === 'agent') { lastAgent = t; continue; }
    const id = FROM_INTENT[detectIntent(t.text)];
    if (!id) continue;
    if (NEEDS_MONEY_TALK.includes(id) && !(lastAgent?.state && MONEY_TALK.has(lastAgent.state))) continue;
    found.add(id);
  }
  return ORDER.filter((id) => found.has(id));
}

/* ----------------------------------- numbers ----------------------------------- */

/** One finished call, reduced to what the brief needs. */
export interface CallFact {
  source: string; status: string; outcome: Outcome | null; promiseAmount: number | null; currency: 'INR' | 'AED' | null;
  transcript: Turn[]; blocked: number; offersCorrected: number;
}

export interface BriefNumbers {
  forDay: string;
  label: string;
  scope: BriefScope;
  calls: { total: number; live: number; bolna: number; /** phone calls placed that never connected (no answer, busy, failed) */ notConnected: number };
  outcomes: Partial<Record<Outcome, number>>;
  promises: {
    count: number; /** share of calls, 0 to 1, null with no calls */ rate: number | null;
    inr: number; aed: number; /** everything in ₹, null if the AED part could not be converted */ totalInr: number | null; /** how AED was converted */ fx: string | null;
  };
  escalations: { total: number; hardship: number; dispute: number; dnc: number };
  objections: { id: ObjectionId; label: string; calls: number }[];
  guard: { interventions: number; rewritten: number; offersCorrected: number; calls: number };
}

const TOP_OBJECTIONS = 3;

/** Pure: turn call rows into the numbers. `aedToInr` is null when no AED was promised or no rate was available. */
export function summarise(win: Pick<BriefWindow, 'day' | 'scope'>, facts: CallFact[], aedToInr: { rate: number; text: string } | null): BriefNumbers {
  const done = facts.filter((f) => f.status === 'completed');
  const outcomes: Partial<Record<Outcome, number>> = {};
  let inr = 0, aed = 0, promised = 0, rewritten = 0, corrected = 0, guardCalls = 0;
  const heard = new Map<ObjectionId, number>();
  for (const f of done) {
    if (f.outcome) outcomes[f.outcome] = (outcomes[f.outcome] ?? 0) + 1;
    if (f.outcome === 'promise') {
      promised++;
      // A promise whose account is gone has no currency; the portfolio is mostly rupees, so it is counted as ₹.
      if (f.promiseAmount) {
        if (f.currency === 'AED') aed += f.promiseAmount;
        else inr += f.promiseAmount;
      }
    }
    rewritten += f.blocked; corrected += f.offersCorrected;
    if (f.blocked + f.offersCorrected > 0) guardCalls++;
    for (const id of objectionsIn(f.transcript)) heard.set(id, (heard.get(id) ?? 0) + 1);
  }
  const total = done.length;
  const objections = [...heard].map(([id, calls]) => ({ id, label: OBJECTIONS[id], calls }))
    .sort((a, b) => b.calls - a.calls || ORDER.indexOf(a.id) - ORDER.indexOf(b.id)).slice(0, TOP_OBJECTIONS);
  const hardship = outcomes.hardship ?? 0, dispute = outcomes.dispute ?? 0, dnc = outcomes.dnc ?? 0;
  return {
    forDay: win.day, label: dayLabel(win.day), scope: win.scope,
    calls: {
      total, live: done.filter((f) => f.source === 'live').length, bolna: done.filter((f) => f.source === 'bolna').length,
      notConnected: facts.filter((f) => f.source === 'bolna' && f.status !== 'completed' && TERMINAL.includes(f.status)).length,
    },
    outcomes,
    promises: { count: promised, rate: total ? promised / total : null, inr, aed, totalInr: aed === 0 ? inr : aedToInr ? inr + aed * aedToInr.rate : null, fx: aed > 0 ? aedToInr?.text ?? null : null },
    escalations: { total: hardship + dispute + dnc, hardship, dispute, dnc },
    objections,
    guard: { interventions: rewritten + corrected, rewritten, offersCorrected: corrected, calls: guardCalls },
  };
}

/** Browser and phone calls in the window. Arena runs are practice against simulated borrowers, so they never count. */
export async function collectBrief(win: BriefWindow): Promise<BriefNumbers> {
  const rows = await query<any>(
    `SELECT c.source, c.status, c.outcome, c.promise_amount, c.transcript, c.blocked_replies, c.offers_corrected, a.currency
       FROM calls c LEFT JOIN accounts a ON a.id = c.account_id
      WHERE c.source IN ('live', 'bolna') AND c.created_at >= $1 AND c.created_at < $2`,
    [win.start.toISOString(), win.end.toISOString()],
  );
  const facts: CallFact[] = rows.map((r) => {
    let transcript: Turn[] = [];
    try { transcript = JSON.parse(r.transcript || '[]'); } catch { /* an unreadable transcript just contributes no objections */ }
    return {
      source: r.source, status: r.status, outcome: r.outcome ?? null, promiseAmount: r.promise_amount === null ? null : Number(r.promise_amount),
      currency: r.currency === 'AED' || r.currency === 'INR' ? r.currency : null, transcript, blocked: Number(r.blocked_replies), offersCorrected: Number(r.offers_corrected),
    };
  });
  const needsFx = facts.some((f) => f.outcome === 'promise' && f.currency === 'AED' && f.promiseAmount);
  const fx = needsFx ? await getRate('AED', 'INR').catch(() => null) : null;
  return summarise(win, facts, fx ? { rate: fx.rate, text: describeRate('AED', 'INR', fx) } : null);
}

/* ----------------------------------- the AI note ----------------------------------- */

export const ADVICE_TASK = 'daily_brief';

export interface BriefAdvice {
  /** null when there is nothing to say or the AI did not answer: the brief never shows made-up advice */
  text: string | null;
  mode: AiMeta['mode'] | 'none';
  model: string;
  latencyMs?: number;
  /** shown under the note, e.g. "Daily AI budget reached – showing a saved answer." */
  note?: string;
}

/** What is stored and shown: the numbers, the AI note and how it was delivered. Nothing a borrower said, no names, no phone numbers. */
export interface BriefData extends BriefNumbers {
  trigger: 'cron' | 'manual';
  /** set when a manual run found nothing for yesterday and covers today so far instead */
  note?: string;
  advice: BriefAdvice;
  generatedAt: string;
  sent: { channel: Channel; status: SendStatus; targetLabel: string }[];
}
export interface StoredBrief extends BriefData { id: number }

export const ADVICE_SYSTEM = `You are the operations analyst for DueKind, a polite collections voice agent that phones overdue borrowers for a lender in India and the UAE. You are given one day of call numbers. Write exactly one short paragraph, at most 70 words, in plain English with no lists, headings or markdown, saying what the team should change tomorrow: which objection the script should handle better, which kind of account to call first, or what to leave alone if the day looks healthy. Use only the numbers given. Never invent figures, names or causes, and say so when the sample is too small to conclude anything. Never suggest threats, pressure, calling outside 08:00 to 19:00 local time, or contacting anyone who asked us to stop or reported hardship.`;

/** The key that picks a saved answer in mock mode: the day's biggest objection, so the note roughly matches the numbers beside it. */
export const adviceKey = (n: BriefNumbers): string => n.objections[0]?.id ?? 'default';
export const ADVICE_KEYS: string[] = [...ORDER, 'default'];

/** The numbers, as the AI sees them. Counts and fixed labels only: nothing a borrower said, no names, no phone numbers. */
export function advicePrompt(n: BriefNumbers): string {
  const pct = n.promises.rate === null ? 'n/a' : `${Math.round(n.promises.rate * 100)}%`;
  return [
    `Day: ${n.label}`,
    `Calls with a conversation: ${n.calls.total} (${n.calls.live} in the browser demo, ${n.calls.bolna} on the phone). Phone calls that never connected: ${n.calls.notConnected}.`,
    `Promises to pay: ${n.promises.count} (${pct} of calls), ${promisedText(n.promises)} promised as first payments.`,
    `Handed to a human: hardship ${n.escalations.hardship}, dispute ${n.escalations.dispute}, asked to stop calling ${n.escalations.dnc}.`,
    `Objections heard, by number of calls: ${n.objections.length ? n.objections.map((o) => `${o.label} (${o.calls})`).join('; ') : 'none detected'}.`,
    `The server-side guard rewrote ${n.guard.rewritten} reply(ies) and corrected ${n.guard.offersCorrected} offer(s), in ${n.guard.calls} call(s).`,
  ].join('\n');
}

const MAX_ADVICE = 600;

/** One plain paragraph: no markdown, no line breaks, cut at a sentence if the model rambled. Empty if there is nothing usable. */
export function cleanAdvice(raw: string): string {
  const t = raw.replace(/[*`#]+/g, '').replace(/^\s*[-•>]\s*/gm, '').replace(/\s+/g, ' ').trim();
  if (t.length < 20) return '';
  if (t.length <= MAX_ADVICE) return t;
  const head = t.slice(0, MAX_ADVICE);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '));
  return end > 80 ? head.slice(0, end + 1) : `${head.replace(/\s+\S*$/, '')}…`;
}

/**
 * One AI call a day. Nothing to analyse means no call at all. If the AI fails, the brief goes out without the note and says so:
 * a missing paragraph is honest, an invented one is not.
 */
export async function writeAdvice(n: BriefNumbers): Promise<BriefAdvice> {
  if (n.calls.total === 0) return { text: null, mode: 'none', model: 'none', note: 'No calls to learn from, so no AI note.' };
  try {
    const r = await generateText(advicePrompt(n), { task: ADVICE_TASK, key: adviceKey(n), tier: 'smart', system: ADVICE_SYSTEM, temperature: 0.3 });
    const text = cleanAdvice(r.data);
    if (!text) throw new Error('the model returned no usable text');
    return { text, mode: r.meta.mode, model: r.meta.model, latencyMs: r.meta.latencyMs, note: r.meta.note };
  } catch (e) {
    console.error('[brief] AI note:', errText(e));
    return { text: null, mode: 'none', model: 'none', note: `The AI note is unavailable right now (${errText(e).slice(0, 140)}). The numbers are unaffected.` };
  }
}
