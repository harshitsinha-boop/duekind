import './_env';
import { closeDb } from '../lib/db';
import { drawReviewSet } from '../lib/duekind/review';

/**
 * Draws a new set of ten transcripts for the hand-check at /evals/review, in whichever database .env.local points to (Neon on keys day).
 * Usage: npm run review:draw            the scripted bot (what the page's own button does)
 *        npm run review:draw -- llm     the AI agent: ten live Gemini calls, so only after the keys are set (AI_MODE=live)
 * Stop `npm run dev` first: the local database is single-process.
 */
const agent = process.argv[2] === 'llm' ? 'llm' : 'scripted';
try {
  const items = await drawReviewSet(agent);
  const engines = [...new Set(items.map((i) => i.engine))];
  console.log(`Drew ${items.length} transcripts (asked for: ${agent}; written by: ${engines.join(', ')}). Open /evals/review to mark them.`);
  if (agent === 'llm' && engines.some((e) => e !== 'gemini')) console.warn('Not every reply came from Gemini (no key or no quota?), so the page will say the scripted bot answered. Set AI_MODE=live and the keys, then draw again.');
  await closeDb();
  process.exit(0);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  await closeDb();
  process.exit(1);
}
