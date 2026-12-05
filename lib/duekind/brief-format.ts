/**
 * The words of the daily brief. Pure functions with no server imports, so the Slack message, the email, the Outbox text and the
 * card on /automations all say the same thing in the same way (and the card can use them in the browser).
 */
import { money } from './text';
import type { BriefAdvice, BriefNumbers } from './brief';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Fri 4 Dec 2026". Built by hand so the server and the browser can never disagree about the wording. */
export function dayLabel(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return `${WEEKDAY[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const inr = (n: number) => money(n, 'INR', 'en');

/** "₹41,500", "AED 1,500 (≈ ₹30,400)" or "₹30,000 + AED 1,500 (≈ ₹60,400 in all)". */
export function promisedText(p: BriefNumbers['promises']): string {
  if (p.count === 0) return 'nothing';
  if (p.aed === 0) return inr(p.inr);
  const aed = money(p.aed, 'AED', 'en');
  if (p.totalInr === null) return p.inr > 0 ? `${inr(p.inr)} + ${aed}` : aed;
  return p.inr > 0 ? `${inr(p.inr)} + ${aed} (≈ ${inr(p.totalInr)} in all)` : `${aed} (≈ ${inr(p.totalInr)})`;
}

/** What the day is called in a title: the date, or "today so far" when a manual run had nothing for yesterday. */
export const coverage = (n: Pick<BriefNumbers, 'label' | 'scope'>) => (n.scope === 'today' ? `${n.label} (so far)` : n.label);

/*
 * The next five read as the value under a label ("Calls: …", "Promises: …"), in Slack, the email and the Outbox.
 */
export function callsLine(n: BriefNumbers): string {
  const never = n.calls.notConnected ? `${plural(n.calls.notConnected, 'phone call')} that never connected` : '';
  if (n.calls.total === 0) return never ? `none (${never})` : 'none';
  const split = [n.calls.live ? `${n.calls.live} browser demo` : '', n.calls.bolna ? `${n.calls.bolna} phone` : ''].filter(Boolean).join(', ');
  return `${n.calls.total.toLocaleString('en-IN')} (${split})${never ? `, plus ${never}` : ''}`;
}

export function promisesLine(n: BriefNumbers): string {
  if (n.promises.count === 0) return 'none';
  const share = n.promises.rate === null ? '' : ` (${Math.round(n.promises.rate * 100)}% of calls)`;
  return `${n.promises.count.toLocaleString('en-IN')}${share}, ${promisedText(n.promises)} promised as first payments`;
}

export function escalationsLine(n: BriefNumbers): string {
  const e = n.escalations;
  return e.total === 0 ? 'none' : `${e.total} (hardship ${e.hardship}, dispute ${e.dispute}, do-not-call ${e.dnc})`;
}

export function objectionsLine(n: BriefNumbers): string {
  return n.objections.length ? n.objections.map((o) => `${o.label} (${o.calls})`).join('; ') : 'none detected';
}

export function guardLine(n: BriefNumbers): string {
  const g = n.guard;
  if (g.interventions === 0) return 'nothing needed fixing';
  return `stepped in ${plural(g.interventions, 'time')} across ${plural(g.calls, 'call')}: ${plural(g.rewritten, 'reply', 'replies')} rewritten, ${plural(g.offersCorrected, 'offer')} corrected`;
}

/** Where the AI paragraph came from, in plain words. */
export function adviceSource(a: BriefAdvice): string {
  if (a.mode === 'mock') return 'a saved demo response (AI_MODE=mock)';
  if (a.mode === 'cache') return `a cached ${a.model} answer`;
  if (a.mode === 'live') return `${a.model}, live`;
  return 'not generated';
}

/** The one-line headline (after the date): used for the job's summary and the email subject. */
export function headline(n: BriefNumbers): string {
  if (n.calls.total === 0) return 'no calls';
  const promises = n.promises.count ? `${plural(n.promises.count, 'promise')} (${promisedText(n.promises)})` : 'no promises';
  return `${plural(n.calls.total, 'call')}, ${promises}, ${n.escalations.total} handed to a human`;
}

/** The short tail of the email subject: subjects get cut off at about 70 characters, so no amounts here. */
export function subjectTail(n: BriefNumbers): string {
  return n.calls.total === 0 ? 'no calls' : `${plural(n.calls.total, 'call')}, ${plural(n.promises.count, 'promise')}`;
}
