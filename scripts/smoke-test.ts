import './_env';

/** Usage: npm run smoke -- <base-url> [--live]   (default http://localhost:3000) */
const base = (process.argv.find((a) => a.startsWith('http')) ?? process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const live = process.argv.includes('--live');
let failed = 0;

async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const note = await fn();
    console.log(`✅ ${name}${note ? ' – ' + note : ''}`);
  } catch (e) {
    failed++;
    console.log(`❌ ${name} – ${(e as Error).message}`);
  }
}
async function get(p: string) {
  const r = await fetch(base + p);
  if (!r.ok) throw new Error(`${p} -> HTTP ${r.status}`);
  return r;
}

await check('home page', async () => { const t = await (await get('/')).text(); if (!/DueKind/.test(t)) throw new Error('hero missing'); });
await check('queue page', async () => { const t = await (await get('/queue')).text(); if (!/call queue/i.test(t)) throw new Error('queue missing'); });
await check('/api/health', async () => { const j: any = await (await get('/api/health')).json(); if (!j.ok) throw new Error(JSON.stringify(j)); return `db=${j.db} rows=${j.accounts}`; });
await check('agent turn (greeting)', async () => {
  const t = await (await get('/queue')).text();
  const id = t.match(/\/call\/(DK\d+)/)?.[1];
  if (!id) throw new Error('no account link on queue page');
  const r = await fetch(base + '/api/call/turn', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accountId: id, agent: 'llm', text: '' }) });
  const j: any = await r.json();
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  if (live && j.engine !== 'gemini') throw new Error(`expected gemini engine, got ${j.engine} (${j.engineNote ?? ''})`);
  return `engine=${j.engine} "${j.turn.reply_text.slice(0, 60)}"`;
});
await check('arena run', async () => {
  const r = await fetch(base + '/api/arena/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ personaId: 'cooperative', agent: 'scripted' }) });
  const j: any = await r.json();
  if (!r.ok || j.outcome !== 'promise') throw new Error(j.error ?? `outcome ${j.outcome}`);
  return `${j.turns} turns -> ${j.outcome}`;
});
await check('/arena, /calls, /how-it-works, /evals pages', async () => { for (const p of ['/arena', '/calls', '/how-it-works', '/evals']) await get(p); });

console.log(failed ? `\n${failed} check(s) failed` : '\nAll smoke checks passed');
process.exit(failed ? 1 : 0);
