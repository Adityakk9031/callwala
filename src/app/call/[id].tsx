import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Banner, Button, IconButton, Pill } from '@/components/ui';
import { PulseOrb, Transcript } from '@/components/call';
import { useCall } from '@/lib/history';
import { useSettings } from '@/lib/settings';
import { endCall, refreshCall, takeOver } from '@/lib/service';
import { elapsedSec } from '@/lib/speko/calls';
import { friendlyError } from '@/lib/speko/client';
import { MAX_CALL_SECONDS } from '@/lib/speko/agent';
import { isFinished } from '@/lib/speko/types';
import { clock, prettyPhone } from '@/lib/format';
import { C, PHASE_META, R, S, T } from '@/lib/theme';

const POLL_MS = 2000;

export default function LiveCall() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { settings } = useSettings();
  const call = useCall(id);
  const [, setTick] = useState(0);
  const [ending, setEnding] = useState(false);
  const scroller = useRef<any>(null);
  const navigated = useRef(false);
  const callRef = useRef(call);
  callRef.current = call;

  // Poll every 2s only while this screen is focused. No background jobs.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let timer: ReturnType<typeof setTimeout>;
      const loop = async () => {
        const c = callRef.current;
        if (c && !isFinished(c)) await refreshCall(settings, c).catch(() => {});
        if (alive) timer = setTimeout(loop, POLL_MS);
      };
      void loop();
      const t = setInterval(() => setTick((n) => n + 1), 1000);
      return () => { alive = false; clearTimeout(timer); clearInterval(t); };
    }, [settings]),
  );

  const done = call ? isFinished(call) : false;
  useEffect(() => {
    if (done && !navigated.current) {
      navigated.current = true;
      const t = setTimeout(() => router.replace({ pathname: '/result/[id]', params: { id: id! } }), 1400);
      return () => clearTimeout(t);
    }
  }, [done]);

  if (!call) {
    return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  }

  const meta = PHASE_META[call.phase];
  const answered = !!call.answeredAt;
  const secs = elapsedSec(call);
  const lines = call.transcript ?? [];
  const initial = 'AI';
  const statusText =
    call.phase === 'dialing' ? 'Dialing…'
    : call.phase === 'ringing' ? 'Ringing…'
    : call.phase === 'transferring' ? `Connecting you — ringing ${call.ownerName}…`
    : call.phase === 'in_call' ? 'In call'
    : call.phase === 'failed' ? 'Call failed'
    : call.reportReady ? 'Call ended' : 'Call ended · writing summary…';

  const [joining, setJoining] = useState(false);
  async function join() {
    setJoining(true);
    try { await takeOver(settings, call!); }
    catch (e) { Alert.alert('Could not connect you', friendlyError(e)); }
    finally { setJoining(false); }
  }

  async function hang() {
    const doIt = async () => {
      setEnding(true);
      try { await endCall(settings, call!); await refreshCall(settings, call!); }
      catch (e) { Alert.alert('Could not end call', friendlyError(e)); }
      finally { setEnding(false); }
    };
    if (Platform.OS === 'web') return doIt();
    Alert.alert('End the call?', 'Callwala will hang up now.', [{ text: 'Keep going', style: 'cancel' }, { text: 'Hang up', style: 'destructive', onPress: doIt }]);
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <LinearGradient colors={[meta.color + '33', 'transparent']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 420 }} pointerEvents="none" />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: S.md }}>
          <IconButton icon="chevron-down" label="Minimise" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
          {call.mock ? <Pill label="MOCK" color={C.accent2} icon="flask" /> : <Pill label="LIVE" color={C.success} icon="radio" />}
          <View style={{ width: 40 }} />
        </View>

        <View style={{ alignItems: 'center', marginTop: -S.md }}>
          <PulseOrb phase={call.phase} initial={initial} />
          <Text style={[T.h1, { marginTop: -S.lg }]}>{prettyPhone(call.to)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: meta.color }} />
            <Text style={{ color: meta.color, fontWeight: '700', fontSize: 15 }}>{statusText}</Text>
          </View>
          <Text style={{ color: C.text, fontSize: 40, fontWeight: '300', marginTop: 6, fontVariant: ['tabular-nums'] }}>
            {answered ? clock(secs) : '—:—'}
          </Text>
          {answered && !done ? <Text style={T.small}>auto-ends at {clock(MAX_CALL_SECONDS)}</Text> : null}
        </View>

        <View style={{ flex: 1, marginTop: S.lg, marginHorizontal: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.border, backgroundColor: 'rgba(17,20,28,0.85)', overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: 6 }}>
            <Ionicons name="chatbubbles-outline" size={15} color={C.muted} />
            <Text style={T.label}>Live transcript</Text>
          </View>
          <ScrollView ref={scroller} contentContainerStyle={{ padding: S.lg, paddingTop: 6 }}
            onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}>
            <Transcript lines={lines} live={!done} />
          </ScrollView>
        </View>

        <View style={{ padding: S.lg, gap: S.sm }}>
          {call.error ? <Banner tone="danger" title="Speko error">{call.error}</Banner> : null}
          {done ? (
            <Button title="See result" icon="document-text-outline" onPress={() => router.replace({ pathname: '/result/[id]', params: { id: call.id } })} />
          ) : call.phase === 'ended' ? (
            <Button title="Waiting for the report…" variant="secondary" loading />
          ) : (
            <>
              {call.phase === 'in_call' && settings.ownerPhone ? (
                <Button title={`Take over — ring me (${prettyPhone(settings.ownerPhone)})`} icon="hand-left" variant="success" loading={joining} onPress={join} />
              ) : null}
              <Button title="Hang up" icon="call" variant="danger" loading={ending} onPress={hang} />
            </>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}
