export function clock(sec: number | undefined) {
  if (sec == null || !Number.isFinite(sec)) return '0:00';
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function relTime(ms: number, now = Date.now()) {
  const d = Math.round((now - ms) / 1000);
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  const days = Math.floor(d / 86400);
  if (days < 7) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

/** Normalise user input to E.164. Bare 10-digit Indian mobiles get +91. */
export function toE164(input: string): string {
  let s = input.replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^0?[6-9]\d{9}$/.test(s)) s = '+91' + s.slice(-10);
  if (/^91[6-9]\d{9}$/.test(s)) s = '+' + s;
  return s;
}

export const isE164 = (n: string) => /^\+[1-9]\d{6,14}$/.test(n);

export function prettyPhone(e164: string) {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  if (m) return `+91 ${m[1]} ${m[2]}`;
  return e164.replace(/^(\+\d{1,3})(\d+)$/, '$1 $2');
}

export function maskPhone(e164: string) {
  return prettyPhone(e164).replace(/\d(?=[\d ]{4})/g, (d, i) => (i < 4 ? d : '•'));
}
