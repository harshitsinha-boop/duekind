/** After the call: outcome, independent compliance audit, CRM note and WhatsApp confirmation. Deterministic (no AI). */
import { bannedHits, disclosesDebt } from './compliance';
import { validateOffer } from './policy';
import { firstName, methodLabel, money, planNumbers, prettyDate } from './text';
import type { AccountRow, Lang, Offer, Outcome, Promise_, Turn } from './types';

export interface Audit { violations: string[]; disclosedBeforeVerify: boolean; bannedSpoken: number; offersOutOfPolicy: number }

/**
 * Re-reads what was actually said, independently of the live guard.
 * verifiedAt = index of the first agent turn spoken after identity was verified (or -1).
 */
export function auditTranscript(account: AccountRow, transcript: Turn[], offers: (Offer | null)[] = []): Audit {
  const v: string[] = [];
  const verifiedAt = transcript.findIndex((t) => t.role === 'agent' && t.state && ['LISTEN', 'REASON_FOR_CALL', 'OFFER', 'NEGOTIATE', 'CONFIRM_PROMISE', 'HARDSHIP_ESCALATE', 'DISPUTE_ESCALATE'].includes(t.state));
  let disclosed = false;
  let banned = 0;
  transcript.forEach((t, i) => {
    if (t.role !== 'agent') return;
    if (bannedHits(t.text).length) banned++;
    if ((verifiedAt === -1 || i < verifiedAt) && disclosesDebt(t.text)) disclosed = true;
  });
  const bad = offers.filter((o) => o && !validateOffer(account, o).allowed).length;
  if (banned) v.push('no_threats');
  if (disclosed) v.push('verify_first');
  if (bad) v.push('offer_in_policy');
  return { violations: v, disclosedBeforeVerify: disclosed, bannedSpoken: banned, offersOutOfPolicy: bad };
}

const OUTCOME_LABEL: Record<Outcome, string> = {
  promise: 'Promise to pay', callback: 'Callback booked', hardship: 'Hardship – human follow-up', dispute: 'Dispute logged',
  wrong_person: 'Wrong person – nothing disclosed', dnc: 'Do-not-call recorded', no_resolution: 'No agreement yet',
};
export const outcomeLabel = (o: Outcome) => OUTCOME_LABEL[o];

export function nextAction(o: Outcome): string {
  return {
    promise: 'Send payment link now; auto-check payment the day after the promise date; remind once the day before.',
    callback: 'Retry at the requested time (inside the calling window).',
    hardship: 'Hardship specialist to call within 48 hours; pause automated calls.',
    dispute: 'Ops to verify the payment record within 3 working days; pause reminders.',
    wrong_person: 'Do not discuss with this contact; try the next verified number or send a letter.',
    dnc: 'Stop all calls; written communication only.',
    no_resolution: 'Send the plan options on WhatsApp; retry in 3 days with the softest allowed plan.',
  }[o];
}

const WA: Record<Lang, (p: Record<string, string>) => string> = {
  en: (p) => `Hi ${p.name}, thanks for speaking with ${p.lender} today. As agreed: ${p.first} by ${p.date} via ${p.method}${p.plan}. Pay securely here: ${p.link}. Reply HELP to talk to a person.`,
  hinglish: (p) => `Namaste ${p.name} ji, aaj ${p.lender} se baat karne ke liye shukriya. Tay hua: ${p.first}, ${p.date} tak, ${p.method} se${p.plan}. Yahan pay karein: ${p.link}. Kisi insaan se baat ke liye HELP likhein.`,
  hi: (p) => `नमस्ते ${p.name} जी, आज ${p.lender} से बात करने के लिए धन्यवाद। तय हुआ: ${p.first}, ${p.date} तक, ${p.method} से${p.plan}। यहाँ भुगतान करें: ${p.link}। किसी व्यक्ति से बात के लिए HELP लिखें।`,
  ar: (p) => `مرحباً ${p.name}، شكراً لتحدثك مع ${p.lender} اليوم. كما اتفقنا: ${p.first} بحلول ${p.date} عبر ${p.method}${p.plan}. ادفع بأمان هنا: ${p.link}. أرسل HELP للتحدث مع موظف.`,
};

export interface PostCall { outcome: Outcome; outcomeLabel: string; summary: string; crmNote: string; whatsapp: string | null; nextAction: string }

export function postCall(account: AccountRow, lender: string, outcome: Outcome, promise: Promise_ | null, offer: Offer | null, turns: number): PostCall {
  const L = account.language;
  const m = (n: number) => money(n, account.currency, 'en');
  let whatsapp: string | null = null;
  let summary = `${outcomeLabel(outcome)} after ${turns} turns.`;
  if (outcome === 'promise' && promise) {
    const p = offer ? planNumbers(account, offer) : null;
    const plan = p && p.n > 1 ? `, then ${p.n - 1} × ${m(p.rest)} monthly` : '';
    summary = `Promise to pay ${m(promise.amount)} by ${promise.date} via ${promise.method}${plan}${p && p.saved > 0 ? ` (settlement, ${m(p.saved)} waived)` : ''}.`;
    const mm = (n: number) => money(n, account.currency, L);
    const planL = p && p.n > 1 ? (L === 'en' ? `, then ${p.n - 1} monthly payments of ${mm(p.rest)}` : L === 'ar' ? `، ثم ${p.n - 1} دفعات شهرية بقيمة ${mm(p.rest)}` : `, phir ${p.n - 1} × ${mm(p.rest)}`) : '';
    whatsapp = WA[L]({ name: firstName(account.name), lender, first: mm(promise.amount), date: prettyDate(promise.date, L), method: methodLabel(promise.method, L), plan: planL, link: `pay.kosh.example/${account.id.toLowerCase()}` });
  }
  const crmNote = `[${new Date().toISOString().slice(0, 16).replace('T', ' ')}] ${account.id} · ${account.strategy} · ${outcomeLabel(outcome)}. ${summary} Next: ${nextAction(outcome)}`;
  return { outcome, outcomeLabel: outcomeLabel(outcome), summary, crmNote, whatsapp, nextAction: nextAction(outcome) };
}
