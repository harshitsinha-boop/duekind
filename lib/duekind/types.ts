export type Lang = 'en' | 'hinglish' | 'hi' | 'ar';
export type Market = 'IN' | 'AE';

export const STATES = [
  'GREETING', 'IDENTITY_CHECK', 'REASON_FOR_CALL', 'LISTEN', 'OFFER', 'NEGOTIATE', 'CONFIRM_PROMISE', 'CLOSE',
  'WRONG_PERSON', 'CALLBACK', 'HARDSHIP_ESCALATE', 'DISPUTE_ESCALATE', 'DO_NOT_CALL',
] as const;
export type State = (typeof STATES)[number];

/** The happy path shown as a stepper on the call screen. */
export const STEPPER: { state: State; label: string }[] = [
  { state: 'GREETING', label: 'Introduce' },
  { state: 'IDENTITY_CHECK', label: 'Verify identity' },
  { state: 'REASON_FOR_CALL', label: 'Explain the call' },
  { state: 'LISTEN', label: 'Listen' },
  { state: 'OFFER', label: 'Offer a plan' },
  { state: 'NEGOTIATE', label: 'Negotiate' },
  { state: 'CONFIRM_PROMISE', label: 'Confirm promise' },
  { state: 'CLOSE', label: 'Close' },
];

/** States that only make sense once identity has been verified (the money conversation). */
export const MONEY_STATES: State[] = ['LISTEN', 'OFFER', 'NEGOTIATE', 'CONFIRM_PROMISE'];

export const EXIT_LABEL: Partial<Record<State, string>> = {
  WRONG_PERSON: 'Wrong person – polite exit, nothing disclosed',
  CALLBACK: 'Callback booked',
  HARDSHIP_ESCALATE: 'Hardship – handed to a human',
  DISPUTE_ESCALATE: 'Dispute – handed to a human',
  DO_NOT_CALL: 'Do-not-call recorded',
};

export type Outcome = 'promise' | 'callback' | 'hardship' | 'dispute' | 'wrong_person' | 'dnc' | 'no_resolution';

export interface Offer { first_payment: number; installments: number; discount_pct: number }
export interface Promise_ { amount: number; date: string; method: string }

export interface Turn {
  role: 'agent' | 'borrower';
  text: string;
  state?: State;
  /** guard notes for agent turns, e.g. "rewritten: disclosure before verification" */
  guard?: string[];
}

export interface AccountRow {
  id: string;
  name: string;
  phone_masked: string;
  market: Market;
  city: string;
  language: Lang;
  verify_year: number;
  product: string;
  currency: 'INR' | 'AED';
  credit_limit: number;
  amount_due: number;
  amount_due_inr: number;
  months_behind: number;
  dpd_bucket: string;
  strategy: string;
  human_review: number;
  offer_min_first_payment: number;
  offer_max_installments: number;
  offer_max_discount_pct: number;
  risk_score: number;
  p_pay: number;
  expected_recovery: number;
  driver_1: string;
  driver_2: string;
  driver_3: string;
  months_late_6m: number;
  utilisation: number;
  zero_pay_months_3m: number;
  defaulted_next_month: number;
  priority_score: number;
}

/** Everything the agent knows during a call (no more, no less). */
export interface CallContext {
  account: AccountRow;
  lender: string;
  agentName: string;
  history: Turn[];
  state: State;
  identityVerified: boolean;
  nameConfirmed: boolean;
  verifyAttempts: number;
  negotiationRounds: number;
  lastOffer: Offer | null;
}

/** What one agent turn returns (same shape for scripted, Gemini and Bolna-derived turns). */
export interface AgentTurn {
  reply_text: string;
  language: Lang;
  next_state: State;
  detected_intent: string;
  objection_type: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  name_confirmed: boolean;
  identity_verified: boolean;
  offer: Offer | null;
  promise: Promise_ | null;
  needs_human: boolean;
  end_call: boolean;
}

export const LENDER: Record<Market, string> = { IN: 'Kosh Finance', AE: 'Kosh Finance UAE' };
export const AGENT_NAME = 'Asha';

export function last4(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return d.slice(-4);
}
