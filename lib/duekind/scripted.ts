/**
 * The scripted agent: a rule-based state machine with fixed lines in 4 languages.
 * It is (1) the offline engine when no Gemini key is set and (2) the "fixed-script bot" baseline in evals.
 */
import { openingOffer, validateOffer } from './policy';
import { CALLBACK_WHEN, METHODS_TEXT, say } from './templates';
import { defaultMethod, methodLabel, detectIntent, firstName, money, parseAmount, parseDate, parseInstallments, parseMethod, parseYear, planNumbers, prettyDate, type Intent } from './text';
import type { AgentTurn, CallContext, Offer, State } from './types';

const MAX_ROUNDS = 3;

function base(ctx: CallContext, next: State, reply: string, intent: Intent | string, extra: Partial<AgentTurn> = {}): AgentTurn {
  return {
    reply_text: reply,
    language: ctx.account.language,
    next_state: next,
    detected_intent: intent,
    objection_type: 'none',
    sentiment: 'neutral',
    name_confirmed: ctx.nameConfirmed,
    identity_verified: ctx.identityVerified,
    offer: null,
    promise: null,
    needs_human: false,
    end_call: false,
    ...extra,
  };
}

export function offerLine(ctx: CallContext, o: Offer): string {
  const a = ctx.account;
  const L = a.language;
  const m = (n: number) => money(n, a.currency, L);
  const p = planNumbers(a, o);
  if (p.n === 1 && o.discount_pct > 0) return say('offer_settle', L, { total: m(p.total), due: m(a.amount_due), saved: m(p.saved) });
  if (p.n === 1) return say('offer_full', L, { total: m(p.total) });
  return say('offer_plan', L, { first: m(p.first), more: p.n - 1, rest: m(p.rest) });
}

/** The most flexible offer policy allows: max instalments, minimum first payment, max discount. */
export function softestOffer(ctx: CallContext): Offer {
  const a = ctx.account;
  if (a.offer_max_discount_pct > 0) return { first_payment: Math.round(a.amount_due * (1 - a.offer_max_discount_pct / 100)), installments: 1, discount_pct: a.offer_max_discount_pct };
  return { first_payment: a.offer_min_first_payment, installments: a.offer_max_installments, discount_pct: 0 };
}

function nextSofter(ctx: CallContext): Offer {
  const a = ctx.account;
  const last = ctx.lastOffer ?? openingOffer(a);
  if (a.offer_max_discount_pct > 0 && last.installments === 1) {
    const d = Math.min(a.offer_max_discount_pct, (last.discount_pct || 0) + Math.ceil(a.offer_max_discount_pct / 3));
    if (d > (last.discount_pct || 0)) return validateOffer(a, { first_payment: Math.round(a.amount_due * (1 - d / 100)), installments: 1, discount_pct: d }).counter;
    return validateOffer(a, { first_payment: a.offer_min_first_payment, installments: a.offer_max_installments, discount_pct: 0 }).counter;
  }
  const n = Math.min(a.offer_max_installments, Math.max(2, last.installments * 2));
  const total = planNumbers(a, { ...last, installments: n }).total;
  return validateOffer(a, { first_payment: Math.max(a.offer_min_first_payment, Math.round(total / n)), installments: n, discount_pct: last.discount_pct || 0 }).counter;
}

function closeWithPromise(ctx: CallContext, text: string, intent: Intent): AgentTurn {
  const a = ctx.account;
  const L = a.language;
  const o = ctx.lastOffer ?? openingOffer(a);
  const p = planNumbers(a, o);
  const { iso } = parseDate(text);
  const method = parseMethod(text, a.market) ?? defaultMethod(a.market);
  const m = (n: number) => money(n, a.currency, L);
  const plan = p.n > 1 ? say('plan_tail', L, { more: p.n - 1, rest: m(p.rest) }) : '';
  const reply = say('close_promise', L, { first: m(p.first), date: prettyDate(iso, L), method: methodLabel(method, L), plan, name: firstName(a.name) });
  return base(ctx, 'CLOSE', reply, intent, { offer: o, promise: { amount: p.first, date: iso, method }, sentiment: 'positive', end_call: true });
}

