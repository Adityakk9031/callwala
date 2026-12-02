// Glue between screens, Speko and local history. Mock and real calls share one interface.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { makeClient } from './speko/client';
import { ensureAgent, type AgentCache } from './speko/agent';
import { dial, fetchCall, freshRecordingUrl, hangUp } from './speko/calls';
import { isFinished, type CallRecord, type LangKey } from './speko/types';
import { mockSnapshot } from './mock';
import { listCalls, patchCall, upsertCall } from './history';
import type { Settings } from './settings';
import { judgeCall, transcribeRecording } from './heard';

export interface NewCall {
  task: string;
  flexibility?: string;
  to: string;
  toName?: string;
  language: LangKey;
  ownerName: string;
  opener?: string; // the request, said in the opening line
  taskId?: string;
  mockScenario?: CallRecord['mockScenario'];
}

function keyTag(apiKey: string) {
  let h = 0;
  for (let i = 0; i < apiKey.length; i++) h = (Math.imul(31, h) + apiKey.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function agentCache(apiKey: string): AgentCache {
  const k = `callwala.agent.${keyTag(apiKey)}`;
  return {
    get: async () => {
      const raw = await AsyncStorage.getItem(k);
      return raw ? JSON.parse(raw) : null;
    },
    set: async (v) => AsyncStorage.setItem(k, JSON.stringify(v)),
  };
}

export async function startCall(settings: Settings, input: NewCall): Promise<CallRecord> {
  const transferTo = settings.ownerPhone && settings.ownerPhone !== input.to ? settings.ownerPhone : undefined;
  const base: Omit<CallRecord, 'id'> = {
    mock: settings.mockMode,
    task: input.task.trim(),
    flexibility: input.flexibility?.trim() || undefined,
    to: input.to,
    toName: input.toName,
    taskId: input.taskId,
    language: input.language,
    ownerName: input.ownerName.trim(),
    transferTo,
    createdAt: Date.now(),
    phase: 'dialing',
  };

  if (settings.mockMode) {
    const rec: CallRecord = { ...base, id: `mock-${Date.now().toString(36)}`, mockScenario: input.mockScenario ?? settings.mockScenario };
    await upsertCall(rec);
    return rec;
  }

  if (!settings.apiKey) throw new Error('Add your Speko API key in Settings first.');
  const speko = makeClient(settings.apiKey);
  const agentId = await ensureAgent(speko, { ownerName: base.ownerName, transferTo, language: input.language }, agentCache(settings.apiKey));
  const { toName: _n, taskId: _t, mockScenario: _m, ...dialInput } = input;
  const { id } = await dial(speko, { agentId, ...dialInput, ownerName: base.ownerName, transferTo });
  const rec: CallRecord = { ...base, id, createdAt: Date.now() };
  await upsertCall(rec);
  return rec;
}

/** Re-fetch one call from Speko (or the mock clock) and save it. */
export async function refreshCall(settings: Settings, rec: CallRecord): Promise<CallRecord> {
  if (isFinished(rec)) return rec;
  let patch: Partial<CallRecord>;
  if (rec.mock) patch = mockSnapshot(rec);
  else {
    if (!settings.apiKey) return rec;
    try {
      patch = await fetchCall(makeClient(settings.apiKey), rec.id, rec.createdAt);
      // Speko keeps reports around; if a call ended long ago and still has no report, stop waiting.
      if (patch.phase === 'ended' && !patch.reportReady && Date.now() - rec.createdAt > 15 * 60_000) patch.reportReady = true;
    } catch (e: any) {
      if (e?.status === 404 && Date.now() - rec.createdAt < 20_000) return rec; // not visible yet
      patch = { error: e?.message ?? String(e) };
    }
  }
  return (await patchCall(rec.id, { ...patch, error: patch.error })) ?? rec;
}

/** On app open / pull-to-refresh: re-fetch every call that isn't finished. */
export async function refreshUnfinished(settings: Settings) {
  const pending = (await listCalls()).filter((c) => !isFinished(c));
  await Promise.all(pending.map((c) => refreshCall(settings, c).catch(() => c)));
}

export async function endCall(settings: Settings, rec: CallRecord) {
  if (rec.mock) {
    await patchCall(rec.id, {
      phase: 'ended', endedAt: Date.now(), reportReady: true, outcome: 'not_done',
      summary: 'You ended the call early.', durationSec: rec.answeredAt ? Math.round((Date.now() - rec.answeredAt) / 1000) : 0,
    });
    return;
  }
  await hangUp(makeClient(settings.apiKey), rec.id);
}

/** "Take over now": ring the owner and drop them straight into the live call (no whisper). If they
 * don't answer in 20s the agent carries on. Adds a billed transfer leg to the owner's number. */
export async function takeOver(settings: Settings, rec: CallRecord) {
  if (!settings.ownerPhone) throw new Error('Add your number in Settings first.');
  if (rec.mock) {
    await patchCall(rec.id, { transfer: { status: 'completed', atSec: rec.answeredAt ? Math.round((Date.now() - rec.answeredAt) / 1000) : 0, to: settings.ownerPhone } });
    return;
  }
  await makeClient(settings.apiKey).req('POST', `/v1/calls/${rec.id}/transfers/warm`, {
    to: settings.ownerPhone,
    screening: false,
    ringingTimeout: 20,
    waitUntilAnswered: true,
    fallback: { strategy: 'return_to_assistant' },
    summary: `${rec.ownerName} is joining the call.`,
  });
}

export async function recordingUrl(settings: Settings, rec: CallRecord) {
  if (rec.mock || !settings.apiKey) return null;
  return freshRecordingUrl(makeClient(settings.apiKey), rec.id);
}

export async function testKey(apiKey: string) {
  await makeClient(apiKey).req('GET', '/v1/agents');
}

/**
 * A call you were connected into: the live transcript misses what was said while you were on, and
 * can cut off the business's last words. Transcribe the whole recording and re-judge the outcome.
 * Returns the (maybe updated) record; `heardChecked` is set once it ran or was given up.
 */
export async function recheckCall(settings: Settings, rec: CallRecord): Promise<CallRecord> {
  if (rec.heardChecked || rec.mock || !settings.apiKey) return rec;
  if (rec.transfer?.status !== 'completed' || rec.outcome === 'done' || rec.outcome === 'language_mismatch') {
    return (await patchCall(rec.id, { heardChecked: true })) ?? rec;
  }
  let text: string | undefined;
  // The recording is usually ready a few seconds after the call ends.
  for (let i = 0; i < 8 && text === undefined; i++) {
    text = await transcribeRecording(settings.apiKey, rec).catch(() => undefined);
    if (text === undefined) await new Promise((r) => setTimeout(r, 8000));
  }
  const heard = text ? await judgeCall(settings.apiKey, rec, text).catch(() => undefined) : undefined;
  const patch: Partial<CallRecord> = { heardChecked: true, heardText: text || undefined };
  if (heard) {
    patch.outcome = heard.outcome;
    if (heard.summary) patch.summary = heard.summary;
    if (heard.facts?.length) patch.facts = heard.facts;
    patch.questionForUser = heard.outcome === 'needs_you' ? heard.question ?? rec.questionForUser : '';
  }
  return (await patchCall(rec.id, patch)) ?? rec;
}
