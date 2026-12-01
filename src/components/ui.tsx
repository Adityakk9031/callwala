import { useRef, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput,
  View, type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { C, GRAD, R, S, T } from '@/lib/theme';

export type IconName = keyof typeof Ionicons.glyphMap;

export const tap = (style: 'light' | 'medium' | 'heavy' = 'light') => {
  if (Platform.OS === 'web') return;
  const map = { light: Haptics.ImpactFeedbackStyle.Light, medium: Haptics.ImpactFeedbackStyle.Medium, heavy: Haptics.ImpactFeedbackStyle.Heavy };
  void Haptics.impactAsync(map[style]).catch(() => {});
};

/** Full-screen dark background with a soft brand glow at the top. */
export function Screen({
  children, scroll = true, edges = ['top'], contentStyle, refreshControl,
}: {
  children: ReactNode; scroll?: boolean; edges?: Edge[]; contentStyle?: StyleProp<ViewStyle>; refreshControl?: any;
}) {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <LinearGradient
        colors={['rgba(239,43,45,0.16)', 'rgba(255,107,107,0.04)', 'transparent']}
        start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }}
        style={StyleSheet.absoluteFill} pointerEvents="none"
      />
      <SafeAreaView edges={edges} style={{ flex: 1 }}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={[{ padding: S.lg, paddingBottom: 120, gap: S.lg }, contentStyle]}
            keyboardShouldPersistTaps="handled" refreshControl={refreshControl} showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1, padding: S.lg }, contentStyle]}>{children}</View>
        )}
      </SafeAreaView>
    </View>
  );
}

export function Header({ title, subtitle, right, onBack }: { title: string; subtitle?: string; right?: ReactNode; onBack?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: S.sm, gap: 10 }}>
      {onBack ? (
        <Pressable onPress={onBack} hitSlop={12} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={28} color={C.text} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={T.h1}>{title}</Text>
        {subtitle ? <Text style={[T.small, { marginTop: 4 }]}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Card({ children, style, glow }: { children: ReactNode; style?: StyleProp<ViewStyle>; glow?: boolean }) {
  return (
    <View style={[styles.card, glow && styles.cardGlow, style]}>
      <LinearGradient colors={GRAD.card} style={[StyleSheet.absoluteFill, { borderRadius: R.lg }]} pointerEvents="none" />
      {children}
    </View>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: S.sm }}>
      <Text style={T.label}>{children}</Text>
      {right}
    </View>
  );
}

function usePressScale() {
  const v = useRef(new Animated.Value(1)).current;
  const to = (n: number) => Animated.spring(v, { toValue: n, useNativeDriver: Platform.OS !== 'web', speed: 40, bounciness: 6 }).start();
  return { style: { transform: [{ scale: v }] }, onPressIn: () => to(0.97), onPressOut: () => to(1) };
}

export function Button({
  title, onPress, icon, variant = 'primary', loading, disabled, style, size = 'lg',
}: {
  title: string; onPress?: () => void; icon?: IconName; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; size?: 'md' | 'lg';
}) {
  const scale = usePressScale();
  const h = size === 'lg' ? 56 : 44;
  const isGrad = variant === 'primary' || variant === 'danger' || variant === 'success';
  const grad = variant === 'danger' ? GRAD.danger : variant === 'success' ? GRAD.success : GRAD.brand;
  const fg = isGrad ? '#fff' : variant === 'ghost' ? C.textDim : C.text;
  const inner = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: h, paddingHorizontal: S.lg }}>
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={size === 'lg' ? 20 : 17} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: size === 'lg' ? 16 : 14, fontWeight: '700', letterSpacing: 0.2 }}>{title}</Text>
    </View>
  );
  return (
    <Animated.View style={[scale.style, { opacity: disabled ? 0.45 : 1 }, style]}>
      <Pressable
        onPress={() => { if (disabled || loading) return; tap('medium'); onPress?.(); }}
        onPressIn={scale.onPressIn} onPressOut={scale.onPressOut} disabled={disabled || loading}
        accessibilityRole="button" accessibilityLabel={title}
        style={[{ borderRadius: R.md, overflow: 'hidden' },
          variant === 'secondary' && { backgroundColor: C.surface2, borderWidth: 1, borderColor: C.border },
          variant === 'ghost' && { backgroundColor: 'transparent' }]}
      >
        {isGrad ? <LinearGradient colors={grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>{inner}</LinearGradient> : inner}
      </Pressable>
    </Animated.View>
  );
}

export function IconButton({ icon, onPress, color = C.textDim, size = 20, label }: { icon: IconName; onPress: () => void; color?: string; size?: number; label: string }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} accessibilityLabel={label} hitSlop={10}
      style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: C.surface2 }]}>
      <Ionicons name={icon} size={size} color={color} />
    </Pressable>
  );
}

