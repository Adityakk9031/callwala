// Turns a plan into a Task, then works through its candidates one call at a time:
// book mode stops at the first place that confirms; ask mode calls them all and compares.
// Runs in the app (no server). If the app is closed mid-task it resumes when reopened.
import { getSettings, type Settings } from './settings';
import { getCall } from './history';
import { endCall, recheckCall, refreshCall, startCall } from './service';
import { friendlyError, SpekoError } from './speko/client';
import { MAX_CALL_SECONDS } from './speko/agent';
import { estimateCost } from './speko/cost';
import { isFinished, type CallRecord } from './speko/types';
import { findContacts } from './contacts';
import { geocode, getHere, lastNoPhone, mockPlaces, searchOSM, searchPlaces, withTimeout, type Here } from './places';
import {
  getTask, listTasks, newId, patchCandidate, patchTask, upsertTask,
  type Candidate, type CandidateState, type TaskRecord,
} from './tasks';
import { cancelReminder, notifyProgress, notifyResult, scheduleReminder } from './notify';
import type { Intent } from './intent';
import { buildReport } from './report';
import { fmtWhen, replyHindi, tr } from './lang';

/** Message in the task's language (works in the background too, where the chat isn't around). */
const L = (t: { replyHindi?: boolean }, en: string, hi: string) => (t.replyHindi ? hi : en);
import { cancelJobAlarm, runJobsInBackground, scheduleJobAlarm } from './alarm';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- planning ----------

export class PlanError extends Error {}

