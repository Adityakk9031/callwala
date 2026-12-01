// The local job queue: everything scheduled ("call them on 24 Dec at 10") lives in on-phone storage
// and is run by Callwala itself — no server.
//   • At the exact time: an Android alarm starts a background service (modules/callwala-jobs)
//     that runs runHeadlessJobs() — places the call, waits for the result, writes the report,
//     notifies you. Works with the app closed and the phone locked.
//   • While the app is open: also checked every 30 s.
//   • Safety net: Android WorkManager (expo-background-task) wakes Callwala about every 15 min,
//     and the reminder notification places the call when tapped.
import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import { loadSettings } from './settings';
import { listTasks } from './tasks';
import { runTask, startTask } from './runner';
import { initNotifications } from './notify';
import { refreshUnfinished } from './service';

export const JOB_TASK = 'callwala-job-queue';

/** Place due scheduled calls and advance running tasks, within a time budget. */
export async function runDueJobs(budgetMs = 25_000, refresh = true) {
  const deadline = Date.now() + budgetMs;
  const s = await loadSettings();
  if (!s.apiKey && !s.mockMode) return 0;
  if (refresh) await refreshUnfinished(s).catch(() => {});
  let worked = 0;
  for (const t of await listTasks()) {
    if (Date.now() > deadline) break;
    if (t.status === 'scheduled' && t.preConfirmed && t.scheduledFor && t.scheduledFor <= Date.now()) {
      worked++;
      await startTask(t.id, deadline).catch(() => {});
    } else if (t.status === 'calling') {
      worked++;
      await runTask(t.id, deadline).catch(() => {});
    }
  }
  return worked;
}

// Must be defined at module load (imported from the root layout) so Android can run it headless.
if (Platform.OS !== 'web') {
  TaskManager.defineTask(JOB_TASK, async () => {
    try {
      await initNotifications();
      await runDueJobs(25_000);
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The background service's job (headless JS task "CallwalaJobs", registered in index.js).
 * Keeps working while any job is due or a call is in progress, up to ~18 minutes.
 */
export async function runHeadlessJobs() {
  await initNotifications().catch(() => {});
  const end = Date.now() + 18 * 60_000;
  let first = true;
  while (Date.now() < end) {
    await runDueJobs(end - Date.now(), first).catch(() => 0);
    first = false;
    const now = Date.now();
    const left = (await listTasks()).filter((t) =>
      t.status === 'calling' || (t.status === 'scheduled' && t.preConfirmed && t.scheduledFor && t.scheduledFor <= now + 60_000));
    if (!left.length) break;
    await sleep(3000); // a call is running in the app's own runner: stay alive until it's done
  }
}

/** Register the 15-minute background worker (safe to call on every launch). */
export async function registerJobQueue() {
  if (Platform.OS === 'web') return;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(JOB_TASK))) {
      await BackgroundTask.registerTaskAsync(JOB_TASK, { minimumInterval: 15 });
    }
  } catch { /* background work unavailable on this device */ }
}

/** Jobs waiting in the queue (for the UI). */
export async function queuedJobs() {
  return (await listTasks()).filter((t) => t.status === 'scheduled' || t.status === 'calling').sort((a, b) => (a.scheduledFor ?? a.createdAt) - (b.scheduledFor ?? b.createdAt));
}
