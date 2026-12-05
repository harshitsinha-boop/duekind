import './_env';
import { closeDb } from '../lib/db';
import { notify } from '../lib/integrations/notify';
import { sendEmail } from '../lib/integrations/email';
import { sendWhatsApp } from '../lib/integrations/whatsapp';
import { langfuseProject, scoreTrace, traced } from '../lib/integrations/trace';

/** Sends ONE test message to the owner only. Usage: npm run send:test -- slack|telegram|email|whatsapp|langfuse */
const ch = process.argv[2];
const source = 'setup:keys';
let res;
if (ch === 'slack' || ch === 'telegram') res = await notify({ title: 'Test message', text: 'Your integration works. This was sent by npm run send:test.', level: 'success', source });
else if (ch === 'email') res = await sendEmail({ subject: 'Test message', text: 'Your Resend integration works.', html: '<p>Your Resend integration works.</p>', source });
else if (ch === 'whatsapp') res = await sendWhatsApp({ text: 'Your WhatsApp integration works.', source });
else if (ch === 'langfuse') {
  // Unlike spans and scores (sent quietly, so a call never waits on them), this asks Langfuse straight out whether the keys work.
  try {
    console.log(`Langfuse accepts these keys: project "${await langfuseProject()}".`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    await closeDb();
    process.exit(1);
  }
  const call = { id: `setup-test-${Date.now().toString(36)}`, name: 'DueKind setup test', tags: ['setup-test'] };
  await traced({ name: 'turn 1', type: 'agent', call, input: 'Hello from npm run send:test', output: 'Your Langfuse integration works.' }, async () => {
    await traced({ name: 'engine · scripted', type: 'span', output: 'Your Langfuse integration works.' }, async () => undefined);
  });
  await scoreTrace(call.id, [{ name: 'outcome', value: 'promise', type: 'CATEGORICAL' }, { name: 'correct', value: 1, type: 'BOOLEAN', comment: 'setup test' }]);
  console.log('Sent one test trace, "DueKind setup test" (a turn, its engine step, and two scores). It shows up under Tracing → Traces in a few seconds.');
  await closeDb();
  process.exit(0);
} else {
  console.error('Usage: npm run send:test -- slack|telegram|email|whatsapp|langfuse');
  process.exit(2);
}
console.log(res.message + (res.error ? `\n${res.error}` : ''));
await closeDb();
process.exit(res.status === 'failed' ? 1 : 0);
