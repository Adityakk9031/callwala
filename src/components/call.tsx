import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { C, GRAD, OUTCOME_META, PHASE_META, R, S, T } from '@/lib/theme';
import { clock } from '@/lib/format';
import type { CallPhase, Outcome, TranscriptLine } from '@/lib/speko/types';
import { tap, type IconName } from './ui';

const native = Platform.OS !== 'web';

/** Animated orb with expanding rings — the "heartbeat" of the live call screen. */
export function PulseOrb({ phase, initial }: { phase: CallPhase; initial: string }) {
  const rings = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current];
  const breathe = useRef(new Animated.Value(0)).current;
  const active = phase !== 'ended' && phase !== 'failed';
  const color = PHASE_META[phase].color;

  useEffect(() => {
    if (!active) { rings.forEach((r) => r.stopAnimation()); breathe.stopAnimation(); return; }
    const speed = phase === 'in_call' ? 2600 : phase === 'transferring' ? 1500 : 1900;
    const loops = rings.map((r, i) =>
      Animated.loop(Animated.sequence([
        Animated.delay((i * speed) / 3),
        Animated.timing(r, { toValue: 1, duration: speed, easing: Easing.out(Easing.quad), useNativeDriver: native }),
        Animated.timing(r, { toValue: 0, duration: 0, useNativeDriver: native }),
      ])),
    );
    const b = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      Animated.timing(breathe, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
    ]));
    loops.forEach((l) => l.start()); b.start();
    return () => { loops.forEach((l) => l.stop()); b.stop(); };
  }, [phase, active]);

  const size = 150;
  return (
    <View style={{ width: 280, height: 280, alignItems: 'center', justifyContent: 'center' }}>
      {rings.map((r, i) => (
        <Animated.View key={i} pointerEvents="none" style={{
          position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color,
          opacity: r.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.55, 0] }),
          transform: [{ scale: r.interpolate({ inputRange: [0, 1], outputRange: [1, 1.85] }) }],
        }} />
      ))}
      <Animated.View style={{ transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, active ? 1.04 : 1] }) }] }}>
        <LinearGradient colors={active ? GRAD.brand : ['#2A3042', '#1A1F2C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', shadowColor: color, shadowOpacity: 0.6, shadowRadius: 40, elevation: 12 }}>
          <View style={{ width: size - 10, height: size - 10, borderRadius: (size - 10) / 2, backgroundColor: 'rgba(7,8,12,0.55)', alignItems: 'center', justifyContent: 'center' }}>
            {phase === 'transferring'
              ? <Ionicons name="swap-horizontal" size={52} color="#fff" />
              : <Text style={{ color: '#fff', fontSize: 52, fontWeight: '800' }}>{initial}</Text>}
          </View>
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

/** Chat-style transcript. New lines fade/slide in. */
export function Transcript({ lines, live }: { lines: TranscriptLine[]; live?: boolean }) {
  if (!lines.length) {
    return <Text style={[T.small, { textAlign: 'center', paddingVertical: S.lg }]}>{live ? 'Transcript will appear here as they talk…' : 'No transcript available.'}</Text>;
  }
  return (
    <View style={{ gap: 10 }}>
      {lines.map((l, i) => <Bubble key={i + l.text.slice(0, 12)} line={l} animate={!!live && i === lines.length - 1} />)}
    </View>
  );
}

function Bubble({ line, animate }: { line: TranscriptLine; animate: boolean }) {
  const a = useRef(new Animated.Value(animate ? 0 : 1)).current;
  useEffect(() => { if (animate) Animated.timing(a, { toValue: 1, duration: 320, useNativeDriver: native }).start(); }, []);
  const style = { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] };
  if (line.role === 'system') {
    return (
      <Animated.View style={[style, { alignItems: 'center' }]}>
        <View style={st.sys}><Ionicons name="swap-horizontal" size={13} color={C.warn} /><Text style={{ color: C.warn, fontSize: 12.5, fontWeight: '600', flexShrink: 1 }}>{line.text}</Text></View>
      </Animated.View>
    );
  }
  const me = line.role === 'agent';
  return (
    <Animated.View style={[style, { alignItems: me ? 'flex-end' : 'flex-start' }]}>
      <Text style={[T.label, { fontSize: 10.5, marginBottom: 4, color: me ? C.accent : C.accent2 }]}>
        {me ? 'Callwala' : 'Them'}{line.atSec != null ? `  ·  ${clock(line.atSec)}` : ''}
      </Text>
      <View style={[st.bubble, me ? st.me : st.them]}>
        <Text style={{ color: C.text, fontSize: 15, lineHeight: 21 }}>{line.text}</Text>
      </View>
    </Animated.View>
  );
}

