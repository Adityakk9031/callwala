// A Task is one job ("book a car wash at 1 pm") that may call several businesses until it succeeds.
// Stored locally in AsyncStorage, like call history.
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LangKey } from './speko/types';

export type CandidateSource = 'places' | 'contacts' | 'manual';
export type CandidateState = 'queued' | 'calling' | 'done' | 'needs_you' | 'not_done' | 'no_answer' | 'hung_up' | 'skipped' | 'failed' | 'language_mismatch';

export interface Candidate {
  id: string;
  name: string;
  phone: string; // E.164
  source: CandidateSource;
  address?: string;
  rating?: number;
  ratingCount?: number;
  distanceKm?: number;
  openNow?: boolean;
  website?: string;
  mapsUrl?: string; // open the place in Google Maps
  hoursToday?: string; // e.g. "Tuesday: 10:00 AM – 8:00 PM"
  priceLevel?: string; // e.g. "₹₹"
  kind?: string; // e.g. "Dental clinic"
  retried?: boolean; // called again once because their side had no sound
  youJoined?: boolean; // you were connected into this call (transfer completed)
  unlisted?: boolean; // the map had no number (demo mode calls the demo phone instead)
  state: CandidateState;
  callId?: string;
  note?: string; // one-line result, e.g. "Booked 1 pm, ref CW-4821" or "Only 3 pm free"
}

// ---------- the call report (what a business app would log for every job) ----------

/** One fixed outcome label per task, like a CRM "call disposition". */
export type Disposition =
  | 'booked' // the thing was booked/confirmed
  | 'info_collected' // ask mode: answers gathered
  | 'needs_you' // a decision or detail only you can give
  | 'callback_promised' // they wanted you; transfer missed; you promised to call back
  | 'no_answer' // nobody picked up anywhere
  | 'refused' // they said no / couldn't do it
  | 'language_mismatch'
  | 'failed' // technical failure
  | 'cancelled';

export interface NextStep {
  id: string;
  text: string; // one sentence: what YOU should do
  kind: 'call_back' | 'decide' | 'visit' | 'pay' | 'confirm' | 'other';
  priority: 'high' | 'normal';
  dueAt?: number;
  phone?: string; // who to call, for call_back
  name?: string;
  done: boolean;
  doneAt?: number;
}

export interface TimelineItem { at: number; text: string; callId?: string; tone?: 'good' | 'bad' | 'warn' | 'info' }

export interface TaskReport {
  v: 1;
  disposition: Disposition;
  headline: string; // one sentence result
  booking?: { place: string; phone?: string; address?: string; when?: string; whenAt?: number; price?: string; reference?: string; details?: string };
  keyFacts: string[];
  nextSteps: NextStep[];
  timeline: TimelineItem[];
  generatedBy: 'llm' | 'local';
  createdAt: number;
}

export type TaskMode = 'book' | 'ask'; // book: stop at first success. ask: call all, then compare.
export type TaskStatus = 'awaiting_confirm' | 'scheduled' | 'calling' | 'done' | 'needs_you' | 'failed' | 'cancelled';

export interface TaskRecord {
  id: string;
  createdAt: number;
  mock: boolean;
  utterance?: string; // what you said
  title: string; // short label, e.g. "Car wash · 1 pm"
  goal: string; // instructions for the calling agent (English)
  opener?: string; // one sentence said right after the AI introduction, in the call language
  category?: string; // search query, e.g. "car wash"
  flexibility?: string;
  language: LangKey; // language the agent speaks on the calls
  mode: TaskMode;
  maxCalls: number;
  retries?: number; // extra calls made to retry a silent line (count toward maxCalls)
  candidates: Candidate[];
  status: TaskStatus;
  scheduledFor?: number; // place the calls at this time (reminder fires)
  preConfirmed?: boolean; // you already said yes: tapping the reminder places the call straight away
  replyHindi?: boolean; // you asked in Hindi/Hinglish: the report and alerts are written in Hindi
  announced?: boolean; // the result was posted back into its chat
  appointmentAt?: number; // the booked time, for the "leave now" alarm
  reminderIds?: string[];
  summary?: string;
  report?: TaskReport;
  notes?: string; // your own notes on this job
  chatId?: string; // the chat this task was created in
  error?: string;
  updatedAt?: number;
}

/** Open next steps across all tasks (the "To do" inbox). */
export const openSteps = (t: TaskRecord) => (t.report?.nextSteps ?? []).filter((n) => !n.done);

const KEY = 'callwala.tasks.v1';
const MAX_TASKS = 300; // oldest finished tasks beyond this are dropped (open to-dos are always kept)
type Listener = (all: TaskRecord[]) => void;
const listeners = new Set<Listener>();
let cache: TaskRecord[] | null = null;

async function load(): Promise<TaskRecord[]> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  cache = raw ? JSON.parse(raw) : [];
  return cache!;
}
async function save(all: TaskRecord[]) {
  if (all.length > MAX_TASKS) {
    const keep = all.slice().sort((a, b) => b.createdAt - a.createdAt);
    const pinned = keep.filter((t, i) => i < MAX_TASKS || openSteps(t).length || ['calling', 'scheduled', 'awaiting_confirm'].includes(t.status));
    all = pinned;
  }
  cache = all;
  await AsyncStorage.setItem(KEY, JSON.stringify(all));
  listeners.forEach((l) => l(all));
}

export const listTasks = async () => (await load()).slice().sort((a, b) => b.createdAt - a.createdAt);
export const getTask = async (id: string) => (await load()).find((t) => t.id === id);

export async function upsertTask(t: TaskRecord) {
  const all = await load();
  const i = all.findIndex((x) => x.id === t.id);
  const next = { ...t, updatedAt: Date.now() };
  if (i >= 0) all[i] = next; else all.push(next);
  await save([...all]);
  return next;
}

export async function patchTask(id: string, patch: Partial<TaskRecord>) {
  const all = await load();
  const i = all.findIndex((x) => x.id === id);
  if (i < 0) return undefined;
  all[i] = { ...all[i], ...patch, updatedAt: Date.now() };
  await save([...all]);
  return all[i];
}

export async function patchCandidate(taskId: string, candId: string, patch: Partial<Candidate>) {
  const t = await getTask(taskId);
  if (!t) return;
  return patchTask(taskId, { candidates: t.candidates.map((c) => (c.id === candId ? { ...c, ...patch } : c)) });
}

export async function deleteTask(id: string) {
  await save((await load()).filter((t) => t.id !== id));
}
export async function clearTasks() { await save([]); }

export function useTasks() {
  const [all, setAll] = useState<TaskRecord[] | null>(null);
  useEffect(() => {
    let live = true;
    const l: Listener = (a) => live && setAll(a.slice().sort((x, y) => y.createdAt - x.createdAt));
    listeners.add(l);
    void listTasks().then((a) => live && setAll(a));
    return () => { live = false; listeners.delete(l); };
  }, []);
  return all;
}

export function useTask(id: string | undefined) {
  const all = useTasks();
  return all?.find((t) => t.id === id);
}

export const newId = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
