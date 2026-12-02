// Exact-time wake-ups for scheduled calls (Android, native module in modules/callwala-jobs).
// At the time you chose, Android starts a small background service that runs Callwala's job
// queue: it places the call, waits for the result, writes the report and notifies you —
// even if the app is closed. Missing module (web, old build) → silently does nothing.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface CallwalaJobsNative {
  schedule(id: string, atMs: number): void;
  cancel(id: string): void;
  canScheduleExact(): boolean;
  runNow(): void;
  openExactAlarmSettings(): void;
  phoneBusy?(): boolean;
  releaseAudio?(): void;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<CallwalaJobsNative>('CallwalaJobs') : null;

export const hasBackgroundRunner = !!native;

export function scheduleJobAlarm(taskId: string, atMs: number) {
  try { native?.schedule(taskId, atMs); } catch { /* fall back to WorkManager + reminder */ }
}

export function cancelJobAlarm(taskId: string) {
  try { native?.cancel(taskId); } catch { /* nothing scheduled */ }
}

/** Keep a running task going in a foreground service, so leaving the app doesn't pause it. */
export function runJobsInBackground() {
  try { native?.runNow(); } catch { /* the in-app runner still works while open */ }
}

/** The phone is ringing or on a call right now: never play sound or open the mic then (it breaks the call's audio). */
export function phoneBusy(): boolean {
  try { return !!native?.phoneBusy?.(); } catch { return false; }
}

/** Give the audio back after Callwala spoke, so the next phone call isn't stuck on speaker/normal mode. */
export function releaseAudio() {
  try { native?.releaseAudio?.(); } catch { /* older build */ }
}

export function canScheduleExact() {
  try { return native ? native.canScheduleExact() : false; } catch { return false; }
}
