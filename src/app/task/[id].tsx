// One task: review & confirm (with total cost), live progress across businesses, and the final result.
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Banner, Button, Card, Pill, Screen, SectionLabel } from '@/components/ui';
import { CandidateRow, TASK_META } from '@/components/task';
import { Transcript } from '@/components/call';
import { useTask, patchTask, type TaskRecord } from '@/lib/tasks';
import { useCall } from '@/lib/history';
import { useSettings } from '@/lib/settings';
import { cancelTask, confirmScheduled, refreshReport, startTask, stopTask, taskMaxCost } from '@/lib/runner';
import { hasBackgroundRunner } from '@/lib/alarm';
import { fmtWhen } from '@/lib/lang';
import { ReportView } from '@/components/report';
import { takeOver } from '@/lib/service';
import { friendlyError } from '@/lib/speko/client';
import { askNotificationPermission } from '@/lib/notify';
import { isFinished } from '@/lib/speko/types';
import { LANGUAGES, MAX_CALL_SECONDS } from '@/lib/speko/agent';
import { clock } from '@/lib/format';
import { C, PHASE_META, R, S, T } from '@/lib/theme';

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { settings } = useSettings();
  const task = useTask(id);
  const [busy, setBusy] = useState(false);
  const calling = task?.status === 'calling';

  // Older/rule-based reports get rewritten by the LLM once Speko's call summaries are available.
  useEffect(() => {
    if (task && !task.mock && (!task.report || task.report.generatedBy === 'local') && ['done', 'needs_you', 'failed'].includes(task.status)) void refreshReport(task.id);
  }, [task?.id, task?.status]);

  useEffect(() => {
    if (!calling) return;
    void activateKeepAwakeAsync('task').catch(() => {});
    return () => { deactivateKeepAwake('task').catch(() => { /* never activated (e.g. web) */ }); };
  }, [calling]);

  if (!task) return <Screen edges={[]}><Stack.Screen options={{ title: 'Task' }} /><Banner title="Loading…" /></Screen>;

  const m = TASK_META[task.status];
  const reviewing = task.status === 'awaiting_confirm' || task.status === 'scheduled';
  const cost = taskMaxCost(task, settings);
  const active = task.candidates.find((c) => c.state === 'calling');
  const usable = task.candidates.filter((c) => c.state === 'queued').length;

  async function go() {
    setBusy(true);
    try {
      await askNotificationPermission();
      await startTask(task!.id);
    } finally { setBusy(false); }
  }

  function stop() {
    const doIt = () => void stopTask(task!.id);
    if (Platform.OS === 'web') return doIt();
    Alert.alert('Stop this task?', 'Hangs up the current call and skips the rest.', [{ text: 'Keep going', style: 'cancel' }, { text: 'Stop', style: 'destructive', onPress: doIt }]);
  }

  async function toggle(cid: string) {
    const next = task!.candidates.map((c) => (c.id === cid ? { ...c, state: c.state === 'skipped' ? 'queued' as const : 'skipped' as const } : c));
    const n = next.filter((c) => c.state === 'queued').length;
    await patchTask(task!.id, { candidates: next, maxCalls: Math.max(1, Math.min(task!.maxCalls, n || 1)) });
  }

  async function setMax(n: number) {
    await patchTask(task!.id, { maxCalls: Math.max(1, Math.min(5, usable, n)) });
  }

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: task.title }} />

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Pill label={m.label} color={m.color} icon={m.icon} />
        <Pill label={task.mode === 'book' ? 'Stops at first booking' : 'Calls all & compares'} color={C.muted} />
        <Pill label={LANGUAGES[task.language].name} color={C.muted} icon="language" />
        {task.mock ? <Pill label="MOCK · $0" color={C.accent2} icon="flask" /> : null}
      </View>

      {task.report ? <ReportView task={task} onOpenCall={(cid) => router.push({ pathname: '/result/[id]', params: { id: cid } })} /> : null}

      <Card style={{ gap: 6 }}>
        <Text style={T.label}>{task.report ? 'The task' : "What I'll do"}</Text>
        <Text style={[T.body, { color: C.text }]}>{task.goal}</Text>
        {task.flexibility ? <Text style={T.small}>Flexibility: {task.flexibility}</Text> : null}
        {task.utterance ? <Text style={[T.small, { fontStyle: 'italic' }]}>You said: “{task.utterance}”</Text> : null}
      </Card>

      {task.summary && !reviewing && !task.report ? (
        <Card glow style={{ gap: 6 }}>
          <Text style={[T.label, { color: m.color }]}>{task.status === 'done' ? 'Result' : task.status === 'needs_you' ? 'They need you' : 'Outcome'}</Text>
          <Text style={{ color: C.text, fontSize: 17, fontWeight: '700', lineHeight: 24 }}>{task.summary}</Text>
          {task.appointmentAt && task.status === 'done' ? (
            <Text style={T.small}>⏰ I'll remind you 30 minutes before ({new Date(task.appointmentAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}).</Text>
          ) : null}
        </Card>
      ) : null}
      {task.error ? <Banner tone="danger" title="Stopped">{task.error}</Banner> : null}

      {active?.callId ? <LiveCall callId={active.callId} name={active.name} onOpen={() => router.push({ pathname: '/call/[id]', params: { id: active.callId! } })} /> : null}
      {active?.callId && settings.ownerPhone ? <TakeOverButton callId={active.callId} /> : null}

      <Card style={{ gap: 2, paddingHorizontal: S.sm }}>
        <View style={{ paddingHorizontal: S.sm }}>
          <SectionLabel>{reviewing ? 'Who I\'ll call (in order)' : 'Calls'}</SectionLabel>
        </View>
        {task.candidates.map((c, i) => (
          <CandidateRow key={c.id} c={c} index={i}
            onToggle={reviewing && task.candidates.length > 1 ? () => void toggle(c.id) : undefined}
            onPress={c.callId ? () => router.push({ pathname: c.state === 'calling' ? '/call/[id]' : '/result/[id]', params: { id: c.callId! } }) : undefined} />
        ))}
      </Card>

      {reviewing ? (
        <>
          {usable > 1 ? (
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
              <Text style={[T.body, { flex: 1 }]}>Try at most</Text>
              <Pressable onPress={() => void setMax(task.maxCalls - 1)} hitSlop={8}><Ionicons name="remove-circle-outline" size={26} color={C.muted} /></Pressable>
              <Text style={[T.h2, { minWidth: 24, textAlign: 'center' }]}>{task.maxCalls}</Text>
              <Pressable onPress={() => void setMax(task.maxCalls + 1)} hitSlop={8}><Ionicons name="add-circle-outline" size={26} color={C.accent} /></Pressable>
              <Text style={T.body}>places</Text>
            </Card>
          ) : null}
          <Card glow={!task.mock} style={{ gap: 6 }}>
            <Text style={T.label}>Cost</Text>
            {task.mock ? (
              <Text style={T.h1}>$0.00 <Text style={T.small}>mock — nothing is dialed</Text></Text>
            ) : (
              <>
                <Text style={T.display}>≤ ${cost.toFixed(2)}</Text>
                <Text style={T.small}>
                  Worst case: {task.maxCalls} call{task.maxCalls > 1 ? 's' : ''} × {MAX_CALL_SECONDS / 60} min cap{settings.ownerPhone ? ', incl. a transfer to you' : ''}. Most calls take ~1 min (~$0.15). Unanswered calls cost nothing.
                </Text>
              </>
            )}
            <Text style={[T.small, { marginTop: 4 }]}>Every call opens: “Hi, I'm an AI assistant calling on behalf of {settings.ownerName || 'you'}.” Never shares payment details, OTPs or passwords.</Text>
          </Card>
          {task.status === 'scheduled' && task.scheduledFor ? (
            <Card style={{ gap: 6, borderColor: C.info + '66' }}>
              <Text style={[T.label, { color: C.info }]}>In the job queue</Text>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>
                {fmtWhen(task.scheduledFor, false)}
              </Text>
              <Text style={T.small}>
                {task.preConfirmed
                  ? hasBackgroundRunner
                    ? 'Confirmed. At that time Callwala places this call by itself — even if the app is closed — then sends you the report.'
                    : 'Confirmed. Callwala places this call by itself at that time (within ~15 min if the app is closed). A reminder also rings so you can start it instantly.'
                  : 'Tap “Confirm for later” so Callwala can place it by itself at that time.'}
              </Text>
              {!task.preConfirmed ? (
                <Button title={`Confirm for later (≤ $${cost.toFixed(2)})`} icon="alarm" variant="secondary" size="md" onPress={() => { void askNotificationPermission(); void confirmScheduled(task.id); }} />
              ) : Platform.OS === 'android' ? (
                <Button title="Let Callwala run in the background" icon="battery-charging-outline" variant="ghost" size="md"
                  onPress={() => { Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS').catch(() => Linking.openSettings()); }} />
              ) : null}
            </Card>
          ) : null}
          <Button title={task.mock ? 'Start mock calls' : task.status === 'scheduled' ? `Call now instead (≤ $${cost.toFixed(2)})` : `Yes, start calling (≤ $${cost.toFixed(2)})`} icon="call" variant={task.mock ? 'primary' : 'success'} loading={busy}
            disabled={!task.mock && !settings.apiKey} onPress={go} />
          <Button title="Cancel" variant="ghost" onPress={() => void cancelTask(task.id).then(() => router.back())} />
        </>
      ) : calling ? (
        <Button title="Stop" icon="stop-circle" variant="danger" onPress={stop} />
      ) : (
        <Button title="Do it again" icon="refresh" variant="secondary" onPress={() => void retry(task, router)} />
      )}
    </Screen>
  );
}