export function OutcomeBadge({ outcome, big }: { outcome?: Outcome; big?: boolean }) {
  if (!outcome) return null;
  const m = OUTCOME_META[outcome];
  if (!big) {
    return (
      <View style={[st.badge, { backgroundColor: m.color + '1A', borderColor: m.color + '55' }]}>
        <Ionicons name={m.icon as IconName} size={13} color={m.color} />
        <Text style={{ color: m.color, fontSize: 12, fontWeight: '800' }}>{m.label}</Text>
      </View>
    );
  }
  return (
    <LinearGradient colors={m.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.bigBadge}>
      <Ionicons name={m.icon as IconName} size={22} color="#0B0D12" />
      <Text style={{ color: '#0B0D12', fontSize: 18, fontWeight: '900', letterSpacing: 0.2 }}>{m.label}</Text>
    </LinearGradient>
  );
}

/** Plays the call recording. Asks for a fresh signed URL each time (Speko links expire in minutes). */
export function RecordingPlayer({ getUrl, durationHint, onSave, saving }: { getUrl: () => Promise<string | null>; durationHint?: number; onSave: () => void; saving?: boolean }) {
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [width, setWidth] = useState(1);

  async function toggle() {
    tap();
    if (status.playing) return player.pause();
    if (!loaded) {
      setLoading(true);
      try {
        const url = await getUrl();
        if (!url) { setUnavailable(true); return; }
        player.replace(url);
        setLoaded(true);
      } catch (e: any) {
        Alert.alert('Recording', e?.message ?? 'Could not load the recording.');
        return;
      } finally { setLoading(false); }
    }
    player.play();
  }

  const dur = status.duration || durationHint || 0;
  const pos = status.currentTime || 0;
  const pct = dur ? Math.min(1, pos / dur) : 0;
  const bars = 42;

  return (
    <View style={{ gap: S.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <Pressable onPress={toggle} disabled={unavailable} style={{ opacity: unavailable ? 0.4 : 1 }} accessibilityLabel={status.playing ? 'Pause recording' : 'Play recording'}>
          <LinearGradient colors={GRAD.brand} style={st.play}>
            {loading ? <ActivityIndicator color="#fff" /> : <Ionicons name={status.playing ? 'pause' : 'play'} size={22} color="#fff" style={{ marginLeft: status.playing ? 0 : 3 }} />}
          </LinearGradient>
        </Pressable>
        <Pressable style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onPress={(e) => { if (loaded && dur) player.seekTo((e.nativeEvent.locationX / width) * dur); }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', height: 36, gap: 2 }}>
            {Array.from({ length: bars }).map((_, i) => {
              const h = 8 + Math.abs(Math.sin(i * 1.7) * 18 + Math.cos(i * 0.6) * 8);
              return <View key={i} style={{ flex: 1, height: h, borderRadius: 2, backgroundColor: i / bars <= pct ? C.accent2 : C.borderStrong }} />;
            })}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={[T.small, { fontVariant: ['tabular-nums'] }]}>{clock(pos)}</Text>
            <Text style={[T.small, { fontVariant: ['tabular-nums'] }]}>{clock(dur)}</Text>
          </View>
        </Pressable>
      </View>
      {unavailable ? <Text style={T.small}>Recording isn't available for this call (yet). Pull to refresh in History and try again.</Text> : null}
      <Pressable onPress={onSave} disabled={saving} style={({ pressed }) => [st.save, pressed && { backgroundColor: C.surface2 }]}>
        {saving ? <ActivityIndicator color={C.text} size="small" /> : <Ionicons name="download-outline" size={18} color={C.text} />}
        <Text style={{ color: C.text, fontWeight: '700' }}>Save recording</Text>
        <Text style={[T.small, { marginLeft: 'auto' }]}>kept by Speko 30 days</Text>
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  bubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  me: { backgroundColor: 'rgba(239,43,45,0.18)', borderWidth: 1, borderColor: 'rgba(239,43,45,0.35)', borderTopRightRadius: 6 },
  them: { backgroundColor: C.surface2, borderWidth: 1, borderColor: C.border, borderTopLeftRadius: 6 },
  sys: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: R.pill, backgroundColor: 'rgba(251,191,36,0.10)', borderWidth: 1, borderColor: 'rgba(251,191,36,0.3)', maxWidth: '92%' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: R.pill, borderWidth: 1 },
  bigBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 10, borderRadius: R.pill, alignSelf: 'flex-start' },
  play: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  save: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.bgElev },
});