export function Field({ label, hint, error, icon, right, style, multiline, ...props }: TextInputProps & { label: string; hint?: string; error?: string; icon?: IconName; right?: ReactNode }) {
  {
    return (
      <View style={{ gap: 6 }}>
        <Text style={T.label}>{label}</Text>
        <View style={[styles.input, multiline && { minHeight: 96, alignItems: 'flex-start', paddingTop: 14 }, !!error && { borderColor: C.danger }]}>
          {icon ? <Ionicons name={icon} size={18} color={C.muted} style={{ marginRight: 10, marginTop: multiline ? 2 : 0 }} /> : null}
          <TextInput
            placeholderTextColor={C.faint} selectionColor={C.accent} multiline={multiline}
            style={[{ flex: 1, color: C.text, fontSize: 16, paddingVertical: Platform.OS === 'web' ? 14 : 12, textAlignVertical: multiline ? 'top' : 'center' }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as any), style]}
            {...props}
          />
          {right}
        </View>
        {error ? <Text style={[T.small, { color: C.danger }]}>{error}</Text> : hint ? <Text style={T.small}>{hint}</Text> : null}
      </View>
    );
  }
}

export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string; sub?: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => { tap(); onChange(o.value); }}
            style={[styles.seg, on && styles.segOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            {on ? <LinearGradient colors={GRAD.brandSoft} style={[StyleSheet.absoluteFill, { borderRadius: R.md }]} /> : null}
            <Text style={{ color: on ? C.text : C.textDim, fontWeight: '700', fontSize: 14 }}>{o.label}</Text>
            {o.sub ? <Text style={{ color: on ? C.accent2 : C.muted, fontSize: 12, marginTop: 2 }}>{o.sub}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Pill({ label, color = C.muted, icon, solid }: { label: string; color?: string; icon?: IconName; solid?: boolean }) {
  return (
    <View style={[styles.pill, { borderColor: color + '55', backgroundColor: solid ? color : color + '1A' }]}>
      {icon ? <Ionicons name={icon} size={12} color={solid ? '#0B0D12' : color} /> : <View style={[styles.dot, { backgroundColor: color }]} />}
      <Text style={{ color: solid ? '#0B0D12' : color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function ToggleRow({ title, subtitle, value, onChange, icon }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; icon?: IconName }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      {icon ? <View style={styles.rowIcon}><Ionicons name={icon} size={18} color={C.accent} /></View> : null}
      <View style={{ flex: 1 }}>
        <Text style={T.h3}>{title}</Text>
        {subtitle ? <Text style={[T.small, { marginTop: 2 }]}>{subtitle}</Text> : null}
      </View>
      <Switch value={value} onValueChange={(v) => { tap(); onChange(v); }}
        trackColor={{ false: C.border, true: C.accent }} thumbColor="#fff" ios_backgroundColor={C.border} />
    </View>
  );
}

export function InfoRow({ icon, label, value, color }: { icon: IconName; label: string; value: ReactNode; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: S.md, paddingVertical: 10 }}>
      <View style={styles.rowIcon}><Ionicons name={icon} size={17} color={color ?? C.accent} /></View>
      <View style={{ flex: 1 }}>
        <Text style={T.label}>{label}</Text>
        {typeof value === 'string' ? <Text style={[T.body, { color: C.text, marginTop: 3 }]}>{value}</Text> : value}
      </View>
    </View>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.border, marginVertical: 2 }} />;
}

export function Banner({ tone = 'info', icon, title, children }: { tone?: 'info' | 'warn' | 'danger' | 'success'; icon?: IconName; title: string; children?: ReactNode }) {
  const color = { info: C.info, warn: C.warn, danger: C.danger, success: C.success }[tone];
  return (
    <View style={[styles.banner, { borderColor: color + '44', backgroundColor: color + '12' }]}>
      <Ionicons name={icon ?? (tone === 'danger' ? 'alert-circle' : tone === 'warn' ? 'warning' : 'information-circle')} size={20} color={color} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color, fontWeight: '700', fontSize: 14 }}>{title}</Text>
        {children ? (typeof children === 'string' ? <Text style={[T.small, { color: C.textDim }]}>{children}</Text> : children) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: R.lg, padding: S.lg, borderWidth: 1, borderColor: C.border, overflow: 'hidden', backgroundColor: C.surface },
  cardGlow: { borderColor: 'rgba(239,43,45,0.35)', shadowColor: C.accent, shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  input: { flexDirection: 'row', alignItems: 'center', borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.bgElev, paddingHorizontal: 14 },
  seg: { flexGrow: 1, flexBasis: '45%', paddingVertical: 12, paddingHorizontal: 14, borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.bgElev, overflow: 'hidden' },
  segOn: { borderColor: C.accent },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: R.pill, borderWidth: 1, alignSelf: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(239,43,45,0.12)', alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: R.md, borderWidth: 1, alignItems: 'flex-start' },
});
