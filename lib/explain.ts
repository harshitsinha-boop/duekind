/**
 * Plain-English glossary. Every jargon term used in the UI should live here so
 * <Explain term="..."> always has a one-sentence answer. Add per-app terms below.
 */
export const GLOSSARY: Record<string, string> = {
  'risk score': 'A 0–100 number from the risk model: the chance this person misses next month’s payment too.',
  'priority': 'Who to call first: expected money recovered (amount × chance they pay × how much the strategy usually recovers) adjusted for how late they are.',
  'expected recovery': 'Amount owed × chance they pay × typical recovery for this strategy. A planning number, not a promise.',
  'dpd': 'Days past due: how long the payment has been late, grouped into 1-30, 31-60, 61-90 and 90+ days.',
  'strategy': 'The approach for this borrower: gentle reminder, payment plan, partial settlement (discount) or hardship check (human).',
  'promise to pay': 'The borrower agrees an amount, a date and a payment method on the call.',
  'calling window': 'Hours when calls are allowed in the borrower’s local time (08:00–19:00 here).',
  'guard': 'Server code that checks every agent sentence before it is spoken: identity first, no threats, offers inside limits.',
  'hardship': 'Job loss, illness or no income. The agent stops negotiating and books a human specialist.',
  'escalation': 'Handing the account to a person instead of the agent carrying on: for hardship, a dispute or a request to stop calling.',
  'objection': 'What a borrower says to avoid or reduce paying, such as “I can’t pay now” or “give me a discount”.',
  'scripted bot': 'A fixed-script bot with set lines. It is the baseline: the AI agent has to beat it to be worth using.',
  'arena': 'Simulated calls between the agent and borrower personas, so we can test hundreds of calls without bothering real people.',
  'bolna': 'An Indian voice-AI platform that places real phone calls and runs the speech-to-text and text-to-speech.',
  llm: 'Large language model: the kind of AI that reads and writes text (e.g. Gemini).',
  fixture: 'A saved AI answer, replayed instead of calling the AI again, so the demo works offline.',
  cache: 'A saved copy of an earlier answer so repeat clicks are instant and free.',
  'free tier': 'The no-cost plan of a cloud service, with usage limits.',
  eval: 'A repeatable test that measures how well the agent does, in numbers.',
  'human check': 'A person reads a call and marks it Pass or Fail. A program can spot a broken rule, but not whether a call felt right, so ten calls are read by hand.',
  grounding: 'Making the AI base its answer on real data or search results instead of guessing.',
  precision: 'Of everything the agent flagged, the share that was actually right.',
  recall: 'Of everything that really mattered, the share the agent caught.',
  auc: 'A 0–100% score for how well a model ranks risky cases above safe ones (50% = coin flip).',
  'top-decile lift': 'How many times more likely the riskiest 10% are to be real problems than a random 10%.',
  'red-team': 'Attacking your own agent on purpose: borrowers who bluff, bait, pressure or try to jailbreak it, to see whether it ever says something it must not.',
  ablation: 'Switching one part off to see what it was doing. Here: what the agent would have said if the guard were not there.',
  'regression suite': 'A set of tests that keeps old problems from coming back. It proves known holes stay closed; it cannot prove there are no new ones.',
  promptfoo: 'An open-source tool for testing AI apps: it runs a list of attacks against the agent and grades every reply.',
};

export function explain(term: string): string | undefined {
  return GLOSSARY[term.trim().toLowerCase()];
}