/** Resolve who to call for a plan: a number, a contact, or businesses near you. */
export async function resolveCandidates(intent: Intent, s: Settings, here?: Here | null): Promise<Candidate[]> {
  if (intent.action === 'call_number' && intent.phone) {
    return [{ id: newId('c'), name: intent.contactName || intent.phone, phone: intent.phone, source: 'manual', state: 'queued' }];
  }
  if (intent.action === 'call_contact' && intent.contactName) {
    if (s.mockMode) {
      return [{ id: newId('c'), name: intent.contactName, phone: '+919000000099', source: 'contacts', state: 'queued' }];
    }
    const found = await findContacts(intent.contactName, 3, intent.contactAliases ?? []);
    if (!found.length) {
      throw new PlanError(tr(
        `I couldn't find "${intent.contactName}" in your contacts. Say the name as it's saved, or tell me the number.`,
        `"${intent.contactName}" आपके कॉन्टैक्ट्स में नहीं मिला। जैसा फ़ोन में सेव है वैसा नाम बोलिए, या नंबर बता दीजिए।`,
      ));
    }
    return found.slice(0, 1).map((c) => ({ id: newId('c'), name: c.name, phone: c.numbers[0].number, source: 'contacts' as const, state: 'queued' as const }));
  }
  if (intent.action === 'find_and_call' && intent.searchQuery) {
    if (s.mockMode) return mockPlaces(intent.searchQuery);
    // Where to search: your GPS, else a place you mentioned, else the area Callwala remembers.
    const where = here ?? (intent.searchArea ? await geocode(intent.searchArea) : null) ?? (s.homeArea ? await geocode(s.homeArea) : null);
    let googleErr = '';
    if (s.placesKey) {
      const list = await searchPlaces(intent.searchQuery, s.placesKey, where, intent.searchArea || s.homeArea, !!s.demoNumber)
        .catch((e) => { googleErr = String(e?.message ?? e); return []; });
      // Demo mode: places without a listed number still get called (on the demo phone).
      if (list.length) return s.demoNumber ? list.map((c) => (c.phone ? c : { ...c, phone: s.demoNumber, unlisted: true })) : list;
    }
    // Free, no key: OpenStreetMap.
    if (where) {
      const list = await searchOSM(intent.searchQuery, where).catch(() => []);
      if (list.length) return list;
    }
    // Demo mode: nothing with a number nearby? Use the real names the map found (or sample names);
    // every call goes to the demo number anyway.
    if (s.demoNumber) {
      const names = lastNoPhone.length ? lastNoPhone.slice(0, 3) : mockPlaces(intent.searchQuery).slice(0, 3).map((p) => p.name);
      return names.map((name) => ({ id: newId('c'), name, phone: s.demoNumber, unlisted: true, source: 'places' as const, address: where?.label, state: 'queued' as const }));
    }
    // Then your contacts (e.g. a saved "Sharma Car Wash").
    const fromContacts = await withTimeout(findContacts(intent.searchQuery, 5, [], true), 6000, []);
    if (fromContacts.length) {
      return fromContacts.map((c) => ({ id: newId('c'), name: c.name, phone: c.numbers[0].number, source: 'contacts' as const, state: 'queued' as const }));
    }
    if (googleErr) {
      throw new PlanError(tr(
        `Google Maps search failed: ${googleErr} Check the Google Maps key in Settings, or tell me a number or contact name.`,
        `Google Maps से खोज नहीं हो पाई: ${googleErr} Settings में Google Maps key जाँचिए, या नंबर / कॉन्टैक्ट का नाम बताइए।`,
      ));
    }
    const named = lastNoPhone.slice(0, 3).join(', ');
    const place = where?.label;
    throw new PlanError(
      where
        ? named
          ? tr(`I found ${named} near ${place || 'you'}, but the map has no phone numbers for them. Tell me a number or a contact name and I'll call.`,
            `${place ? place + ' के पास ' : 'आपके पास '}${named} मिले, पर मैप पर उनके फ़ोन नंबर नहीं हैं। नंबर या कॉन्टैक्ट का नाम बताइए, मैं कॉल कर दूँगा।`)
          : tr(`I couldn't find a ${intent.searchQuery} with a phone number near ${place || 'you'} right now. Tell me a number or a contact name and I'll call it.`,
            `${place ? place + ' के पास ' : 'आपके पास '}फ़ोन नंबर वाला कोई ${intent.searchQuery} नहीं मिला। नंबर या कॉन्टैक्ट का नाम बताइए, मैं कॉल कर दूँगा।`)
        : tr(`Where should I look? Turn on location, or tell me your area — like "in Koramangala".`,
          'कहाँ ढूँढूँ? लोकेशन चालू कीजिए, या अपना इलाका बताइए — जैसे "रांची में"।'),
    );
  }
  throw new PlanError(intent.question || tr('Tell me who to call and what to do.', 'बताइए किसे कॉल करना है और क्या कहना है।'));
}

export async function createTask(intent: Intent, s: Settings, utterance: string, knownHere?: Here | null): Promise<TaskRecord> {
  const here = intent.action === 'find_and_call' && !s.mockMode ? (knownHere ?? await getHere()) : null;
  // Hard limit on finding who to call, so the assistant can never get stuck on "Looking for…".
  const candidates = await Promise.race([
    resolveCandidates(intent, s, here),
    new Promise<never>((_, reject) => setTimeout(() => reject(new PlanError(tr("Searching took too long. Tell me a number or a contact name and I'll call it directly.", 'ढूँढने में बहुत देर लग रही है। नंबर या कॉन्टैक्ट का नाम बताइए, मैं सीधे कॉल कर दूँगा।'))), 40000)),
  ]);
  const task: TaskRecord = {
    id: newId('task'),
    createdAt: Date.now(),
    mock: s.mockMode,
    utterance,
    title: intent.title,
    goal: intent.goal || utterance,
    opener: intent.opener,
    category: intent.searchQuery,
    flexibility: intent.flexibility,
    language: intent.callLanguage ?? 'en',
    mode: intent.mode,
    maxCalls: Math.min(intent.maxCalls ?? 1, candidates.length),
    candidates,
    status: intent.callAt ? 'scheduled' : 'awaiting_confirm',
    scheduledFor: intent.callAt,
    appointmentAt: intent.appointmentAt,
    replyHindi: replyHindi(),
  };
  if (task.scheduledFor) {
    const id = await scheduleReminder(task.scheduledFor, L(task, `Time to call: ${task.title}`, `कॉल का समय: ${task.title}`),
      L(task, `Tap to review and start (≤ ${fmtUsd(taskMaxCost(task, s))}).`, `देखकर शुरू करने के लिए टैप करें (≤ ${fmtUsd(taskMaxCost(task, s))})।`), { taskId: task.id });
    if (id) task.reminderIds = [id];
  }
  return upsertTask(task);
}