async function retry(task: TaskRecord, router: ReturnType<typeof useRouter>) {
  await patchTask(task.id, {
    status: 'awaiting_confirm', summary: undefined, error: undefined,
    candidates: task.candidates.map((c) => ({ ...c, state: 'queued', callId: undefined, note: undefined })),
  });
  router.setParams({ id: task.id });
}

function TakeOverButton({ callId }: { callId: string }) {
  const call = useCall(callId);
  const { settings } = useSettings();
  const [busy, setBusy] = useState(false);
  if (!call || call.phase !== 'in_call') return null;
  return (
    <Button title="Take over — ring me now" icon="hand-left" variant="success" loading={busy}
      onPress={() => { setBusy(true); void takeOver(settings, call).catch((e) => Alert.alert('Could not connect you', friendlyError(e))).finally(() => setBusy(false)); }} />
  );
}

function LiveCall({ callId, name, onOpen }: { callId: string; name: string; onOpen: () => void }) {
  const call = useCall(callId);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!call) return null;
  const meta = PHASE_META[call.phase];
  const secs = call.answeredAt ? Math.round(((call.endedAt ?? now) - call.answeredAt) / 1000) : 0;
  return (
    <Card style={{ gap: S.md, borderColor: meta.color + '66' }}>
      <Pressable onPress={onOpen} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: meta.color }} />
        <Text style={[T.h3, { flex: 1 }]} numberOfLines={1}>{name}</Text>
        <Text style={{ color: meta.color, fontWeight: '800' }}>{meta.label}{call.answeredAt && !isFinished(call) ? ` · ${clock(secs)}` : ''}</Text>
        <Ionicons name="expand-outline" size={16} color={C.muted} />
      </Pressable>
      {call.transcript?.length ? (
        <View style={{ maxHeight: 360, overflow: 'hidden', borderRadius: R.md }}>
          <Transcript lines={call.transcript.slice(-6)} />
        </View>
      ) : (
        <Text style={T.small}>{call.phase === 'ringing' ? 'Ringing…' : 'Connecting…'}</Text>
      )}
    </Card>
  );
}
