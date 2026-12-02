// After you were connected into a call (warm transfer), Speko's live transcript has a gap: the agent
// stops listening while you talk, and it can miss the business's last words ("booking ho gaya").
// So once such a call ends we transcribe the FULL recording with Speko's speech-to-text and ask
// Speko's LLM what was actually agreed. Only Speko is contacted (api.speko.dev, router.speko.dev).
import * as FS from 'expo-file-system/legacy';
import { makeClient } from './speko/client';
import { freshRecordingUrl } from './speko/calls';
import { intentLanguage } from './speko/agent';
import type { CallRecord, Outcome } from './speko/types';

const SPEKO = 'https://api.speko.dev';
const ROUTER = 'https://router.speko.dev/v1/chat/completions';
const MODEL = 'baseten/deepseek-ai/DeepSeek-V4.1-Flash';

export interface Heard {
  outcome: Outcome;
  summary?: string;
  facts?: string[];
  question?: string;
}

/** Speko's transcribe SSE body: the `done` event's text, else the last transcript. */
export function textFromSSE(body: string) {
  let last = '';
  let done = '';
  let event = '';
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) {
      try {
        const d = JSON.parse(line.slice(5).trim());
        if (event === 'transcript' && typeof d.text === 'string') last = d.text;
        if (event === 'done') done = d.text ?? d.transcript ?? '';
      } catch { /* ignore */ }
    }
  }
  return (done || last).trim();
}

/** Download the call recording and run it through Speko speech-to-text. undefined = not ready yet. */
export async function transcribeRecording(apiKey: string, rec: CallRecord): Promise<string | undefined> {
  const url = await freshRecordingUrl(makeClient(apiKey), rec.id);
  if (!url) return undefined;
  const file = `${FS.cacheDirectory}heard-${rec.id}.ogg`;
  try {
    const dl = await FS.downloadAsync(url, file);
    if (dl.status >= 400) return undefined;
    const res = await FS.uploadAsync(`${SPEKO}/v1/transcribe`, file, {
      httpMethod: 'POST',
      uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'audio/ogg',
        'x-speko-intent': JSON.stringify({ language: intentLanguage(rec.language, rec.to), region: 'global' }),
        'x-speko-stt-options': JSON.stringify({ workload: 'transcription' }),
      },
    });
    if (res.status >= 400) throw new Error(`transcribe ${res.status}`);
    return textFromSSE(res.body) || '';
  } finally {
    void FS.deleteAsync(file, { idempotent: true });
  }
}

/** Ask Speko's LLM what the call really ended with, using the full-recording text. */
export async function judgeCall(apiKey: string, rec: CallRecord, fullText: string): Promise<Heard | undefined> {
  const live = (rec.transcript ?? []).map((l) => `${l.role === 'agent' ? 'AGENT' : l.role === 'them' ? 'THEM' : 'SYSTEM'}: ${l.text}`).join('\n').slice(-3000);
  const sys = `An AI assistant phoned a business for ${rec.ownerName}. Mid-call it connected ${rec.ownerName} into the call; they talked directly, then ${rec.ownerName} left and the assistant came back.
You get (1) the assistant's live transcript, which has NO lines for the time ${rec.ownerName} was on the call and may cut off the business's last words, and (2) a transcript of the FULL recording (one block of text, no speaker labels; while ${rec.ownerName} was on, mostly the business is audible).
Decide what the call finally achieved for the task. Return ONLY minified JSON:
{"outcome": "done" if the business clearly confirmed the booking/request (e.g. "booking ho gaya", "confirmed", "done for 6") | "not_done" if they clearly refused or it fell through | "needs_you" if it is unclear or something is still pending,
 "summary": one short English sentence with what was agreed (time, people, price if said),
 "facts": up to 5 short English strings,
 "question": if needs_you, one short question for ${rec.ownerName}, else null}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 40000);
  try {
    const res = await fetch(ROUTER, {
      signal: ctrl.signal,
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, reasoning_effort: 'none', temperature: 0,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: `TASK: ${rec.task}\n\nLIVE TRANSCRIPT:\n${live || '-'}\n\nFULL RECORDING:\n${fullText.slice(-6000)}` }],
      }),
    });
    if (!res.ok) return undefined;
    const body: any = await res.json();
    const raw = JSON.parse(String(body?.choices?.[0]?.message?.content ?? '').match(/\{[\s\S]*\}/)?.[0] ?? '{}');
    const outcome: Outcome | undefined = ['done', 'not_done', 'needs_you'].includes(raw.outcome) ? raw.outcome : undefined;
    if (!outcome) return undefined;
    return {
      outcome,
      summary: typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : undefined,
      facts: Array.isArray(raw.facts) ? raw.facts.map(String).filter(Boolean).slice(0, 5) : undefined,
      question: typeof raw.question === 'string' && raw.question.trim() ? raw.question.trim() : undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}