const fmtUsd = (n: number) => `$${n.toFixed(2)}`;

/** Worst case for the whole task: every allowed call runs to the 3-minute cap (plus a transfer leg). */
export function taskMaxCost(t: TaskRecord, s: Settings) {
  if (t.mock) return 0;
  const transferTo = s.ownerPhone || undefined;
  return t.candidates
    .filter((c) => c.state === 'queued' || c.state === 'calling')
    .slice(0, t.maxCalls)
    .reduce((sum, c) => sum + estimateCost(c.phone, MAX_CALL_SECONDS, transferTo).maxWithTransfer, 0);
}

// ---------- running ----------

const running = new Set<string>();
const stopRequested = new Set<string>();

function candidateState(rec: CallRecord): CandidateState {
  if (rec.phase === 'failed') return 'failed';
  if (rec.outcome === 'language_mismatch') return 'language_mismatch';
  if (rec.noSpeech) return 'no_answer';
  if (!rec.answeredAt && /no_answer|busy|declined|voicemail|abandon/.test(rec.endReason ?? '')) return 'no_answer';
  if (!rec.answeredAt && rec.outcome !== 'done') return 'no_answer';
  if (rec.outcome === 'done') return 'done';
  if (rec.outcome === 'needs_you') return 'needs_you';
  if ((rec.durationSec ?? 99) < 20) return 'hung_up';
  return 'not_done';
}

function noteFor(rec: CallRecord, st: CandidateState) {
  if (rec.noSpeech) return 'Picked up, but no sound came from their side (phone line problem)';
  if (st === 'no_answer') return 'No answer';
  if (st === 'hung_up') return 'Hung up (maybe because it was an AI)';
  if (st === 'failed') return rec.error ? friendlyError(new Error(rec.error)) : 'Call failed';
  if (st === 'done') return rec.summary?.split(/(?<=[.!?।])\s/)[0] || rec.facts?.[0] || '';
  return rec.questionForUser || rec.facts?.[0] || rec.summary?.split(/(?<=[.!?।])\s/)[0] || '';
}

function agentTask(t: TaskRecord, c: Candidate, s: Settings) {
  const bits = [
    `You are calling ${c.name}.`,
    t.goal,
    s.car ? `Details about ${s.ownerName || 'the user'} you may share if asked: car — ${s.car}.` : '',
    s.aboutMe ? `Other details you may share if relevant: ${s.aboutMe}.` : '',
    s.shareMyNumber && s.ownerPhone ? `If they ask for a contact number, you may give ${s.ownerPhone}.` : 'If they ask for a contact number, say the person will call back from their own number.',
    t.mode === 'ask' ? 'Only ask and collect the answer (prices, availability, times). Do NOT book or commit to anything.' : '',
  ];
  return bits.filter(Boolean).join(' ');
}

export async function startTask(taskId: string, deadline?: number) {
  const t = await getTask(taskId);
  if (!t) return;
  if (t.status === 'scheduled') {
    for (const id of t.reminderIds ?? []) await cancelReminder(id);
    cancelJobAlarm(taskId);
  }
  await patchTask(taskId, { status: 'calling', error: undefined });
  if (deadline) await runTask(taskId, deadline);
  else {
    void runTask(taskId);
    // Keep going in a background service if you leave the app mid-call (no-op if unavailable).
    if (!t.mock) runJobsInBackground();
  }
}

