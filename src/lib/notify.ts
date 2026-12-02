// Local notifications: live task progress, results, call-later reminders and "leave now" alarms.
// No server: everything is scheduled on the phone with expo-notifications.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

const ok = Platform.OS !== 'web';
let ready = false;

export async function initNotifications() {
  if (!ok || ready) return;
  ready = true;
  Notifications.setNotificationHandler({
    handleNotification: async (n) => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: n.request.identifier.startsWith('task-result-'), shouldSetBadge: false }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('calls', {
      name: 'Calls in progress', importance: Notifications.AndroidImportance.DEFAULT, vibrationPattern: [0], sound: null,
    });
    await Notifications.setNotificationChannelAsync('results', {
      name: 'Call results', importance: Notifications.AndroidImportance.HIGH,
    });
    // Task finished (booked / failed / needs you). A NEW channel id: Android never raises the
    // importance of an existing channel, and this one must pop up on screen with sound.
    await Notifications.setNotificationChannelAsync('task-done', {
      name: 'Task finished', description: 'Pops up when a call task is booked, done or failed.',
      importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 250, 150, 250], sound: 'default',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC, enableVibrate: true, showBadge: true,
    });
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Reminders', importance: Notifications.AndroidImportance.MAX,
    });
  }
}

export async function askNotificationPermission() {
  if (!ok) return false;
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Replaces the task's progress notification (same identifier). */
export async function notifyProgress(taskId: string, title: string, body: string) {
  if (!ok) return;
  await Notifications.scheduleNotificationAsync({
    identifier: `task-${taskId}`,
    content: { title, body, data: { taskId }, sticky: true, autoDismiss: false },
    trigger: Platform.OS === 'android' ? { channelId: 'calls' } as any : null,
  }).catch(() => {});
}

export async function notifyResult(taskId: string, title: string, body: string) {
  if (!ok) return;
  await Notifications.dismissNotificationAsync(`task-${taskId}`).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: `task-result-${taskId}`,
    content: { title, body, data: { taskId }, sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX },
    trigger: Platform.OS === 'android' ? { channelId: 'task-done' } as any : null,
  }).catch(() => {});
}

/** One-off alarm-style reminder at a time. Returns its id (to cancel later). */
export async function scheduleReminder(at: number, title: string, body: string, data: Record<string, string>) {
  if (!ok || at <= Date.now() + 5000) return undefined;
  return Notifications.scheduleNotificationAsync({
    content: { title, body, data, priority: Notifications.AndroidNotificationPriority.MAX },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: 'reminders' },
  }).catch(() => undefined);
}

export async function cancelReminder(id: string) {
  if (!ok) return;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}

/** Calls `onOpen(taskId)` when you tap any Callwala notification (including the one that launched the app). */
export function onNotificationOpen(onOpen: (taskId: string) => void) {
  if (!ok) return () => {};
  void Notifications.getLastNotificationResponseAsync().then((r) => {
    const id = r?.notification.request.content.data?.taskId;
    if (typeof id === 'string') onOpen(id);
  });
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const id = r.notification.request.content.data?.taskId;
    if (typeof id === 'string') onOpen(id);
  });
  return () => sub.remove();
}
