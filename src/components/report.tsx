// The task report, laid out like a business app's call record.
import { useEffect, useState } from 'react';
import { Linking, Pressable, Share, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Card, Pill, SectionLabel, tap } from '@/components/ui';
import { patchTask, type NextStep, type TaskRecord } from '@/lib/tasks';
import { DISPOSITION_META, reportText } from '@/lib/report';
import { C, R, S, T } from '@/lib/theme';

const toneColor = (tone: string) => (tone === 'good' ? C.success : tone === 'warn' ? C.warn : tone === 'bad' ? C.danger : C.info);
const fmt = (ms?: number) => (ms ? new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const STEP_ICON: Record<NextStep['kind'], keyof typeof Ionicons.glyphMap> = {
  call_back: 'call', decide: 'help-circle', visit: 'location', pay: 'card', confirm: 'checkmark-done', other: 'ellipse-outline',
};

export function ReportView({ task, onOpenCall }: { task: TaskRecord; onOpenCall: (callId: string) => void }) {
  const r = task.report;
  const [notes, setNotes] = useState(task.notes ?? '');
  useEffect(() => setNotes(task.notes ?? ''), [task.id]);
  if (!r) return null;
  const meta = DISPOSITION_META[r.disposition];
  const color = toneColor(meta.tone);

  async function toggle(step: NextStep) {
    tap();
    const steps = task.report!.nextSteps.map((n) => (n.id === step.id ? { ...n, done: !n.done, doneAt: !n.done ? Date.now() : undefined } : n));
    await patchTask(task.id, { report: { ...task.report!, nextSteps: steps } });
  }

  return (
    <>
      {/* Result */}
      <Card glow style={{ gap: S.md, borderColor: color + '66' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pill label={meta.label} color={color} solid />
          <Text style={[T.small, { marginLeft: 'auto', fontSize: 12 }]}>{fmt(r.createdAt)}</Text>
        </View>
        <Text style={{ color: C.text, fontSize: 18, fontWeight: '800', lineHeight: 25 }}>{r.headline}</Text>
        <Pressable onPress={() => void Share.share({ message: reportText(task) })} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="share-social-outline" size={16} color={C.accent} />
          <Text style={{ color: C.accent, fontWeight: '700' }}>Share report</Text>
        </Pressable>
      </Card>

      {/* Booking */}
      {r.booking ? (
        <Card style={{ gap: 10 }}>
          <SectionLabel>Booking</SectionLabel>
          <Row icon="business-outline" text={r.booking.place} bold />
          {r.booking.address ? <Row icon="location-outline" text={r.booking.address} /> : null}
          {r.booking.when || r.booking.whenAt ? <Row icon="time-outline" text={r.booking.when || fmt(r.booking.whenAt)} /> : null}
          {r.booking.price ? <Row icon="cash-outline" text={r.booking.price} /> : null}
          {r.booking.reference ? <Row icon="bookmark-outline" text={`Ref: ${r.booking.reference}`} /> : null}
          {r.booking.details ? <Text style={T.small}>{r.booking.details}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            {r.booking.phone ? <Action icon="call" label="Call" onPress={() => void Linking.openURL(`tel:${r.booking!.phone}`)} /> : null}
            {r.booking.address || r.booking.place ? (
              <Action icon="navigate" label="Directions" onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${r.booking!.place} ${r.booking!.address ?? ''}`)}`)} />
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* Next steps */}
      {r.nextSteps.length ? (
        <Card style={{ gap: 4 }}>
          <SectionLabel>What you need to do</SectionLabel>
          {r.nextSteps.map((n) => (
            <View key={n.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8, opacity: n.done ? 0.5 : 1 }}>
              <Pressable onPress={() => void toggle(n)} hitSlop={8} accessibilityLabel={n.done ? 'Mark not done' : 'Mark done'}>
                <Ionicons name={n.done ? 'checkbox' : 'square-outline'} size={22} color={n.done ? C.success : n.priority === 'high' ? C.warn : C.muted} />
              </Pressable>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: C.text, fontSize: 15.5, fontWeight: '600', textDecorationLine: n.done ? 'line-through' : 'none' }}>{n.text}</Text>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  {n.priority === 'high' && !n.done ? <Pill label="Urgent" color={C.warn} icon={STEP_ICON[n.kind]} /> : null}
                  {n.dueAt ? <Text style={[T.small, { fontSize: 12 }]}>Due {fmt(n.dueAt)}</Text> : null}
                </View>
              </View>
              {n.phone && !n.done ? <Action icon="call" label="Call" onPress={() => void Linking.openURL(`tel:${n.phone}`)} /> : null}
            </View>
          ))}
        </Card>
      ) : null}

      {/* Key facts */}
      {r.keyFacts.length ? (
        <Card style={{ gap: 8 }}>
          <SectionLabel>Key facts</SectionLabel>
          {r.keyFacts.map((f, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent2, marginTop: 8 }} />
              <Text style={[T.body, { color: C.text, flex: 1 }]}>{f}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {/* Timeline */}
      {r.timeline.length ? (
        <Card style={{ gap: 0 }}>
          <SectionLabel>What happened</SectionLabel>
          {r.timeline.map((it, i) => (
            <Pressable key={i} disabled={!it.callId} onPress={() => it.callId && onOpenCall(it.callId)} style={{ flexDirection: 'row', gap: 12, paddingVertical: 7 }}>
              <View style={{ alignItems: 'center', width: 12 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: toneColor(it.tone ?? 'info'), marginTop: 5 }} />
                {i < r.timeline.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: C.border, marginTop: 3 }} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 14.5 }}>{it.text}</Text>
                <Text style={[T.small, { fontSize: 11.5 }]}>{fmtTime(it.at)}{it.callId ? ' · tap for recording & transcript' : ''}</Text>
              </View>
            </Pressable>
          ))}
        </Card>
      ) : null}

      {/* Your notes */}
      <Card style={{ gap: 8 }}>
        <SectionLabel>Your notes</SectionLabel>
        <TextInput value={notes} onChangeText={setNotes} onBlur={() => void patchTask(task.id, { notes })} multiline
          placeholder="Add a note (e.g. paid in cash, ask for Ravi)" placeholderTextColor={C.faint}
          style={{ color: C.text, fontSize: 15, minHeight: 60, textAlignVertical: 'top', padding: 10, borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface2 }} />
      </Card>
    </>
  );
}

function Row({ icon, text, bold }: { icon: keyof typeof Ionicons.glyphMap; text: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
      <Ionicons name={icon} size={17} color={C.accent2} />
      <Text style={{ color: C.text, fontSize: 15.5, fontWeight: bold ? '800' : '500', flex: 1 }}>{text}</Text>
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: R.pill, backgroundColor: pressed ? C.surface2 : C.accent + '22', borderWidth: 1, borderColor: C.accent + '55' })}>
      <Ionicons name={icon} size={15} color={C.accent} />
      <Text style={{ color: C.accent, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
}
