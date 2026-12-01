// Cost estimate from speko.com/pricing and docs.speko.ai/concepts/call-rates (rates as of 2026-10-27).
// $0.09/min agent (STT+LLM+TTS) billed per second from answer to hangup.
// India mobile telephony ~$0.0569/min, India fixed ~$0.0488/min, billed in 60 s steps.
// A transfer adds a second leg to the user's phone at the telephony rate (rate not published separately).

export const AGENT_USD_PER_MIN = 0.09;
export const INDIA_MOBILE_USD_PER_MIN = 0.0569;
export const OTHER_USD_PER_MIN = 0.06; // rough fallback for non-India destinations

export function telephonyRate(e164: string) {
  return e164.startsWith('+91') ? INDIA_MOBILE_USD_PER_MIN : OTHER_USD_PER_MIN;
}

export interface CostEstimate {
  typical: number; // ~1 minute call, no transfer
  max: number; // full cap, no transfer
  maxWithTransfer: number; // full cap + transfer leg for the whole cap
}

export function estimateCost(to: string, maxSeconds: number, transferTo?: string): CostEstimate {
  const mins = Math.ceil(maxSeconds / 60);
  const tel = telephonyRate(to);
  const typical = AGENT_USD_PER_MIN + tel;
  const max = (maxSeconds / 60) * AGENT_USD_PER_MIN + mins * tel;
  const maxWithTransfer = transferTo ? max + mins * telephonyRate(transferTo) : max;
  return { typical, max, maxWithTransfer };
}

export const usd = (n: number) => `$${n < 1 ? n.toFixed(2) : n.toFixed(2)}`;