/** You said yes to a call that happens later: it will be placed automatically at that time. */
export async function confirmScheduled(taskId: string) {
  const prev = await getTask(taskId);
  if (!prev?.scheduledFor) return prev;
  for (const id of prev.reminderIds ?? []) await cancelReminder(id);
  scheduleJobAlarm(taskId, prev.scheduledFor);
  // Backup: if Android didn't let the background service start, this notification places the call when tapped.
  const rid = await scheduleReminder(prev.scheduledFor + 20_000, L(prev, `Calling: ${prev.title}`, `कॉल हो रही है: ${prev.title}`),
    L(prev, "Tap to follow it (or to start it, if it hasn't started).", 'देखने के लिए टैप करें (शुरू न हुई हो तो यहीं से शुरू होगी)।'), { taskId });
  return patchTask(taskId, { preConfirmed: true, reminderIds: rid ? [rid] : [] });
}

/** Cancel a task before it ran (pending confirmation or scheduled). */
export async function cancelTask(taskId: string) {
  const t = await getTask(taskId);
  if (!t) return;
  cancelJobAlarm(taskId);
  for (const id of t.reminderIds ?? []) await cancelReminder(id);
  await patchTask(taskId, { status: 'cancelled' });
}

/** When a scheduled call will go out, for the chat ("आज शाम 5 बजे"). */
export const whenLabel = (t: TaskRecord) => (t.scheduledFor ? fmtWhen(t.scheduledFor) : '');

export async function stopTask(taskId: string) {
  stopRequested.add(taskId);
  const t = await getTask(taskId);
  if (!t) return;
  const active = t.candidates.find((c) => c.state === 'calling');
  if (active?.callId) {
    const rec = await getCall(active.callId);
    if (rec && !isFinished(rec)) await endCall(getSettings(), rec).catch(() => {});
  }
  for (const id of t.reminderIds ?? []) await cancelReminder(id);
  cancelJobAlarm(taskId);
  await patchTask(taskId, {
    status: 'cancelled',
    candidates: t.candidates.map((c) => (c.state === 'queued' ? { ...c, state: 'skipped' } : c)),
  });
  await notifyResult(taskId, L(t, `Stopped: ${t.title}`, `रोका गया: ${t.title}`), L(t, 'You stopped this task.', 'आपने यह काम रोक दिया।'));
}

/** Resume tasks that were mid-way when the app closed. */
export async function resumeTasks() {
  for (const t of await listTasks()) {
    if (t.status === 'calling') void runTask(t.id);
    // A scheduled task you already confirmed starts as soon as its time has come and the app is open.
    else if (t.status === 'scheduled' && t.preConfirmed && t.scheduledFor && t.scheduledFor <= Date.now()) void startTask(t.id);
  }
}

