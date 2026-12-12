// App-side, normalized view of a call. Speko's raw shapes are mapped into this in calls.ts.

export type LangKey = 'en' | 'hi' | 'ta' | 'te' | 'mr' | 'kn' | 'bn' | 'gu' | 'pa' | 'ml' | 'or' | 'es' | 'fr' | 'de' | 'ja' | 'ar';

export type CallPhase =
  | 'dialing'
  | 'ringing'
  | 'in_call'
  | 'transferring'
  | 'ended'
  | 'failed';

export type Outcome = 'done' | 'not_done' | 'needs_you' | 'language_mismatch';

/** Which providers/models Speko's router actually ran for this call. */
export interface ModelsUsed {
  stt?: string;
  llm?: string;
  tts?: string;
}

export interface TranscriptLine {
  role: 'agent' | 'them' | 'system';
  text: string;
  atSec?: number; // seconds since the call was answered
}

export interface TransferInfo {
  status: 'requested' | 'screening' | 'bridging' | 'completed' | 'failed' | 'cancelled' | string;
  atSec?: number; // seconds into the call when the transfer started
  to?: string;
  failureCause?: string;
}

export interface CallRecord {
  id: string;
  mock: boolean;
  mockScenario?: 'done' | 'transfer_missed' | 'transfer_answered' | 'no_answer' | 'language_mismatch';
  task: string;
  flexibility?: string;
  to: string;
  toName?: string; // contact or business name
  taskId?: string; // the Task this call belongs to
  language: LangKey;
  ownerName: string;
  transferTo?: string;
  createdAt: number; // epoch ms (local)

  phase: CallPhase;
  answeredAt?: number;
  endedAt?: number;
  durationSec?: number;
  endReason?: string;

  outcome?: Outcome;
  summary?: string;
  facts?: string[];
  questionForUser?: string;
  detectedLanguage?: string; // ISO 639-1 code the other side spoke (language_mismatch)
  models?: ModelsUsed;
  transcript?: TranscriptLine[];
  transfer?: TransferInfo;
  costUsd?: number;
  hasRecording?: boolean;
  reportReady?: boolean;
  error?: string;
  /** Full-recording transcript, made after a call you were connected into (see lib/heard.ts). */
  heardText?: string;
  /** True once that re-check ran (or was given up), so it runs once per call. */
  heardChecked?: boolean;
  /** Answered, but not a sound came from their side (one-way audio / line problem). */
  noSpeech?: boolean;
}

export const isFinished = (c: Pick<CallRecord, 'phase' | 'reportReady' | 'mock'>) =>
  (c.phase === 'ended' && !!c.reportReady) || c.phase === 'failed';
