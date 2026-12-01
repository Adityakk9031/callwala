export const C = {
  bg: '#000000',
  bgElev: '#0B0B0D',
  surface: '#141416',
  surface2: '#1D1D21',
  border: '#2A2A2F',
  borderStrong: '#3A3A40',
  text: '#F3F5FA',
  textDim: '#C4C4CC',
  muted: '#8A8A94',
  faint: '#55555E',
  accent: '#EF2B2D',
  accent2: '#FF6B6B',
  success: '#34D399',
  warn: '#FBBF24',
  danger: '#F87171',
  info: '#60A5FA',
} as const;

export const GRAD = {
  brand: ['#FF4545', '#E11D2E', '#8E0B12'] as const,
  brandSoft: ['rgba(239,43,45,0.22)', 'rgba(255,107,107,0.10)'] as const,
  danger: ['#F87171', '#E11D48'] as const,
  success: ['#34D399', '#059669'] as const,
  warn: ['#FBBF24', '#F59E0B'] as const,
  info: ['#60A5FA', '#3B82F6'] as const,
  card: ['#18181B', '#0E0E10'] as const,
};

export const R = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const T = {
  display: { fontSize: 34, fontWeight: '800' as const, letterSpacing: -0.8, color: C.text },
  h1: { fontSize: 26, fontWeight: '800' as const, letterSpacing: -0.5, color: C.text },
  h2: { fontSize: 19, fontWeight: '700' as const, letterSpacing: -0.2, color: C.text },
  h3: { fontSize: 15, fontWeight: '700' as const, color: C.text },
  body: { fontSize: 15, lineHeight: 22, color: C.textDim },
  small: { fontSize: 13, lineHeight: 18, color: C.muted },
  label: { fontSize: 12, fontWeight: '700' as const, letterSpacing: 0.8, textTransform: 'uppercase' as const, color: C.muted },
  mono: { fontSize: 14, fontVariant: ['tabular-nums'] as ('tabular-nums')[], color: C.text },
};

export const OUTCOME_META = {
  done: { label: 'Done', icon: 'checkmark-circle', color: C.success, grad: GRAD.success },
  not_done: { label: 'Not done', icon: 'close-circle', color: C.danger, grad: GRAD.danger },
  needs_you: { label: 'Needs you', icon: 'hand-left', color: C.warn, grad: GRAD.warn },
  language_mismatch: { label: 'Language mismatch', icon: 'language', color: C.info, grad: GRAD.info },
} as const;

export const PHASE_META = {
  dialing: { label: 'Dialing', color: C.info },
  ringing: { label: 'Ringing', color: C.accent2 },
  in_call: { label: 'In call', color: C.success },
  transferring: { label: 'Connecting you', color: C.warn },
  ended: { label: 'Ended', color: C.muted },
  failed: { label: 'Failed', color: C.danger },
} as const;