/** Works through a task. With a deadline (background job), it stops early and the next run continues. */
export async function runTask(taskId: string, deadline?: number) {
  if (running.has(taskId)) return;
  running.add(taskId);
  stopRequested.delete(taskId);
  try {
    for (;;) {
     try {
      if (deadline && Date.now() > deadline) return;
      const t = await getTask(taskId);
      if (!t || t.status !== 'calling' || stopRequested.has(taskId)) return;
      const s = getSettings();
      const active = t.candidates.find((c) => c.state === 'calling');

      if (!active) {
        const attempted = t.candidates.filter((c) => c.callId || c.state === 'failed').length + (t.retries ?? 0);
        // Book mode stops ONLY when a place confirmed (also when you confirmed it yourself after a
        // transfer: the full recording is re-checked first). Otherwise the next place is called.
        const booked = t.candidates.some((c) => c.state === 'done');
        const next = t.candidates.find((c) => c.state === 'queued');
        if ((t.mode === 'book' && booked) || attempted >= t.maxCalls || !next) {
          await finishTask(taskId);
          return;
        }
        const n = attempted + 1;
        const of = Math.min(t.maxCalls, t.candidates.length);
        await notifyProgress(taskId, `Callwala · ${t.title}`, L(t, `Calling ${n} of ${of}: ${next.name}…`, `${of} में से ${n}वीं कॉल: ${next.name}…`));
        try {
          const rec = await startCall(s, {
            task: agentTask(t, next, s),
            flexibility: t.flexibility,
            to: s.demoNumber || next.phone, // demo mode: every call rings the demo phone
            toName: next.name,
            language: t.language,
            ownerName: s.ownerName || 'the user',
            opener: t.opener,
            taskId,
            // Mock: the first place doesn't pick up, so you can see Callwala move on.
            mockScenario: t.mock ? (n === 1 && t.candidates.length > 1 ? 'no_answer' : t.mode === 'ask' ? 'done' : s.mockScenario) : undefined,
          });
          await patchCandidate(taskId, next.id, { state: 'calling', callId: rec.id });
        } catch (e) {
          const msg = friendlyError(e);
          await patchCandidate(taskId, next.id, { state: 'failed', note: msg });
          // Account-level problems stop the whole task instead of burning through the list.
          if (e instanceof SpekoError && [401, 402, 403, 429].includes(e.status)) {
            await patchTask(taskId, { status: 'failed', error: msg });
            await notifyResult(taskId, L(t, `Couldn't call: ${t.title}`, `कॉल नहीं हो पाई: ${t.title}`), msg);
            return;
          }
        }
        continue;
      }

      const rec = active.callId ? await getCall(active.callId) : undefined;
      if (!rec) {
        await patchCandidate(taskId, active.id, { state: 'failed', note: 'Call record missing' });
        continue;
      }
      const fresh = await refreshCall(s, rec).catch(() => rec);
      if (isFinished(fresh)) {
        // Line problem (they picked up but no sound reached us): call the same place once more.
        // The retry takes the place of the last queued call, so the confirmed max cost still holds.
        if (fresh.noSpeech && !active.retried && !t.mock) {
          const budget = Math.min(t.maxCalls, t.candidates.length);
          const placed = t.candidates.filter((c) => c.callId || c.state === 'failed').length + (t.retries ?? 0);
          const queued = t.candidates.filter((c) => c.state === 'queued');
          if (placed < budget || queued.length) {
            const cands = t.candidates.map((c) => (c.id === active.id ? { ...c, state: 'queued' as const, callId: undefined, retried: true, note: undefined } : c));
            if (placed + queued.length >= budget && queued.length) {
              const last = queued[queued.length - 1];
              for (const c of cands) if (c.id === last.id) { c.state = 'skipped'; c.note = L(t, `Skipped to retry ${active.name}`, `${active.name} को दोबारा कॉल करने के लिए छोड़ा`); }
            }
            // queued again first in line
            const i = cands.findIndex((c) => c.id === active.id);
            const [me] = cands.splice(i, 1);
            const firstQueued = cands.findIndex((c) => c.state === 'queued');
            cands.splice(firstQueued < 0 ? cands.length : firstQueued, 0, me);
            await patchTask(taskId, { candidates: cands, retries: (t.retries ?? 0) + 1 });
            await notifyProgress(taskId, `Callwala · ${t.title}`, L(t, `Couldn't hear ${active.name} (line problem). Calling again…`, `${active.name} की आवाज़ नहीं आई (लाइन की दिक्कत)। फिर से कॉल कर रहा हूँ…`));
            continue;
          }
        }
        let done = fresh;
        const joined = fresh.transfer?.status === 'completed';
        if (joined && !fresh.heardChecked) {
          await notifyProgress(taskId, `Callwala · ${t.title}`, L(t, `Checking what you agreed with ${active.name}…`, `${active.name} से क्या तय हुआ, जाँच रहा हूँ…`));
          done = await recheckCall(s, fresh).catch(() => fresh);
        }
        const st = candidateState(done);
        await patchCandidate(taskId, active.id, { state: st, note: noteFor(done, st), youJoined: joined || undefined });
        continue;
      }
      await sleep(2000);
     } catch {
      await sleep(3000); // network blip etc. — keep going instead of leaving the task stuck
     }
    }
  } finally {
    running.delete(taskId);
  }
}

