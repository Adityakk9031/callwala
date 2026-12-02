// Builds the report for a finished task: outcome label, one-line result, booking details, key facts,
// a timeline of every call, and concrete next steps for you. Speko's LLM writes it (same key);
// a rule-based version is used in mock mode or if the LLM is unavailable.
import { getCall } from './history';
import type { Settings } from './settings';
import type { CallRecord } from './speko/types';
import { clock, prettyPhone } from './format';
import { newId, type Disposition, type NextStep, type TaskRecord, type TaskReport, type TimelineItem } from './tasks';

const ROUTER = 'https://router.speko.dev/v1/chat/completions';
const MODEL = 'baseten/deepseek-ai/DeepSeek-V4.1-Flash';
const DISPOSITIONS: Disposition[] = ['booked', 'info_collected', 'needs_you', 'callback_promised', 'no_answer', 'refused', 'language_mismatch', 'failed', 'cancelled'];

interface CallBundle { name: string; phone: string; state: string; call?: CallRecord }

async function bundles(t: TaskRecord): Promise<CallBundle[]> {
  const out: CallBundle[] = [];
  for (const c of t.candidates) {
    if (!c.callId && c.state !== 'failed') continue;
    out.push({ name: c.name, phone: c.phone, state: c.state, call: c.callId ? await getCall(c.callId) : undefined });
  }
  return out;
}

