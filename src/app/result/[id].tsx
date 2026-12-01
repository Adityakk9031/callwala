import { useRef, useState } from 'react';
import { Alert, Platform, Pressable, RefreshControl, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { Banner, Button, Card, Pill, Screen, SectionLabel, tap } from '@/components/ui';
import { OutcomeBadge, RecordingPlayer, Transcript } from '@/components/call';
import { useCall } from '@/lib/history';
import { useSettings } from '@/lib/settings';
import { recordingUrl, refreshCall } from '@/lib/service';
import { friendlyError } from '@/lib/speko/client';
import { LANGUAGES, languageName, toLangKey } from '@/lib/speko/agent';
import { setDraft } from '@/lib/draft';
import { saveRecording, shareViewAsImage } from '@/lib/files';
import { clock, prettyPhone, relTime } from '@/lib/format';
import { C, GRAD, R, S, T } from '@/lib/theme';

export default function Result() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { settings } = useSettings();
  const call = useCall(id);
  const shot = useRef<any>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (!call) return <Screen edges={[]}><Banner title="Call not found" /></Screen>;

  const t = call.transfer;
  const transferred = t && t.status === 'completed';
  const transferMissed = t && ['failed', 'cancelled'].includes(t.status);

  const mismatch = call.outcome === 'language_mismatch';
  const retryLang = mismatch ? toLangKey(call.detectedLanguage) : undefined;
  const spoke = languageName(call.detectedLanguage);

  function retry() {
    if (!retryLang) return;
    tap();
    setDraft({ task: call!.task, flexibility: call!.flexibility, to: call!.to, toName: call!.toName, language: retryLang, ownerName: call!.ownerName });
    router.push('/confirm'); // still goes through the Confirm screen + cost
  }

  async function onRefresh() {
    setRefreshing(true);
    try { await refreshCall(settings, { ...call!, reportReady: false }); } finally { setRefreshing(false); }
  }

  async function onSave() {
    setSaving(true);
    try {
      const url = await recordingUrl(settings, call!);
      if (!url) return Alert.alert('Recording', 'No recording is available for this call yet.');
      const msg = await saveRecording(url, `callwala-${new Date(call!.createdAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}`);
      Alert.alert('Recording', msg);
    } catch (e) {
      Alert.alert('Could not save', friendlyError(e));
    } finally { setSaving(false); }
  }

  async function onShare() {
    try { await shareViewAsImage(shot); }
    catch (e: any) { Platform.OS === 'web' ? alert(e.message) : Alert.alert('Share', e?.message ?? String(e)); }
  }

  async function copy() {
    const text = [
      `Callwala · ${prettyPhone(call!.to)}`, `Task: ${call!.task}`, call!.summary ? `\n${call!.summary}` : '',
      call!.facts?.length ? '\n' + call!.facts.map((f) => `• ${f}`).join('\n') : '',
      call!.questionForUser ? `\nThey need: ${call!.questionForUser}` : '',
    ].join('\n');
    await Clipboard.setStringAsync(text);
    tap();
  }

  return (
    <Screen edges={['bottom']} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.accent} colors={[C.accent]} />}>
      {/* Shareable card */}
      <View ref={shot} collapsable={false} style={{ backgroundColor: C.bg, borderRadius: R.xl }}>
        <View style={{ borderRadius: R.xl, overflow: 'hidden', borderWidth: 1, borderColor: C.border }}>
          <LinearGradient colors={['#2A0A0C', '#0E0E10']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: S.xl, gap: S.lg }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <LinearGradient colors={GRAD.brand} style={{ width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="call" size={13} color="#fff" />
                </LinearGradient>
                <Text style={{ color: C.text, fontWeight: '800' }}>Callwala</Text>
              </View>
              {call.mock ? <Pill label="MOCK" color={C.accent2} /> : null}
            </View>

            {call.outcome ? <OutcomeBadge outcome={call.outcome} big /> : call.phase === 'failed' ? <Pill label="Call failed" color={C.danger} icon="alert-circle" /> : <Pill label="Report pending" color={C.muted} />}

            <View style={{ gap: 6 }}>
              <Text style={T.label}>Task</Text>
              <Text style={[T.h2, { lineHeight: 26 }]}>{call.task}</Text>
              <Text style={T.small}>
                {call.toName ? `${call.toName} · ` : ''}{prettyPhone(call.to)} · {LANGUAGES[call.language].name} · {relTime(call.createdAt)}{call.durationSec ? ` · ${clock(call.durationSec)}` : ''}
              </Text>
            </View>

            {transferred ? (
              <View style={styles.transfer}>
                <Ionicons name="swap-horizontal" size={18} color={C.success} />
                <Text style={{ color: C.success, fontWeight: '700', flex: 1 }}>Transferred to you at {clock(t!.atSec)}</Text>
              </View>
            ) : transferMissed ? (
              <View style={[styles.transfer, { borderColor: C.warn + '55', backgroundColor: C.warn + '14' }]}>
                <Ionicons name="call-outline" size={18} color={C.warn} />
                <Text style={{ color: C.warn, fontWeight: '700', flex: 1 }}>Tried to connect you at {clock(t!.atSec)} — no answer</Text>
              </View>
            ) : null}

            {mismatch ? (
              <View style={[styles.transfer, { borderColor: C.info + '55', backgroundColor: C.info + '14' }]}>
                <Ionicons name="language" size={18} color={C.info} />
                <Text style={{ color: C.info, fontWeight: '700', flex: 1 }}>
                  They spoke {spoke}, not {LANGUAGES[call.language].name}
                </Text>
              </View>
            ) : null}

            {call.questionForUser ? (
              <View style={{ padding: S.lg, borderRadius: R.md, backgroundColor: 'rgba(251,191,36,0.10)', borderWidth: 1, borderColor: 'rgba(251,191,36,0.35)', gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="hand-left" size={15} color={C.warn} />
                  <Text style={[T.label, { color: C.warn }]}>They need you to decide</Text>
                </View>
                <Text style={{ color: C.text, fontSize: 17, fontWeight: '700', lineHeight: 24 }}>{call.questionForUser}</Text>
              </View>
            ) : null}

            {call.summary ? (
              <View style={{ gap: 6 }}>
                <Text style={T.label}>Summary</Text>
                <Text style={[T.body, { color: C.text, fontSize: 16, lineHeight: 24 }]}>{call.summary}</Text>
              </View>
            ) : null}

            {call.facts?.length ? (
              <View style={{ gap: 8 }}>
                <Text style={T.label}>Key facts</Text>
                {call.facts.map((f, i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent2, marginTop: 8 }} />
                    <Text style={[T.body, { color: C.text, flex: 1 }]}>{f}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </LinearGradient>
        </View>
      </View>

      {call.error ? <Banner tone="danger" title="Speko error">{call.error}</Banner> : null}
      {call.phase === 'ended' && !call.reportReady ? <Banner tone="info" title="Report still being written">Pull down to refresh.</Banner> : null}

      <View style={{ flexDirection: 'row', gap: S.sm }}>
        <Button title="Share as image" icon="share-social-outline" variant="secondary" size="md" style={{ flex: 1 }} onPress={onShare} />
        <Button title="Copy" icon="copy-outline" variant="secondary" size="md" style={{ flex: 0.6 }} onPress={copy} />
      </View>

      {mismatch ? (
        retryLang ? (
          <Button title={`Retry in ${LANGUAGES[retryLang].name}`} icon="refresh" onPress={retry} />
        ) : (
          <Banner tone="info" title={`${spoke} isn't supported yet`}>Callwala can't call in {spoke} yet. Try a different language from New call.</Banner>
        )
      ) : null}

      {call.questionForUser ? (
        <Button title="Call back with your answer" icon="call-outline" onPress={() => router.push('/')} />
      ) : null}

      {call.models || (call.phase === 'ended' && !call.mock) ? (
        <Card style={{ gap: 10 }}>
          <SectionLabel>Models used</SectionLabel>
          {([['stt', 'Speech-to-text', 'mic-outline'], ['llm', 'Language model', 'sparkles-outline'], ['tts', 'Text-to-speech', 'volume-high-outline']] as const).map(([k, title, icon]) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name={icon} size={16} color={C.accent} />
              <Text style={[T.small, { width: 112 }]}>{title}</Text>
              <Text style={[T.body, { color: call.models?.[k] ? C.text : C.faint, flex: 1, fontWeight: '600' }]} numberOfLines={2}>
                {call.models?.[k] ?? 'not reported'}
              </Text>
            </View>
          ))}
          <Text style={[T.small, { fontSize: 12 }]}>
            {call.mock ? 'Sample values in mock mode.' : `Picked by Speko's router for ${LANGUAGES[call.language].name}.`}
          </Text>
        </Card>
      ) : null}

      <Card>
        <SectionLabel>Recording</SectionLabel>
        {call.mock ? (
          <Text style={T.small}>Mock calls have no audio. Real calls get a recording you can play and save here.</Text>
        ) : (
          <RecordingPlayer getUrl={() => recordingUrl(settings, call)} durationHint={call.durationSec} onSave={onSave} saving={saving} />
        )}
      </Card>

      <Card>
        <Pressable onPress={() => setShowTranscript((s) => !s)}>
          <SectionLabel right={<Ionicons name={showTranscript ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted} />}>
            Transcript{call.transcript?.length ? ` · ${call.transcript.length}` : ''}
          </SectionLabel>
        </Pressable>
        {showTranscript ? <Transcript lines={call.transcript ?? []} /> : null}
      </Card>

      {call.costUsd != null && !call.mock ? <Text style={[T.small, { textAlign: 'center' }]}>Speko cost: ${call.costUsd.toFixed(3)}</Text> : null}
    </Screen>
  );
}

const styles = {
  transfer: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, padding: 12, borderRadius: R.md, borderWidth: 1, borderColor: C.success + '55', backgroundColor: C.success + '14' },
};