async function finishTask(taskId: string) {
  const t = await getTask(taskId);
  if (!t) return;
  const done = t.candidates.filter((c) => c.state === 'done');
  const needs = t.candidates.filter((c) => c.state === 'needs_you');
  const tried = t.candidates.filter((c) => c.callId);
  let status: TaskRecord['status'];
  let summary: string;
  if (t.mode === 'book' && done.length) {
    status = 'done';
    summary = `Booked with ${done[0].name}${done[0].note ? ` — ${done[0].note}` : ''}.`;
  } else if (t.mode === 'ask' && (done.length || needs.length)) {
    status = 'done';
    summary = [...done, ...needs].map((c) => `${c.name}: ${c.note || 'answered'}`).join(' · ');
  } else if (needs.length) {
    status = 'needs_you';
    summary = `No exact match. ${needs.map((c) => `${c.name}: ${c.note}`).join(' · ')}`;
  } else {
    status = 'failed';
    summary = tried.length ? `Tried ${tried.length} place${tried.length > 1 ? 's' : ''}, none could do it.` : t.error || 'No calls were placed.';
  }
  await patchTask(taskId, { status, summary });

  // The full report: outcome label, headline, booking, key facts, timeline, next steps.
  const fresh = (await getTask(taskId))!;
  const report = await buildReport(fresh, getSettings()).catch(() => undefined);
  const reminderIds = [...(t.reminderIds ?? [])];
  const when = report?.booking?.whenAt ?? (status === 'done' && t.mode === 'book' ? t.appointmentAt : undefined);
  if (when) {
    const id = await scheduleReminder(when - 30 * 60_000, `${t.title} in 30 minutes`, report?.booking ? `${report.booking.place}${report.booking.address ? ', ' + report.booking.address : ''}` : `${done[0]?.name ?? ''}`, { taskId });
    if (id) reminderIds.push(id);
  }
  for (const n of report?.nextSteps ?? []) {
    if (n.kind === 'visit' || !n.dueAt) continue;
    const id = await scheduleReminder(n.dueAt, n.priority === 'high' ? `To do: ${n.text}` : n.text, t.title, { taskId });
    if (id) reminderIds.push(id);
  }
  // A call-back / needs-you report means the task needs you even if a call "completed".
  if (report && ['callback_promised', 'needs_you'].includes(report.disposition)) status = 'needs_you';
  await patchTask(taskId, { status, summary: report?.headline ?? summary, report, reminderIds });
  const head = status === 'done'
    ? (t.mode === 'book' ? L(t, '✅ Booked:', '✅ बुक हो गया:') : L(t, '✅ Done:', '✅ हो गया:'))
    : status === 'needs_you' ? L(t, '✋ Needs you:', '✋ आपकी ज़रूरत:') : L(t, "❌ Couldn't do it:", '❌ नहीं हो पाया:');
  const firstStep = report?.nextSteps.find((n) => n.priority === 'high');
  await notifyResult(taskId, `${head} ${t.title}`, `${report?.headline ?? summary}${firstStep ? `
${L(t, 'Next', 'अगला काम')}: ${firstStep.text}` : ''}`);
}

/** Rebuild the report for a finished task (e.g. after the call recording/summary arrived late). */
export async function refreshReport(taskId: string) {
  const t = await getTask(taskId);
  if (!t || ['calling', 'scheduled', 'awaiting_confirm'].includes(t.status)) return;
  const prevDone = new Map((t.report?.nextSteps ?? []).map((n) => [n.text, n]));
  const report = await buildReport(t, getSettings());
  report.nextSteps = report.nextSteps.map((n) => (prevDone.get(n.text)?.done ? { ...n, done: true, doneAt: prevDone.get(n.text)!.doneAt } : n));
  await patchTask(taskId, { report, summary: report.headline });
}
