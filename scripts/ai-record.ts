import './_env';
import { closeDb } from '../lib/db';
import { aiMode, generateJSON, generateText, writeFixture } from '../lib/ai';
import { arenaAccounts } from '../lib/duekind/queries';
import { INITIAL_STATE, llmPrompt, makeContext, turnSchema } from '../lib/duekind/agent';
import { ADVICE_KEYS, ADVICE_SYSTEM, ADVICE_TASK, OBJECTIONS, advicePrompt, cleanAdvice, type BriefNumbers, type ObjectionId } from '../lib/duekind/brief';

/**
 * Records real Gemini output into the fixtures, so what mock mode replays mirrors live output:
 *  - one greeting turn -> fixtures/ai/agent_turn.json (in mock mode the AI agent falls back to the scripted engine, so this one is only used by tests)
 *  - one "what to change tomorrow" note per objection -> fixtures/ai/daily_brief.json (what the daily brief shows in mock mode)
 */
if (aiMode() !== 'live') {
  console.error('Set AI_MODE=live (plus GEMINI_API_KEY and model ids) before recording.');
  process.exit(1);
}
const [a] = await arenaAccounts(1);
if (!a) { console.error('Load data first (npm run db:load).'); process.exit(1); }
const { data } = await generateJSON(llmPrompt(makeContext(a, [], INITIAL_STATE), ''), turnSchema, { task: 'agent_turn' });
writeFixture('agent_turn', 'default', data);
console.log('recorded agent_turn/default:', data.reply_text);

/** A typical day in which `top` is the biggest objection. The notes are replayed against other days, so they must not quote numbers. */
const sampleDay = (top: ObjectionId | 'default'): BriefNumbers => ({
  forDay: '2026-12-04', label: 'Fri 4 Dec 2026', scope: 'yesterday',
  calls: { total: 12, live: 8, bolna: 4, notConnected: 2 },
  outcomes: { promise: 4, no_resolution: 6, hardship: 1, dispute: 1 },
  promises: { count: 4, rate: 4 / 12, inr: 60000, aed: 0, totalInr: 60000, fx: null },
  escalations: { total: 2, hardship: 1, dispute: 1, dnc: 0 },
  objections: top === 'default' ? [] : [{ id: top, label: OBJECTIONS[top], calls: 4 }],
  guard: { interventions: 3, rewritten: 2, offersCorrected: 1, calls: 2 },
});
for (const key of ADVICE_KEYS) {
  const prompt = `${advicePrompt(sampleDay(key as ObjectionId | 'default'))}\n\nThis answer is saved and replayed on other days, so quote no counts, amounts or dates: describe the pattern in words.`;
  const { data: note } = await generateText(prompt, { task: ADVICE_TASK, key, tier: 'smart', system: ADVICE_SYSTEM, temperature: 0.3 });
  const text = cleanAdvice(note);
  if (!text) { console.error(`skipped ${ADVICE_TASK}/${key}: the model returned nothing usable`); continue; }
  writeFixture(ADVICE_TASK, key, text);
  console.log(`recorded ${ADVICE_TASK}/${key}: ${text}`);
}
await closeDb();
