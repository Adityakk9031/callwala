// Task UI pieces shared by the assistant, the task screen and the Tasks list.
import { Linking, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Pill } from '@/components/ui';
import { openSteps, type Candidate, type CandidateState, type TaskRecord, type TaskStatus } from '@/lib/tasks';
import { DISPOSITION_META } from '@/lib/report';
import { prettyPhone, relTime } from '@/lib/format';
import { C, R, S, T } from '@/lib/theme';

type IconName = keyof typeof Ionicons.glyphMap;

export const TASK_META: Record<TaskStatus, { label: string; color: string; icon: IconName }> = {
  awaiting_confirm: { label: 'Waiting for your OK', color: C.accent2, icon: 'help-circle' },
  scheduled: { label: 'Scheduled', color: C.info, icon: 'alarm' },
  calling: { label: 'Calling…', color: C.success, icon: 'call' },
  done: { label: 'Done', color: C.success, icon: 'checkmark-circle' },
  needs_you: { label: 'Needs you', color: C.warn, icon: 'hand-left' },
  failed: { label: 'Not done', color: C.danger, icon: 'close-circle' },
  cancelled: { label: 'Cancelled', color: C.muted, icon: 'stop-circle' },
};

export const CAND_META: Record<CandidateState, { label: string; color: string; icon: IconName }> = {
  queued: { label: 'Next', color: C.muted, icon: 'ellipse-outline' },
  calling: { label: 'On the call', color: C.success, icon: 'call' },
  done: { label: 'Confirmed', color: C.success, icon: 'checkmark-circle' },
  needs_you: { label: 'Needs you', color: C.warn, icon: 'hand-left' },
  not_done: { label: "Couldn't", color: C.danger, icon: 'close-circle' },
  no_answer: { label: 'No answer', color: C.muted, icon: 'call-outline' },
  hung_up: { label: 'Hung up', color: C.danger, icon: 'remove-circle' },
  skipped: { label: 'Skipped', color: C.faint, icon: 'play-skip-forward' },
  failed: { label: 'Failed', color: C.danger, icon: 'alert-circle' },
  language_mismatch: { label: 'Other language', color: C.info, icon: 'language' },
};