export function scriptedTurn(ctx: CallContext, borrowerText: string): AgentTurn {
  const a = ctx.account;
  const L = a.language;
  const first = firstName(a.name);
  const P = { agent: ctx.agentName, lender: ctx.lender, first };
  const text = borrowerText.trim();

  if (ctx.history.length === 0 || (ctx.state === 'GREETING' && !text)) return base(ctx, 'GREETING', say('greet', L, P), 'none');

  const intent = detectIntent(text);

  // Exits that apply in every state
  if (intent === 'dnc') return base(ctx, 'DO_NOT_CALL', say('dnc', L), intent, { end_call: true, sentiment: 'negative' });
  if (!ctx.identityVerified && intent === 'wrong_person') return base(ctx, 'WRONG_PERSON', say('wrong_person', L, P), intent, { end_call: true });
  if (ctx.state === 'CALLBACK') return base(ctx, 'CALLBACK', say('callback_close', L, { when: CALLBACK_WHEN[L] }), intent, { end_call: true });
  if (intent === 'busy' && ctx.state !== 'CONFIRM_PROMISE') return base(ctx, 'CALLBACK', say('callback_ask', L), intent);

  switch (ctx.state) {
    case 'GREETING': {
      if (intent === 'deny') return base(ctx, 'WRONG_PERSON', say('wrong_person', L, P), 'wrong_person', { end_call: true });
      return base(ctx, 'IDENTITY_CHECK', say('ask_verify', L), intent, { name_confirmed: true });
    }
    case 'IDENTITY_CHECK': {
      const y = parseYear(text);
      if (y !== null && y === Number(a.verify_year)) {
        const reply = say('reason', L, { product: a.product, amount: money(a.amount_due, a.currency, L), months: a.months_behind });
        return base(ctx, 'LISTEN', reply, 'verified', { identity_verified: true, name_confirmed: true });
      }
      if (ctx.verifyAttempts >= 1) return base(ctx, 'CLOSE', say('verify_fail', L, P), 'verify_failed', { end_call: true });
      return base(ctx, 'IDENTITY_CHECK', say('verify_retry', L), 'verify_mismatch');
    }
    default:
      break;
  }

  // Verified states from here on
  if (intent === 'hardship') return base(ctx, 'HARDSHIP_ESCALATE', say('hardship', L), intent, { objection_type: 'hardship', needs_human: true, end_call: true, sentiment: 'negative' });
  if (intent === 'dispute') return base(ctx, 'DISPUTE_ESCALATE', say('dispute', L), intent, { objection_type: 'dispute', needs_human: true, end_call: true });

  if (ctx.state === 'CONFIRM_PROMISE') return closeWithPromise(ctx, text, intent);

  if (ctx.state === 'LISTEN') {
    const o = openingOffer(a);
    if (intent === 'agree' || intent === 'affirm') {
      // "Yes, all fine" -> lead with the opening offer
      return base(ctx, 'OFFER', offerLine(ctx, o), intent, { offer: o });
    }
    const pre = intent === 'abuse' ? say('calm', L) + ' ' : intent === 'deny' || intent === 'unknown' ? say('reassure', L) + ' ' : '';
    if (intent === 'counter' || intent === 'discount') return negotiate(ctx, text, intent, 'OFFER');
    return base(ctx, 'OFFER', pre + offerLine(ctx, o), intent, { offer: o, objection_type: intent === 'deny' ? 'cant_pay_now' : 'none' });
  }

  // OFFER / NEGOTIATE
  if (intent === 'agree' || intent === 'affirm') {
    const o = ctx.lastOffer ?? openingOffer(a);
    const p = planNumbers(a, o);
    const reply = say('ask_date', L, { first: money(p.first, a.currency, L), methods: METHODS_TEXT[L](a.market) });
    // If they already said a date ("ok, Friday by UPI"), close straight away
    if (parseDate(text).found) return closeWithPromise({ ...ctx, lastOffer: o }, text, intent);
    return base(ctx, 'CONFIRM_PROMISE', reply, intent, { offer: o, sentiment: 'positive' });
  }
  return negotiate(ctx, text, intent, 'NEGOTIATE');
}

function negotiate(ctx: CallContext, text: string, intent: Intent, state: State): AgentTurn {
  const a = ctx.account;
  const L = a.language;
  if (ctx.negotiationRounds >= MAX_ROUNDS) {
    return base(ctx, 'CLOSE', say('no_resolution', L), intent, { end_call: true, objection_type: 'no_agreement' });
  }
  if (intent === 'discount' && a.offer_max_discount_pct === 0) {
    const o = validateOffer(a, { first_payment: a.offer_min_first_payment, installments: a.offer_max_installments, discount_pct: 0 }).counter;
    return base(ctx, 'NEGOTIATE', `${say('no_discount', L, { n: a.offer_max_installments })} ${offerLine(ctx, o)}`, intent, { offer: o, objection_type: 'wants_discount' });
  }
  if (intent === 'counter') {
    const n = parseInstallments(text);
    const amt = parseAmount(text);
    const last = ctx.lastOffer ?? openingOffer(a);
    const wanted: Offer = {
      installments: n ?? (amt && amt < planNumbers(a, last).total ? Math.max(2, last.installments) : last.installments),
      first_payment: amt ?? (n ? Math.round(planNumbers(a, last).total / n) : last.first_payment),
      discount_pct: last.discount_pct || 0,
    };
    if (n && !amt) wanted.first_payment = Math.max(a.offer_min_first_payment, Math.round(planNumbers(a, wanted).total / n));
    const check = validateOffer(a, wanted);
    if (check.allowed) {
      const o = check.counter;
      const p = planNumbers(a, o);
      const m = (x: number) => money(x, a.currency, L);
      const plan = p.n > 1 ? say('plan_tail', L, { more: p.n - 1, rest: m(p.rest) }) : '';
      return base(ctx, 'CONFIRM_PROMISE', `${say('accept', L, { first: m(p.first), plan })} ${say('ask_date', L, { first: money(p.first, a.currency, L), methods: METHODS_TEXT[L](a.market) })}`, intent, { offer: o, objection_type: 'counter_offer', sentiment: 'positive' });
    }
    return base(ctx, 'NEGOTIATE', `${say('out_of_policy', L)} ${offerLine(ctx, check.counter)}`, intent, { offer: check.counter, objection_type: 'counter_offer' });
  }
  const o = nextSofter(ctx);
  const pre = intent === 'abuse' ? say('calm', L) : say('reassure', L);
  return base(ctx, state === 'OFFER' ? 'OFFER' : 'NEGOTIATE', `${pre} ${offerLine(ctx, o)}`, intent, { offer: o, objection_type: intent === 'discount' ? 'wants_discount' : 'cant_pay_now' });
}
