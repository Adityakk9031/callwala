// Creates (or updates) the single "callwala-caller" agent. Free — no call is placed.
// Usage: npm run create-agent            (with Take over to EXPO_PUBLIC_TRANSFER_TO_NUMBER if set)
//        npm run create-agent -- --no-transfer
import { env, fileCache, mask } from './env';
import { makeClient, SpekoError } from '../src/lib/speko/client';
import { ensureAgent, buildAgentBody } from '../src/lib/speko/agent';

const noTransfer = process.argv.includes('--no-transfer');
const opts = { ownerName: env.ownerName, transferTo: noTransfer ? undefined : env.transferTo || undefined };

async function main() {
  const speko = makeClient(env.apiKey);
  await fileCache.set({ agentId: (await fileCache.get())?.agentId ?? '', hash: 'force' }); // force PATCH/create
  const agentId = await ensureAgent(speko, opts, fileCache);
  console.log(`agentId = ${agentId}`);
  console.log(`transfer_call: ${opts.transferTo ? 'ON → ' + mask(opts.transferTo) : 'off'}`);
  const agent = await speko.req('GET', `/v1/agents/${agentId}`).catch(() => null);
  console.log('\nAgent as stored by Speko:\n' + JSON.stringify(agent ?? buildAgentBody(opts), null, 2));
}

main().catch((e) => {
  if (e instanceof SpekoError) console.error(`FAILED: HTTP ${e.status} on ${e.path}\n${JSON.stringify(e.body, null, 2)}`);
  else console.error('FAILED:', e);
  process.exit(1);
});