function timelineFor(t: TaskRecord, calls: CallBundle[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  if (t.utterance) items.push({ at: t.createdAt, text: `You asked: “${t.utterance}”`, tone: 'info' });
  for (const b of calls) {
    const c = b.call;
    const at = c?.createdAt ?? t.createdAt;
    items.push({ at, text: `Called ${b.name} (${prettyPhone(b.phone)})`, callId: c?.id, tone: 'info' });
    if (!c) { items.push({ at, text: 'The call could not be placed', tone: 'bad' }); continue; }
    if (!c.answeredAt) { items.push({ at: c.endedAt ?? at, text: 'No answer', callId: c.id, tone: 'bad' }); continue; }
    items.push({ at: c.answeredAt, text: 'They picked up', callId: c.id, tone: 'good' });
    if (c.transfer) {
      const tAt = c.answeredAt + (c.transfer.atSec ?? 0) * 1000;
      items.push({ at: tAt, text: `Tried to connect you (${c.ownerName})`, callId: c.id, tone: 'warn' });
      items.push({
        at: tAt + 1000,
        text: c.transfer.status === 'completed' ? 'You joined the call' : `You were not connected${c.transfer.failureCause ? ` (${c.transfer.failureCause})` : ''}`,
        callId: c.id, tone: c.transfer.status === 'completed' ? 'good' : 'bad',
      });
    }
    const dur = c.durationSec ? ` after ${clock(c.durationSec)}` : '';
    const label = b.state === 'done' ? 'Confirmed' : b.state === 'needs_you' ? 'They need you' : b.state === 'hung_up' ? 'They hung up' : b.state === 'language_mismatch' ? 'Different language' : 'Not done';
    items.push({ at: c.endedAt ?? c.answeredAt, text: `Call ended${dur} — ${label}`, callId: c.id, tone: b.state === 'done' ? 'good' : b.state === 'needs_you' ? 'warn' : 'bad' });
  }
  return items.sort((a, b) => a.at - b.at);
}

/** Rule-based report: used in mock mode and as a fallback. */
function localReport(t: TaskRecord, calls: CallBundle[]): Omit<TaskReport, 'timeline' | 'createdAt' | 'v'> {
  const done = calls.find((b) => b.state === 'done');
  const needs = calls.find((b) => b.state === 'needs_you');
  const missed = calls.find((b) => b.call?.transfer && b.call.transfer.status !== 'completed');
  const answered = calls.some((b) => b.call?.answeredAt);
  const steps: NextStep[] = [];
  const h = !!t.replyHindi;
  const L = (en: string, hi: string) => (h ? hi : en);
  let disposition: Disposition;
  let headline: string;
  let booking: TaskReport['booking'];
  if (t.status === 'cancelled') { disposition = 'cancelled'; headline = L('You stopped this task.', 'आपने यह काम रोक दिया।'); }
  else if (done && t.mode === 'book') {
    disposition = 'booked';
    headline = L(`Booked with ${done.name}.`, `${done.name} पर बुकिंग हो गई।`);
    booking = {
      place: done.name, phone: done.phone, whenAt: t.appointmentAt, details: done.call?.summary,
      when: t.appointmentAt ? new Date(t.appointmentAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : undefined,
    };
    if (t.appointmentAt) steps.push({ id: newId('s'), text: L(`Be at ${done.name} on time`, `समय पर ${done.name} पहुँचिए`), kind: 'visit', priority: 'normal', dueAt: t.appointmentAt, phone: done.phone, name: done.name, done: false });
  } else if (t.mode === 'ask' && (done || needs)) {
    disposition = 'info_collected';
    headline = calls.filter((b) => b.call?.summary).map((b) => `${b.name}: ${b.call!.summary}`).join(' ') || L('Answers collected.', 'जवाब मिल गए।');
    steps.push({ id: newId('s'), text: L('Compare the answers and pick one', 'जवाबों की तुलना करके एक चुनिए'), kind: 'decide', priority: 'normal', done: false });
  } else if (missed || needs) {
    const b = (missed ?? needs)!;
    disposition = missed ? 'callback_promised' : 'needs_you';
    headline = b.call?.questionForUser
      ? L(`${b.name} needs you: ${b.call.questionForUser}`, `${b.name} को आपसे पूछना है: ${b.call.questionForUser}`)
      : L(`${b.name} needs to talk to you.`, `${b.name} आपसे बात करना चाहते हैं।`);
    steps.push({ id: newId('s'), text: L(`Call ${b.name} back`, `${b.name} को वापस कॉल कीजिए`) + (b.call?.questionForUser ? ` — ${b.call.questionForUser}` : ''), kind: 'call_back', priority: 'high', dueAt: Date.now() + 60 * 60_000, phone: b.phone, name: b.name, done: false });
  } else if (!answered) {
    disposition = 'no_answer';
    headline = L(`Nobody answered (${calls.length} tried).`, `किसी ने फ़ोन नहीं उठाया (${calls.length} जगह कोशिश की)।`);
    steps.push({ id: newId('s'), text: L('Try again later or pick another place', 'बाद में फिर कोशिश कीजिए या कोई और जगह चुनिए'), kind: 'other', priority: 'normal', done: false });
  } else if (calls.some((b) => b.state === 'language_mismatch')) {
    disposition = 'language_mismatch'; headline = L('They spoke a different language.', 'उन्होंने दूसरी भाषा में बात की।');
  } else {
    disposition = 'refused'; headline = L(`Tried ${calls.length} place${calls.length > 1 ? 's' : ''}; none could do it.`, `${calls.length} जगह कोशिश की; कोई नहीं कर पाया।`);
  }
  const keyFacts = calls.flatMap((b) => b.call?.facts ?? []).slice(0, 10);
  return { disposition, headline, booking, keyFacts, nextSteps: steps, generatedBy: 'local' };
}

/** Ask Speko's LLM to write the report from the real calls (summaries, facts, transfer info, transcript). */
async function llmReport(t: TaskRecord, calls: CallBundle[], s: Settings, fallback: ReturnType<typeof localReport>) {
  const now = new Date().toISOString();
  const callText = calls.map((b, i) => {
    const c = b.call;
    const tx = (c?.transcript ?? []).map((l) => `${l.role === 'agent' ? 'AGENT' : l.role === 'them' ? 'THEM' : 'SYSTEM'}: ${l.text}`).join('\n').slice(-2500);
    return `CALL ${i + 1} — ${b.name} ${b.phone}\nresult: ${b.state}; answered: ${!!c?.answeredAt}; duration: ${c?.durationSec ?? 0}s\n` +
      `transfer to owner: ${c?.transfer ? `${c.transfer.status}${c.transfer.failureCause ? ' (' + c.transfer.failureCause + ')' : ''}` : 'none'}\n` +
      `summary: ${c?.summary ?? '-'}\nfacts: ${(c?.facts ?? []).join('; ') || '-'}\nquestion for owner: ${c?.questionForUser ?? '-'}\ntranscript:\n${tx || '-'}` +
      (c?.heardText ? `\nfull recording (includes the part where the owner was connected; trust it over the transcript): ${c.heardText.slice(-2500)}` : '');
  }).join('\n\n');
  const sys = `You write the final report of a phone task an AI assistant did for ${s.ownerName || 'the owner'}. Be factual: use only what the calls show. Return ONLY minified JSON:
{"disposition": one of ${DISPOSITIONS.join('|')},
 "headline": one short sentence with the result (who, what, when, price if known),
 "booking": null or {"place","phone","address","when" (human text),"whenAt" (ISO with offset or null),"price","reference","details"} — only if something was actually booked/confirmed,
 "keyFacts": up to 8 short strings (prices, times, names, reference numbers, what they asked),
 "nextSteps": up to 4 items {"text": one sentence telling the OWNER exactly what to do, "kind": call_back|decide|visit|pay|confirm|other, "priority": high|normal, "dueAt": ISO or null, "phone": number to call or null, "name": who or null}.
Rules: if a transfer to the owner was not completed or the agent promised a call back, add a HIGH priority call_back step with the business's phone and what they wanted. If something was booked, add a visit step at the booked time. ${t.replyHindi ? "Write headline, keyFacts, nextSteps text and timeline in simple Hindi (Devanagari script); keep names, numbers, times and prices as they are." : "Write in English."} Now: ${now}.`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 40000);
  const res = await fetch(ROUTER, {
    signal: ctrl.signal,
    method: 'POST',
    headers: { Authorization: `Bearer ${s.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, reasoning_effort: 'none', temperature: 0.1,
      messages: [{ role: 'system', content: sys }, { role: 'user', content: `TASK: ${t.goal}\nMODE: ${t.mode}\n\n${callText}` }],
    }),
  });
  clearTimeout(timer);
  if (!res.ok) throw new Error(`report LLM ${res.status}`);
  const body: any = await res.json();
  const raw = JSON.parse(String(body?.choices?.[0]?.message?.content ?? '').match(/\{[\s\S]*\}/)?.[0] ?? '{}');
  const ts = (v: any) => { const n = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : undefined; };
  const disposition: Disposition = DISPOSITIONS.includes(raw.disposition) ? raw.disposition : fallback.disposition;
  const nextSteps: NextStep[] = (Array.isArray(raw.nextSteps) ? raw.nextSteps : []).slice(0, 4).map((n: any) => ({
    id: newId('s'),
    text: String(n?.text ?? '').trim(),
    kind: ['call_back', 'decide', 'visit', 'pay', 'confirm', 'other'].includes(n?.kind) ? n.kind : 'other',
    priority: n?.priority === 'high' ? 'high' : 'normal',
    dueAt: ts(n?.dueAt),
    phone: typeof n?.phone === 'string' && n.phone.trim() ? n.phone.trim() : undefined,
    name: typeof n?.name === 'string' ? n.name : undefined,
    done: false,
  })).filter((n: NextStep) => n.text);
  const b = raw.booking && typeof raw.booking === 'object' && raw.booking.place ? {
    place: String(raw.booking.place), phone: raw.booking.phone || undefined, address: raw.booking.address || undefined,
    when: raw.booking.when || undefined, whenAt: ts(raw.booking.whenAt), price: raw.booking.price || undefined,
    reference: raw.booking.reference || undefined, details: raw.booking.details || undefined,
  } : undefined;
  return {
    disposition,
    headline: String(raw.headline ?? '').trim() || fallback.headline,
    booking: b ?? fallback.booking,
    keyFacts: Array.isArray(raw.keyFacts) ? raw.keyFacts.map(String).slice(0, 8) : fallback.keyFacts,
    nextSteps: nextSteps.length ? nextSteps : fallback.nextSteps,
    generatedBy: 'llm' as const,
  };
}

export async function buildReport(t: TaskRecord, s: Settings): Promise<TaskReport> {
  const calls = await bundles(t);
  const base = localReport(t, calls);
  let body = base;
  if (!t.mock && s.apiKey && calls.some((b) => b.call?.answeredAt)) {
    try { body = await llmReport(t, calls, s, base); } catch { /* keep the rule-based report */ }
  }
  return { v: 1, ...body, timeline: timelineFor(t, calls), createdAt: Date.now() };
}

export const DISPOSITION_META: Record<Disposition, { label: string; tone: 'good' | 'warn' | 'bad' | 'info' }> = {
  booked: { label: 'Booked', tone: 'good' },
  info_collected: { label: 'Answers collected', tone: 'good' },
  needs_you: { label: 'Needs you', tone: 'warn' },
  callback_promised: { label: 'Call them back', tone: 'warn' },
  no_answer: { label: 'No answer', tone: 'bad' },
  refused: { label: 'Not possible', tone: 'bad' },
  language_mismatch: { label: 'Other language', tone: 'info' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'info' },
};

/** Plain-text version for sharing (WhatsApp etc.). */
export function reportText(t: TaskRecord): string {
  const r = t.report;
  if (!r) return `${t.title}\n${t.summary ?? ''}`;
  const lines = [`📞 Callwala · ${t.title}`, `${DISPOSITION_META[r.disposition].label}: ${r.headline}`];
  if (r.booking) {
    const b = r.booking;
    lines.push('', `📍 ${b.place}${b.address ? ', ' + b.address : ''}`, ...(b.when ? [`🕐 ${b.when}`] : []), ...(b.price ? [`💰 ${b.price}`] : []), ...(b.reference ? [`🔖 Ref: ${b.reference}`] : []), ...(b.phone ? [`☎️ ${b.phone}`] : []));
  }
  if (r.keyFacts.length) lines.push('', 'Key facts:', ...r.keyFacts.map((f) => `• ${f}`));
  const open = r.nextSteps.filter((n) => !n.done);
  if (open.length) lines.push('', 'Next steps:', ...open.map((n) => `☐ ${n.text}`));
  return lines.join('\n');
}
