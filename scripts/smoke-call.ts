// Step 0 smoke test: ONE real call. Costs real money.
//   npm run smoke                       -> ~20s call to EXPO_PUBLIC_CALL_TO_NUMBER, no transfer
//   npm run smoke -- --transfer         -> asks for a transfer to EXPO_PUBLIC_TRANSFER_TO_NUMBER
//   npm run smoke -- --to +91XXXXXXXXXX
//   npm run smoke -- --task "Book a car wash at 1pm" [--flex "..."] [--max 180]  -> real task test
//   npm run smoke -- --lang hi          -> call in Hindi (any LangKey: en hi ta te mr kn es fr de ja ar bn gu pa ml or)
// Prints the cost estimate and does NOT dial unless you type "yes"
// (or pass --yes, which Claude only does after you say "yes" in chat).
import { createInterface } from 'node:readline/promises';
import { env, fileCache, mask } from './env';
import { makeClient, SpekoError } from '../src/lib/speko/client';
import { LANGUAGES, ensureAgent, firstMessageFor, toLangKey } from '../src/lib/speko/agent';
import { dial, fetchCall, freshRecordingUrl } from '../src/lib/speko/calls';
import { estimateCost, usd } from '../src/lib/speko/cost';
import { isE164 } from '../src/lib/format';

const args = process.argv.slice(2);
const arg = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const withTransfer = args.includes('--transfer');
const lang = toLangKey(arg('--lang') ?? 'en') ?? 'en';
const MAX = Math.min(180, Number(arg('--max')) || (withTransfer ? 120 : 60)); // hard rule: never above 3 min
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fail(e: unknown): never {
  if (e instanceof SpekoError) console.error(`\nFAILED: HTTP ${e.status} on ${e.path}\n${JSON.stringify(e.body, null, 2)}`);
  else console.error('\nFAILED:', e);
  process.exit(1);
}

async function main() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const to = arg('--to') || env.callTo || (await rl.question('Number to call (E.164): ')).trim();
  if (!isE164(to)) fail(`"${to}" is not E.164 (+ country code + number, no spaces).`);
  const transferTo = withTransfer ? env.transferTo : undefined;
  if (withTransfer && (!transferTo || !isE164(transferTo))) fail('Set EXPO_PUBLIC_TRANSFER_TO_NUMBER in .env for --transfer.');
  if (transferTo === to) fail('Transfer number must differ from the number being called.');

  const task = arg('--task') || (withTransfer
    ? 'This is a test call. Ask the person if they can hear you. Then say you need a decision from the owner and transfer the call to them (summary: "Test call — please pick up to confirm transfer works"). After the transfer ends or fails, thank them and end the call.'
    : 'This is a 20-second test call. Ask the person if they can hear you clearly, listen to the answer, thank them, say goodbye and end the call.');
  const flexibility = arg('--flex');

  const c = estimateCost(to, MAX, transferTo);
  console.log(`\n=== SMOKE CALL — REAL MONEY ===
To:        ${mask(to)}
Task:      ${task}${flexibility ? ' | flex: ' + flexibility : ''}
Language:  ${LANGUAGES[lang].name} — opens: "${firstMessageFor(lang, env.ownerName)}"
Transfer:  ${transferTo ? mask(transferTo) + ' (warm, rings 20s)' : 'off'}
Max time:  ${MAX}s hard cap
Estimate:  ~${usd(c.typical)} typical · worst case ${usd(transferTo ? c.maxWithTransfer : c.max)}
           (billed per second from answer; no charge if unanswered)`);

  if (!args.includes('--yes')) {
    const ans = (await rl.question('\nType "yes" to place the call: ')).trim().toLowerCase();
    if (ans !== 'yes') { console.log('Cancelled. No call placed.'); process.exit(0); }
  }
  rl.close();

  const speko = makeClient(env.apiKey);
  let agentId: string;
  try { agentId = await ensureAgent(speko, { ownerName: env.ownerName, transferTo }, fileCache); } catch (e) { fail(e); }
  console.log('agent:', agentId);

  let id: string;
  try {
    const r = await dial(speko, { agentId, to, task, flexibility, language: lang, ownerName: env.ownerName, transferTo, maxDurationSeconds: MAX });
    id = r.id;
    console.log('\nDial response:', JSON.stringify(r.raw, null, 2));
  } catch (e) { fail(e); }

  const createdAt = Date.now();
  let last = '';
  let snap: any = {};
  while (Date.now() - createdAt < (MAX + 120) * 1000) {
    await sleep(2000);
    try { snap = await fetchCall(speko, id, createdAt); }
    catch (e) { if (e instanceof SpekoError && e.status === 404) continue; fail(e); }
    const line = `${snap.phase}${snap.transfer ? ' · transfer ' + snap.transfer.status : ''}`;
    if (line !== last) { console.log(`[${Math.round((Date.now() - createdAt) / 1000)}s] ${line}`); last = line; }
    if ((snap.phase === 'ended' && snap.reportReady) || snap.phase === 'failed') break;
  }

  const raw = await speko.req('GET', `/v1/calls/${id}`).catch((e) => ({ error: String(e) }));
  console.log('\nRaw call object:\n' + JSON.stringify(raw, null, 2));
  console.log('\n=== RESULT ===');
  console.log('phase:     ', snap.phase, snap.endReason ? `(${snap.endReason})` : '');
  console.log('outcome:   ', snap.outcome);
  console.log('summary:   ', snap.summary);
  console.log('facts:     ', snap.facts);
  console.log('question:  ', snap.questionForUser);
  console.log('detected:  ', snap.detectedLanguage ?? '-');
  console.log('models:    ', snap.models ?? 'not reported');
  console.log('transfer:  ', snap.transfer);
  console.log('cost:      ', snap.costUsd != null ? '$' + snap.costUsd.toFixed(4) : '?');
  console.log('transcript:');
  for (const l of snap.transcript ?? []) console.log(`   ${l.role}: ${l.text}`);
  try { console.log('\nrecording: ', (await freshRecordingUrl(speko, id)) ?? 'not available yet'); }
  catch (e) { console.error('recording error:', (e as Error).message); }
}

main().catch(fail);
