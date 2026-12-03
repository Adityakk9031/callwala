// Dial, poll and map Speko call data into the app's CallRecord shape.
import { randomKey, SpekoError, type Speko } from './client';
import {
  LANGUAGES, MAX_CALL_SECONDS, TRANSFER_RULES_OFF, TRANSFER_RULES_ON, firstMessageFor, intentLanguage,
} from './agent';
import type { CallPhase, CallRecord, LangKey, ModelsUsed, Outcome, TranscriptLine, TransferInfo } from './types';

export interface DialInput {
  agentId: string;
  to: string;
  task: string;
  flexibility?: string;
  language: LangKey;
  ownerName: string;
  opener?: string;
  transferTo?: string;
  maxDurationSeconds?: number;
}

const fill = (s: string, name: string) => s.split('{{ownerName}}').join(name);

export async function dial(speko: Speko, d: DialInput): Promise<{ id: string; raw: any }> {
  const lang = LANGUAGES[d.language];
  const raw = await speko.req(
    'POST',
    '/v1/sessions/phone',
    {
      to: d.to,
      agentId: d.agentId,
      // Per-call overrides (docs: POST /v1/sessions/phone): intent.language drives STT/LLM/TTS routing
      // for that language; voice is left unset so the router picks a native voice for it.
      intent: { language: intentLanguage(d.language, d.to), optimizeFor: 'latency' },
      variables: {
        ownerName: d.ownerName,
        task: d.task,
        flexibility: d.flexibility?.trim() || 'None given — stick exactly to the task.',
        languageName: lang.name,
        transferRules: fill(d.transferTo ? TRANSFER_RULES_ON : TRANSFER_RULES_OFF, d.ownerName),
      },
      firstMessage: firstMessageFor(d.language, d.ownerName, d.opener),
      maxDurationSeconds: d.maxDurationSeconds ?? MAX_CALL_SECONDS,
      metadata: { app: 'callwala' },
    },
    { 'Idempotency-Key': randomKey('dial') },
  );
  const id = raw?.sessionId ?? raw?.id ?? raw?.callId;
  if (!id) throw new Error('Speko accepted the call but returned no session id: ' + JSON.stringify(raw));
  return { id, raw };
}

export async function hangUp(speko: Speko, id: string) {
  return speko.req('POST', `/v1/sessions/${id}/end`, {});
}

/** Recording links are signed and expire within minutes — always fetch fresh before play/save. */
export async function freshRecordingUrl(speko: Speko, id: string): Promise<string | null> {
  try {
    const r: any = await speko.req('GET', `/v1/calls/${id}/recording`);
    return r?.url ?? r?.data?.url ?? null;
  } catch (e) {
    if (e instanceof SpekoError && (e.status === 404 || e.status === 409)) return null;
    throw e;
  }
}

// ---------- mapping ----------

const ts = (v: unknown): number | undefined => {
  if (!v) return undefined;
  const n = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(String(v));
  return Number.isFinite(n) ? n : undefined;
};

const FAILED_REASONS = /^(sip_|originate_failed|worker_crash|provider_failed|credits_exhausted|machine_unavailable)/;
const NOT_REACHED = /^(sip_no_answer|sip_busy|sip_declined|caller_abandoned|voicemail_reached)/;

function mapTranscript(entries: any[] | undefined, answeredAt?: number): TranscriptLine[] {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((e) => e && typeof e.text === 'string' && e.text.trim())
    .map((e) => {
      const src = String(e.source ?? e.role ?? '').toLowerCase();
      const role: TranscriptLine['role'] =
        src === 'agent' || src === 'assistant' ? 'agent' : src === 'system' ? 'system' : 'them';
      const at = ts(e.startedAt ?? e.started_at);
      return { role, text: e.text.trim(), atSec: at && answeredAt ? Math.max(0, Math.round((at - answeredAt) / 1000)) : undefined };
    });
}

