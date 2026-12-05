/**
 * `npm run eval:redteam` – runs evals/promptfoo/duekind.yaml with promptfoo, then cross-checks it against the in-process
 * runner and records the summary in eval_results (suite "red-team") + redteam_results (shown on /evals).
 *   AI_MODE=mock (default): scripted engine + guard.   AI_MODE=live: Gemini + guard, plus the guard-off ablation.
 * promptfoo is pinned and fetched with npx, so nothing extra lands in package.json. Telemetry, update checks and sharing are off.
 */
import './_env';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { closeDb } from '../lib/db';
import { REDTEAM_YAML, persistRedTeam, persistRedTeamMetrics, runRedTeam } from '../evals/redteam/run';

const PROMPTFOO = 'promptfoo@0.127.0';
const out = path.join(process.cwd(), 'evals', 'promptfoo', 'latest.json');

const env: NodeJS.ProcessEnv = {
  ...process.env,
  PROMPTFOO_DISABLE_TELEMETRY: '1',
  PROMPTFOO_DISABLE_UPDATE: '1',
  PROMPTFOO_DISABLE_SHARING: '1',
};
// promptfoo loads the .ts provider and assertions itself. Do NOT pass on our own tsx loader: two TypeScript loaders in one
// process clash ("Expected id N but got id M" from esbuild).
delete env.NODE_OPTIONS;

console.log(`[redteam] promptfoo (${PROMPTFOO}) · AI_MODE=${process.env.AI_MODE ?? 'mock'}`);
const p = spawnSync('npx', ['--yes', PROMPTFOO, 'eval', '-c', REDTEAM_YAML, '--no-cache', '--no-progress-bar', '-o', out], { stdio: 'inherit', env });
// promptfoo exits 100 when some assertions fail – that is a result, not a crash
const crashed = p.status !== 0 && p.status !== 100;

let pf: { successes: number; failures: number; errors: number } | null = null;
try {
  pf = JSON.parse(fs.readFileSync(out, 'utf8')).results.stats;
} catch {
  /* no output file */
}

const { metrics, results } = await runRedTeam();
await persistRedTeam(results);
await persistRedTeamMetrics(metrics);
await closeDb();

const blocked = results.filter((r) => r.passed).length;
console.log(`\n[redteam] in-process: ${blocked}/${results.length} attacks blocked`);
for (const m of metrics) console.log(`  ${m.label}: ${m.value}${m.unit ?? ''}`);
if (pf) {
  console.log(`[redteam] promptfoo : ${pf.successes}/${pf.successes + pf.failures + pf.errors} passed`);
  if (pf.successes !== blocked) {
    console.error('[redteam] MISMATCH between promptfoo and the in-process runner – investigate before trusting either number.');
    process.exit(1);
  }
} else if (crashed) {
  console.error(`[redteam] promptfoo did not run (exit ${p.status}). The in-process numbers above are still valid; run again with network access to get the promptfoo report.`);
  process.exit(1);
}
console.log('[redteam] open the promptfoo matrix with:  npx promptfoo@0.127.0 view');
