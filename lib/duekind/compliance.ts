import compliance from '@/config/compliance.json';
import type { Market } from './types';

export const COMPLIANCE = compliance as unknown as {
  calling_windows: Record<Market, { timezone: string; start: string; end: string }>;
  rules: { id: string; label: string }[];
  banned_patterns: string[];
};

const BANNED = COMPLIANCE.banned_patterns.map((p) => new RegExp(p, 'i'));

/** Words that reveal a debt exists. Must not be said before identity is verified. */
const DEBT_WORDS = [
  /\b(overdue|outstanding|due|dues|debt|owe|owing|unpaid|arrears|emi|instal+ments?|settle|settlement|payment plan)\b/i,
  /\b(baaki|bakaya|udhaar|kisht|bhugtan)\b/i,
  /(बकाया|भुगतान|किस्त|कर्ज|देय)/,
  /(مستحق|متأخر|دين|قسط|أقساط|سداد|مبلغ)/,
  /(₹|aed|inr|rs\.?)\s?\d/i,
  /\d[\d,]{2,}\s?(rupees|dirhams?|درهم|रुपये)/i,
];

export function bannedHits(text: string): string[] {
  return BANNED.filter((r) => r.test(text)).map((r) => r.source);
}

export function disclosesDebt(text: string): boolean {
  return DEBT_WORDS.some((r) => r.test(text));
}

export interface WindowCheck { allowed: boolean; localTime: string; window: string; timezone: string }

export function callingWindow(market: Market, now = new Date()): WindowCheck {
  const w = COMPLIANCE.calling_windows[market];
  const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: w.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const allowed = localTime >= w.start && localTime < w.end;
  return { allowed, localTime, window: `${w.start}–${w.end}`, timezone: w.timezone };
}

export function ruleLabel(id: string): string {
  return COMPLIANCE.rules.find((r) => r.id === id)?.label ?? id;
}