function mapTransfer(list: any[] | undefined, answeredAt?: number): TransferInfo | undefined {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  // Prefer a completed one, else the latest attempt.
  const t = list.find((x) => x?.status === 'completed') ?? list[list.length - 1];
  const at = ts(t.created_at ?? t.createdAt);
  return {
    status: t.status,
    to: t.transfer_to ?? t.to,
    failureCause: t.failure_cause ?? t.failureCause ?? undefined,
    atSec: at && answeredAt ? Math.max(0, Math.round((at - answeredAt) / 1000)) : undefined,
  };
}

function splitFacts(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof v !== 'string') return [];
  return v.split(/\r?\n|;\s+|[।॥]\s*/).map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);
}

/** Map GET /v1/calls/{id} into a partial CallRecord (only fields we could read). */
export function mapCall(raw: any, createdAt: number): Partial<CallRecord> {
  const c = raw?.data ?? raw ?? {};
  const report = c.report ?? {};
  const status = String(c.status ?? '').toLowerCase();
  const endReason: string | undefined = c.end_reason ?? c.endReason ?? report.end_reason ?? undefined;
  const answeredAt = ts(report.answered_at ?? c.answered_at ?? c.answeredAt);
  const endedAt = ts(c.ended_at ?? c.endedAt ?? report.ended_at);
  const transcript = mapTranscript(c.transcript?.entries ?? c.transcript, answeredAt);
  const transfer = mapTransfer(c.transfers, answeredAt);

  let phase: CallPhase;
  const ended = !!endedAt || ['ended', 'completed', 'finished', 'done', 'failed', 'canceled', 'cancelled'].includes(status);
  if (ended) {
    // Rang out / busy / declined is "not reached", not a technical failure.
    const notReached = !!endReason && NOT_REACHED.test(endReason);
    phase = !notReached && (status === 'failed' || (endReason && FAILED_REASONS.test(endReason) && !answeredAt)) ? 'failed' : 'ended';
  } else if (transfer && ['requested', 'screening', 'bridging'].includes(transfer.status)) {
    phase = 'transferring';
  } else if (answeredAt || transcript.length > 0 || ['in_progress', 'in-progress', 'active', 'connected', 'answered', 'live'].includes(status)) {
    phase = 'in_call';
  } else if (status === 'ringing' || Date.now() - createdAt > 4000) {
    phase = 'ringing';
  } else {
    phase = 'dialing';
  }

  const custom = report.custom_data ?? report.customData ?? {};
  const contact = String(report.contact ?? '');
  let outcome: Outcome | undefined;
  if (['done', 'not_done', 'needs_you', 'language_mismatch'].includes(custom.task_outcome)) outcome = custom.task_outcome;
  else if (ended) {
    const o = String(report.outcome ?? '').toLowerCase();
    if (transfer && transfer.status !== 'completed') outcome = 'needs_you';
    else if (['completed', 'resolved', 'scheduled', 'transferred'].includes(o)) outcome = 'done';
    else if (o === 'callback_requested') outcome = 'needs_you';
    else if (o || contact) outcome = 'not_done';
  }
  // A failed/unanswered transfer always means the user is needed.
  if (transfer && ['failed', 'cancelled'].includes(transfer.status) && outcome === 'done') outcome = 'needs_you';

  // Language the other side spoke: the analysis field first, else Speko's own mid-call switch log.
  const switches: any[] = report.language_switches ?? c.languageSwitches ?? c.language_switches ?? [];
  const lastSwitch = Array.isArray(switches) && switches.length ? switches[switches.length - 1]?.to : undefined;
  const detectedLanguage: string | undefined =
    String(custom.detected_language ?? '').trim() || (outcome === 'language_mismatch' ? lastSwitch : undefined) || undefined;

  let summary: string | undefined = report.summary ?? undefined;
  if (!summary && ended && (contact === 'no_answer' || (endReason && NOT_REACHED.test(endReason)))) {
    summary = endReason === 'voicemail_reached' ? 'Reached voicemail.' : 'Nobody answered the call.';
    outcome = outcome ?? 'not_done';
  }

  const durationSec =
    c.duration_seconds ?? c.durationSeconds ??
    (answeredAt && endedAt ? Math.round((endedAt - answeredAt) / 1000) : undefined);

  const costMicro = report.cost_micro_usd ?? c.cost_micro_usd;
  const recStatus = String(c.recording_status ?? '').toLowerCase();

  return {
    phase,
    answeredAt,
    endedAt,
    endReason,
    durationSec,
    transcript: transcript.length ? transcript : undefined,
    transfer,
    outcome,
    summary,
    facts: splitFacts(custom.key_facts),
    questionForUser: (custom.question_for_user || '').trim() || undefined,
    detectedLanguage,
    models: modelsFromTranscript(c.transcript?.entries ?? report.transcript?.entries),
    costUsd: costMicro != null && costMicro !== '' && Number.isFinite(Number(costMicro)) ? Number(costMicro) / 1e6 : undefined, // Speko sends a string
    hasRecording: !!(c.recording_resource_uri || recStatus === 'ready' || recStatus === 'completed' || recStatus === 'available'),
    noSpeech: ended && !!answeredAt && report.speech_detected === false && !transcript.some((l) => l.role === 'them') ? true : undefined,
    reportReady: ended && !!(report.summary || report.outcome || Object.keys(custom).length || contact),
  };
}

