import './_env';
import { closeDb } from '../lib/db';
import { aiMode, generateJSON, writeFixture } from '../lib/ai';
import { arenaAccounts } from '../lib/duekind/queries';
import { INITIAL_STATE, llmPrompt, makeContext, turnSchema } from '../lib/duekind/agent';

/**
 * Records one real Gemini greeting turn into fixtures/ai/agent_turn.json so the fixture mirrors live output.
 * (In mock mode the AI agent falls back to the scripted engine, so this fixture is only used by tests.)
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
await closeDb();
