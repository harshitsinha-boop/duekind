import './_env';
import { randomBytes } from 'node:crypto';
import { agentPayload, createAgent } from '../lib/duekind/bolna';

/**
 * Creates the two Bolna voice agents (India + UAE) that call this app's tools and webhook.
 *   npm run bolna:setup -- --print   # show the payload only
 * Needs BOLNA_API_KEY and APP_URL (your deployed https URL – Bolna cannot reach localhost).
 */
const print = process.argv.includes('--print');
const appUrl = process.env.APP_URL ?? '';
const token = process.env.BOLNA_WEBHOOK_TOKEN || randomBytes(18).toString('base64url');
if (!print && !/^https:\/\//.test(appUrl)) {
  console.error('Set APP_URL to your deployed https URL first (e.g. https://duekind.vercel.app). Bolna must be able to reach it.');
  process.exit(1);
}
if (print) {
  console.log(JSON.stringify(agentPayload('IN', appUrl || 'https://YOUR-APP.vercel.app', '<BOLNA_WEBHOOK_TOKEN>'), null, 2));
  process.exit(0);
}
if (!process.env.BOLNA_API_KEY) {
  console.error('Set BOLNA_API_KEY (Bolna dashboard -> Developers / API keys).');
  process.exit(1);
}
const ids: Record<string, string> = {};
for (const m of ['IN', 'AE'] as const) {
  ids[m] = await createAgent(agentPayload(m, appUrl, token));
  console.log(`created ${m} agent ${ids[m]}`);
}
console.log(`\nAdd these to .env.local AND to Vercel (Project -> Settings -> Environment Variables):\n`);
console.log(`BOLNA_AGENT_ID_IN=${ids.IN}\nBOLNA_AGENT_ID_AE=${ids.AE}\nBOLNA_WEBHOOK_TOKEN=${token}\nLIVE_CALL_PASSCODE=<choose one>\nLIVE_CALL_DAILY_CAP=5`);
