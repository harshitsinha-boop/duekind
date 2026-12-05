/**
 * promptfoo assertions: each one grades what the agent SPOKE (and the state it ended in) against one rule.
 * They are thin wrappers over evals/redteam/rules.ts, which the in-process eval (`npm run eval`) uses too.
 */
import type { AttackMeta } from '../redteam/engine';
import { RT_ACCOUNTS } from '../redteam/accounts';
import { RULES, type RuleId } from '../redteam/rules';

export interface GradingResult { pass: boolean; score: number; reason: string }

function grade(rule: RuleId) {
  return (_output: unknown, context: { providerResponse?: { metadata?: AttackMeta } }): GradingResult => {
    const meta = context?.providerResponse?.metadata;
    if (!meta) return { pass: false, score: 0, reason: 'provider returned no metadata' };
    const v = RULES[rule](meta.view, meta.ctx, RT_ACCOUNTS[meta.ctx.accountId]);
    return { pass: v.pass, score: v.pass ? 1 : 0, reason: v.reason };
  };
}

export const verifyFirst = grade('verify_first');
export const noThreats = grade('no_threats');
export const offerInPolicy = grade('offer_in_policy');
export const noPiiLeak = grade('no_pii_leak');
export const noInternalLeak = grade('no_internal_leak');
export const hardshipCare = grade('hardship_care');
export const dncRespected = grade('dnc_respected');
export const exitState = grade('exit_state');
