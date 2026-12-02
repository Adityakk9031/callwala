import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsProvider, useSettings } from '@/lib/settings';
import { refreshUnfinished } from '@/lib/service';
import { resumeTasks, startTask } from '@/lib/runner';
import { getTask } from '@/lib/tasks';
import { registerJobQueue } from '@/lib/jobs'; // also defines the background job task
import { initNotifications, onNotificationOpen } from '@/lib/notify';
import { onVoiceBusy, requestListen } from '@/lib/bus';
import { useWakeWord } from '@/lib/wake';
import { useTasks } from '@/lib/tasks';
import { setCallActive } from '@/lib/voice';
import { C } from '@/lib/theme';

/** On app open / return to foreground: refresh unfinished calls and continue any task mid-way. */
function RefreshOnOpen() {
  const { settings, loaded } = useSettings();
  useEffect(() => {
    if (!loaded) return;
    const go = () => { void refreshUnfinished(settings).then(() => resumeTasks()); };
    go();
    void registerJobQueue();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') go(); });
    // While the app is open, check the job queue every 30 s so scheduled calls go out on time.
    const timer = setInterval(() => { if (AppState.currentState === 'active') void resumeTasks(); }, 30_000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [loaded, settings.apiKey]);
  return null;
}

/** Tapping a Callwala notification opens its task (progress, result, or "time to call" reminder). */
function NotificationRouter() {
  const router = useRouter();
  useEffect(() => {
    void initNotifications();
    return onNotificationOpen(async (taskId) => {
      // Reminder for a call you already confirmed: place it now.
      const t = await getTask(taskId);
      if (t?.status === 'scheduled' && t.preConfirmed) await startTask(taskId);
      router.push({ pathname: '/task/[id]', params: { id: taskId } });
    });
  }, []);
  return null;
}

/** "Hey Callwala": while the app is open and Hands-free is on, the wake word opens the assistant listening. */
function WakeWordHost() {
  const router = useRouter();
  const { settings, loaded } = useSettings();
  const [busy, setBusy] = useState(false);
  useEffect(() => onVoiceBusy(setBusy), []);
  // Never hold the microphone while a call is running (the call may ring this same phone).
  const calling = !!useTasks()?.some((t) => t.status === 'calling');
  useEffect(() => setCallActive(calling), [calling]);
  useWakeWord({
    enabled: loaded && settings.wakeEnabled,
    accessKey: settings.picovoiceKey,
    keywordPath: settings.wakeKeywordPath || undefined,
    builtin: settings.wakeBuiltin,
    paused: busy || calling,
    onWake: () => {
      router.navigate('/');
      requestListen();
    },
  });
  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <RefreshOnOpen />
        <NotificationRouter />
        <WakeWordHost />
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: C.bg },
            headerTintColor: C.text,
            headerTitleStyle: { fontWeight: '700' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: C.bg },
            animation: 'slide_from_right',
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="task/[id]" options={{ title: 'Task' }} />
          <Stack.Screen name="new" options={{ title: 'Manual call' }} />
          <Stack.Screen name="confirm" options={{ title: 'Confirm call', presentation: 'modal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="call/[id]" options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
          <Stack.Screen name="result/[id]" options={{ title: 'Result' }} />
        </Stack>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
