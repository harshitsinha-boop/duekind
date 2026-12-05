import policy from '@/config/policy.json';
import type { AccountRow, Offer } from './types';

export interface StrategyPolicy {
  min_first_payment_pct: number;
  max_installments: number;
  max_discount_pct: number;
  recovery_factor: number;
  human_review: boolean;
}

export const POLICY = policy as unknown as {
  strategies: Record<string, StrategyPolicy>;
  urgency_by_bucket: Record<string, number>;
  fx: Record<string, number>;
  fx_note: string;
};

export interface OfferCheck {
  allowed: boolean;
  /** the closest offer that IS inside policy */
  counter: Offer;
  reasons: string[];
}

/**
 * Server-side policy guard. The agent (scripted, Gemini or Bolna via the check_offer tool)
 * may only say an offer out loud after this returns allowed=true.
 */
export function validateOffer(a: Pick<AccountRow, 'amount_due' | 'offer_min_first_payment' | 'offer_max_installments' | 'offer_max_discount_pct'>, o: Offer): OfferCheck {
  const reasons: string[] = [];
  const discount = Math.max(0, Math.min(o.discount_pct || 0, a.offer_max_discount_pct));
  if ((o.discount_pct || 0) > a.offer_max_discount_pct) reasons.push(`discount ${o.discount_pct}% is above the ${a.offer_max_discount_pct}% limit`);
  const installments = Math.max(1, Math.min(Math.round(o.installments || 1), a.offer_max_installments));
  if ((o.installments || 1) > a.offer_max_installments) reasons.push(`${o.installments} instalments is above the ${a.offer_max_installments} limit`);
  const settled = a.amount_due * (1 - discount / 100);
  const minFirst = Math.min(a.offer_min_first_payment, settled);
  let first = o.first_payment || 0;
  if (first < minFirst - 1) {
    reasons.push(`first payment ${Math.round(first)} is below the minimum ${Math.round(minFirst)}`);
    first = minFirst;
  }
  if (installments === 1 && first < settled - 1) {
    reasons.push('a single payment must cover the full (settled) amount');
    first = settled;
  }
  first = Math.min(first, settled);
  return { allowed: reasons.length === 0, counter: { first_payment: Math.round(first), installments, discount_pct: discount }, reasons };
}

/** The opening offer for a strategy (always inside policy). */
export function openingOffer(a: AccountRow): Offer {
  const s = a.strategy;
  if (s === 'Gentle reminder') return { first_payment: Math.round(a.amount_due), installments: 1, discount_pct: 0 };
  if (s === 'Partial settlement') {
    const d = Math.floor(a.offer_max_discount_pct / 2);
    return { first_payment: Math.round(a.amount_due * (1 - d / 100)), installments: 1, discount_pct: d };
  }
  const n = s === 'Hardship check' ? a.offer_max_installments : Math.min(3, a.offer_max_installments);
  return { first_payment: Math.max(a.offer_min_first_payment, Math.round(a.amount_due / n)), installments: n, discount_pct: 0 };
}