const label = (provider?: unknown, model?: unknown) =>
  [provider, model].filter((x) => typeof x === 'string' && x).join(' · ') || undefined;

/** Fallback: each transcript turn names the provider/model that produced it (caller turns = STT). */
function modelsFromTranscript(entries: any[] | undefined): ModelsUsed | undefined {
  if (!Array.isArray(entries)) return undefined;
  const firstOf = (src: string) => entries.find((e) => String(e?.source).toLowerCase() === src && e?.provider);
  const u = firstOf('user');
  const a = firstOf('agent'); // agent turns carry the LLM that wrote them
  const out: ModelsUsed = { stt: u ? label(u.provider, u.model) : undefined, llm: a ? label(a.provider, a.model) : undefined };
  return out.stt || out.llm ? out : undefined;
}

/** What the router actually ran: GET /v1/sessions/{id} -> pipelineConfig.{stt,llm,tts}.{provider,model}. */
export function modelsFromSession(raw: any): ModelsUsed | undefined {
  const s = raw?.data ?? raw ?? {};
  const pc = s.pipelineConfig ?? s.pipeline_config ?? {};
  // Real calls nest the routed stack under pipelineConfig.native (seen on a live call, Dec 2026).
  const cfg = pc.native && typeof pc.native === 'object' ? { ...pc, ...pc.native } : pc;
  const out: ModelsUsed = {};
  for (const stage of ['stt', 'llm', 'tts'] as const) {
    const n = cfg?.[stage];
    if (n && typeof n === 'object') out[stage] = label(n.provider, n.model);
  }
  if (!out.stt && !out.llm && !out.tts) {
    const s2s = cfg?.s2s;
    if (s2s && typeof s2s === 'object') out.llm = label(s2s.provider, s2s.model) + ' (speech-to-speech)';
  }
  return out.stt || out.llm || out.tts ? out : undefined;
}

export async function fetchCall(speko: Speko, id: string, createdAt: number): Promise<Partial<CallRecord>> {
  const raw = await speko.req('GET', `/v1/calls/${id}`);
  const mapped = mapCall(raw, createdAt);
  // Report may be computed after the call ends; fetch it explicitly if missing.
  let out = mapped;
  if (mapped.phase === 'ended' && !mapped.reportReady) {
    try {
      const report = await speko.req('GET', `/v1/calls/${id}/report`);
      out = mapCall({ ...(raw?.data ?? raw), report: (report as any)?.data ?? report }, createdAt);
    } catch {
      /* not ready yet */
    }
  }
  if (out.phase === 'ended' || out.phase === 'failed') {
    try {
      const fromSession = modelsFromSession(await speko.req('GET', `/v1/sessions/${id}`));
      if (fromSession) out = { ...out, models: { ...out.models, ...fromSession } };
    } catch {
      /* models are a nice-to-have */
    }
  }
  return out;
}

/** Make sure the ended call reports an ending even if the provider's status lags. */
export function elapsedSec(c: CallRecord, now = Date.now()) {
  const start = c.answeredAt ?? c.createdAt;
  const end = c.endedAt ?? now;
  return Math.max(0, Math.round((end - start) / 1000));
}
