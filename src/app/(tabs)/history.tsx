import { useState } from 'react';
import { Alert, FlatList, Platform, Pressable, RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Header, Pill } from '@/components/ui';
import { OutcomeBadge } from '@/components/call';
import { deleteCall, useCalls } from '@/lib/history';
import { deleteTask, openSteps, useTasks, type TaskRecord } from '@/lib/tasks';
import { listCalls } from '@/lib/history';
import { TaskCard } from '@/components/task';
import { resumeTasks } from '@/lib/runner';
import { useSettings } from '@/lib/settings';
import { refreshUnfinished } from '@/lib/service';
import { isFinished, type CallRecord } from '@/lib/speko/types';
import { LANGUAGES } from '@/lib/speko/agent';
import { clock, prettyPhone, relTime } from '@/lib/format';
import { C, PHASE_META, R, S, T } from '@/lib/theme';

export default function History() {
  const allCalls = useCalls();
  const allTasks = useTasks() ?? [];
  const [filter, setFilter] = useState<Filter>('all');
  const counts: Record<Filter, number> = {
    all: allTasks.length,
    todo: allTasks.filter((t) => openSteps(t).length || t.status === 'awaiting_confirm').length,
    upcoming: allTasks.filter(isUpcoming).length,
    booked: allTasks.filter((t) => t.report?.disposition === 'booked' || (t.status === 'done' && t.mode === 'book')).length,
    notdone: allTasks.filter((t) => ['failed', 'cancelled'].includes(t.status)).length,
  };
  const tasks = allTasks.filter((t) =>
    filter === 'all' ? true
      : filter === 'todo' ? openSteps(t).length > 0 || t.status === 'awaiting_confirm'
      : filter === 'upcoming' ? isUpcoming(t)
      : filter === 'booked' ? t.report?.disposition === 'booked' || (t.status === 'done' && t.mode === 'book')
      : ['failed', 'cancelled'].includes(t.status));

  async function exportAll() {
    const data = { app: 'callwala', exportedAt: new Date().toISOString(), tasks: allTasks, calls: await listCalls() };
    await Share.share({ message: JSON.stringify(data, null, 1), title: 'Callwala export' });
  }
  const calls = allCalls.filter((c) => !c.taskId); // calls made from the manual form
  const router = useRouter();
  const { settings } = useSettings();
  const [refreshing, setRefreshing] = useState(false);

  async function onRefresh() {
    setRefreshing(true);
    try { await refreshUnfinished(settings); await resumeTasks(); } finally { setRefreshing(false); }
  }

  function open(c: CallRecord) {
    router.push({ pathname: isFinished(c) ? '/result/[id]' : '/call/[id]', params: { id: c.id } });
  }

  function remove(c: CallRecord) {
    const go = () => void deleteCall(c.id);
    if (Platform.OS === 'web') return go();
    Alert.alert('Remove from history?', 'This only removes it from this phone. Speko keeps its own record.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: go },
    ]);
  }

  function removeTask(t: TaskRecord) {
    const go = () => void deleteTask(t.id);
    if (Platform.OS === 'web') return go();
    Alert.alert('Remove this task?', 'Removes it from this phone. Speko keeps its own call records.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: go },
    ]);
  }

  const taskList = (
    <View style={{ gap: S.md, marginBottom: calls.length ? S.lg : 0 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {FILTERS.map(([key, label]) => {
          const on = filter === key;
          return (
            <Pressable key={key} onPress={() => setFilter(key)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: R.pill, borderWidth: 1, borderColor: on ? C.accent : C.border, backgroundColor: on ? C.accent + '26' : C.surface }}>
              <Text style={{ color: on ? C.text : C.textDim, fontWeight: '700' }}>{label}</Text>
              {counts[key] ? <Text style={{ color: key === 'todo' && counts.todo ? C.warn : C.muted, fontWeight: '800' }}>{counts[key]}</Text> : null}
            </Pressable>
          );
        })}
      </ScrollView>
      {!tasks.length && allTasks.length ? <Text style={[T.small, { textAlign: 'center', paddingVertical: 24 }]}>Nothing here.</Text> : null}
      {tasks.map((t) => (
        <Pressable key={t.id} onLongPress={() => removeTask(t)}>
          <TaskCard task={t} onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })} />
        </Pressable>
      ))}
      {tasks.length && calls.length ? <Text style={[T.label, { marginTop: S.md }]}>Single calls</Text> : null}
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.bg }}>
      <FlatList
        data={calls}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 120, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.accent} colors={[C.accent]} progressBackgroundColor={C.surface} />}
        ListHeaderComponent={<View style={{ gap: S.sm }}><View style={{ marginBottom: S.sm }}><Header title="Tasks & jobs" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} subtitle={allTasks.length + calls.length ? 'Pull to refresh · long-press to remove' : undefined}
          right={allTasks.length ? <Pressable onPress={() => void exportAll()} hitSlop={8}><Ionicons name="download-outline" size={22} color={C.textDim} /></Pressable> : undefined} /></View>{taskList}</View>}
        ListEmptyComponent={allTasks.length ? undefined : 
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: S.md, paddingVertical: 80 }}>
            <View style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border }}>
              <Ionicons name="call-outline" size={30} color={C.accent} />
            </View>
            <Text style={T.h2}>Nothing yet</Text>
            <Text style={[T.small, { textAlign: 'center', maxWidth: 260 }]}>Your calls, summaries and recordings will show up here.</Text>
            <Button title="Ask Callwala" icon="mic" size="md" onPress={() => router.push('/')} />
          </View>
        }
        renderItem={({ item: c }) => {
          const live = !isFinished(c);
          const meta = PHASE_META[c.phase];
          return (
            <Pressable onPress={() => open(c)} onLongPress={() => remove(c)}
              style={({ pressed }) => [{ padding: S.lg, borderRadius: R.lg, borderWidth: 1, borderColor: live ? meta.color + '66' : C.border, backgroundColor: pressed ? C.surface2 : C.surface, gap: 10 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {live ? <Pill label={meta.label} color={meta.color} /> : c.outcome ? <OutcomeBadge outcome={c.outcome} /> : <Pill label={meta.label} color={meta.color} />}
                {c.transfer?.status === 'completed' ? <Pill label="Transferred" color={C.success} icon="swap-horizontal" /> : null}
                {c.mock ? <Pill label="Mock" color={C.faint} /> : null}
                <Text style={[T.small, { marginLeft: 'auto' }]}>{relTime(c.createdAt)}</Text>
              </View>
              <Text style={[T.h3, { fontSize: 16, lineHeight: 22 }]} numberOfLines={2}>{c.task}</Text>
              {c.questionForUser ? (
                <Text style={{ color: C.warn, fontSize: 13.5, fontWeight: '600' }} numberOfLines={2}>→ {c.questionForUser}</Text>
              ) : c.summary ? (
                <Text style={T.small} numberOfLines={2}>{c.summary}</Text>
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Meta icon="call-outline" text={c.toName ? `${c.toName}` : prettyPhone(c.to)} />
                <Meta icon="language-outline" text={LANGUAGES[c.language].name} />
                {c.durationSec ? <Meta icon="time-outline" text={clock(c.durationSec)} /> : null}
                <Ionicons name="chevron-forward" size={16} color={C.faint} style={{ marginLeft: 'auto' }} />
              </View>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

function Meta({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name={icon} size={13} color={C.muted} />
      <Text style={[T.small, { fontSize: 12.5 }]}>{text}</Text>
    </View>
  );
}

type Filter = 'all' | 'todo' | 'upcoming' | 'booked' | 'notdone';
const FILTERS: [Filter, string][] = [['all', 'All'], ['todo', 'To do'], ['upcoming', 'Upcoming'], ['booked', 'Booked'], ['notdone', 'Not done']];
function isUpcoming(t: TaskRecord) {
  const when = t.report?.booking?.whenAt ?? (t.status === 'scheduled' ? t.scheduledFor : t.status === 'done' ? t.appointmentAt : undefined);
  return !!when && when > Date.now();
}
