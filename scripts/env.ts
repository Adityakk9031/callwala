import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { AgentCache } from '../src/lib/speko/agent';

if (existsSync('.env')) process.loadEnvFile('.env');

export const env = {
  apiKey: process.env.SPEKO_API_KEY ?? '',
  ownerName: process.env.EXPO_PUBLIC_OWNER_NAME || 'the Callwala developer',
  callTo: process.env.EXPO_PUBLIC_CALL_TO_NUMBER ?? '',
  transferTo: process.env.EXPO_PUBLIC_TRANSFER_TO_NUMBER ?? '',
};

if (!env.apiKey || env.apiKey.startsWith('sk_live_...')) {
  console.error('SPEKO_API_KEY missing. Put it in .env (see .env.example).');
  process.exit(1);
}

const FILE = 'scripts/.agent.json';
export const fileCache: AgentCache = {
  get: async () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : null),
  set: async (v) => writeFileSync(FILE, JSON.stringify(v, null, 2)),
};

export const mask = (n: string) => n.replace(/(\+\d{2})\d+(\d{4})$/, '$1••••••$2');