export function TaskCard({ task, onPress, compact }: { task: TaskRecord; onPress?: () => void; compact?: boolean }) {
  const base = TASK_META[task.status];
  const d = task.report ? DISPOSITION_META[task.report.disposition] : null;
  const dColor = d ? (d.tone === 'good' ? C.success : d.tone === 'warn' ? C.warn : d.tone === 'bad' ? C.danger : C.info) : base.color;
  const m = d && !['calling', 'scheduled', 'awaiting_confirm'].includes(task.status) ? { ...base, label: d.label, color: dColor } : base;
  const active = task.candidates.find((c) => c.state === 'calling');
  const tried = task.candidates.filter((c) => c.callId).length;
  const todo = openSteps(task);
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => ({ padding: S.lg, borderRadius: R.lg, borderWidth: 1, borderColor: task.status === 'calling' ? m.color + '77' : C.border, backgroundColor: pressed ? C.surface2 : C.surface, gap: 8 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pill label={m.label} color={m.color} icon={m.icon} />
        {task.mock ? <Pill label="Mock" color={C.faint} /> : null}
        <Text style={[T.small, { marginLeft: 'auto', fontSize: 12 }]}>{relTime(task.createdAt)}</Text>
      </View>
      <Text style={[T.h3, { fontSize: 16.5 }]} numberOfLines={1}>{task.title}</Text>
      {active ? (
        <Text style={{ color: C.success, fontWeight: '600' }} numberOfLines={1}>📞 {active.name}</Text>
      ) : task.summary ? (
        <Text style={T.small} numberOfLines={compact ? 2 : 3}>{task.summary}</Text>
      ) : (
        <Text style={T.small} numberOfLines={1}>
          {task.candidates.length} {task.candidates.length === 1 ? 'number' : 'places'} · up to {task.maxCalls} call{task.maxCalls > 1 ? 's' : ''}
          {task.scheduledFor ? ` · at ${new Date(task.scheduledFor).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}
        </Text>
      )}
      {todo.length ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Ionicons name="square-outline" size={16} color={todo[0].priority === 'high' ? C.warn : C.muted} style={{ marginTop: 2 }} />
          <Text style={{ color: todo[0].priority === 'high' ? C.warn : C.textDim, fontWeight: '700', flex: 1 }} numberOfLines={2}>
            {todo[0].text}{todo.length > 1 ? `  +${todo.length - 1} more` : ''}
          </Text>
        </View>
      ) : null}
      {!compact && tried ? <Text style={[T.small, { fontSize: 12 }]}>{tried} call{tried > 1 ? 's' : ''} made{task.notes ? ' · has notes' : ''}</Text> : null}
    </Pressable>
  );
}

export function CandidateRow({ c, index, onPress, onToggle }: { c: Candidate; index: number; onPress?: () => void; onToggle?: () => void }) {
  const m = CAND_META[c.state];
  const dim = c.state === 'skipped';
  return (
    <Pressable onPress={onPress} disabled={!onPress}
      style={({ pressed }) => ({ flexDirection: 'row', gap: S.md, alignItems: 'flex-start', padding: S.md, borderRadius: R.md, backgroundColor: pressed ? C.surface2 : 'transparent', opacity: dim ? 0.5 : 1 })}>
      <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: m.color + '22' }}>
        {c.state === 'queued' || c.state === 'skipped'
          ? <Text style={{ color: m.color, fontWeight: '800' }}>{index + 1}</Text>
          : <Ionicons name={m.icon} size={16} color={m.color} />}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[T.h3, { fontSize: 15.5 }]} numberOfLines={1}>{c.name}</Text>
        <Text style={[T.small, { fontSize: 12.5 }]} numberOfLines={1}>
          {[c.rating ? `★ ${c.rating.toFixed(1)}${c.ratingCount ? ` (${c.ratingCount})` : ''}` : null,
            c.distanceKm != null ? `${c.distanceKm} km` : null,
            c.openNow === false ? 'closed now' : null,
            c.source === 'contacts' ? 'from contacts' : null,
            c.unlisted ? "no number on the map" : prettyPhone(c.phone)].filter(Boolean).join(' · ')}
        </Text>
        {c.note ? <Text style={{ color: m.color === C.muted ? C.textDim : m.color, fontSize: 13.5, fontWeight: '600' }} numberOfLines={2}>{c.note}</Text> : null}
      </View>
      {onToggle ? (
        <Pressable onPress={onToggle} hitSlop={10} accessibilityLabel={dim ? 'Include' : 'Skip'}>
          <Ionicons name={dim ? 'add-circle-outline' : 'remove-circle-outline'} size={22} color={dim ? C.accent : C.muted} />
        </Pressable>
      ) : c.state !== 'queued' && c.state !== 'skipped' ? (
        <Text style={{ color: m.color, fontSize: 11.5, fontWeight: '800', marginTop: 4 }}>{m.label.toUpperCase()}</Text>
      ) : null}
    </Pressable>
  );
}

/** The places Callwala found (Google Maps / OpenStreetMap), best first. Tap one to open it in Maps. */
export function PlaceList({ task, max = 5 }: { task: TaskRecord; max?: number }) {
  const places = task.candidates.filter((c) => c.source === 'places').slice(0, max);
  if (!places.length) return null;
  return (
    <View style={{ borderRadius: R.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface, overflow: 'hidden' }}>
      {places.map((c, i) => {
        const willCall = i < task.maxCalls;
        const bits = [
          c.rating ? `★ ${c.rating.toFixed(1)}${c.ratingCount ? ` (${c.ratingCount})` : ''}` : '',
          c.openNow === true ? 'Open now' : c.openNow === false ? 'Closed now' : '',
          c.distanceKm != null ? `${c.distanceKm} km` : '',
          c.priceLevel ?? '',
        ].filter(Boolean);
        return (
          <Pressable key={c.id} disabled={!c.mapsUrl} onPress={() => c.mapsUrl && void Linking.openURL(c.mapsUrl)}
            style={({ pressed }) => ({ padding: 12, gap: 3, borderTopWidth: i ? 1 : 0, borderColor: C.border, backgroundColor: pressed ? C.surface2 : 'transparent' })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: willCall ? C.accent : C.faint, fontWeight: '900', width: 18 }}>{i + 1}</Text>
              <Text style={{ color: C.text, fontWeight: '800', fontSize: 15, flex: 1 }} numberOfLines={1}>{c.name}</Text>
              {c.mapsUrl ? <Ionicons name="map-outline" size={16} color={C.muted} /> : null}
            </View>
            {c.kind || bits.length ? (
              <Text style={[T.small, { marginLeft: 26, color: c.openNow === false ? C.warn : C.textDim }]} numberOfLines={1}>
                {[c.kind, ...bits].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            {c.hoursToday ? <Text style={[T.small, { marginLeft: 26 }]} numberOfLines={1}>🕒 {c.hoursToday}</Text> : null}
            {c.address ? <Text style={[T.small, { marginLeft: 26 }]} numberOfLines={1}>{c.address}</Text> : null}
            {c.unlisted ? <Text style={[T.small, { marginLeft: 26 }]} numberOfLines={1}>📞 No number on the map</Text>
              : c.phone ? <Text style={[T.small, { marginLeft: 26 }]} numberOfLines={1}>📞 {prettyPhone(c.phone)}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
