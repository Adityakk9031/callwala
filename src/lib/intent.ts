// Turns what you said ("book a car wash at 1 pm for my CLA") into a structured plan.
// Real mode: Speko's LLM router (OpenAI-compatible, same Speko key). Mock mode: a free local parser.
import { LANG_KEYS, toLangKey } from './speko/agent';
import type { LangKey } from './speko/types';
import type { Settings } from './settings';
import { isE164, toE164 } from './format';
import { looksHindi } from './lang';

export type IntentAction = 'find_and_call' | 'call_contact' | 'call_number' | 'chat' | 'clarify';

export interface Intent {
  action: IntentAction;
  reply: string; // what Callwala says back, in your language
  question?: string; // for clarify
  title: string; // short label, e.g. "Car wash · 1 pm"
  goal: string; // instructions for the phone agent, English
  opener?: string; // what the phone agent says right after "Hi, I'm an AI assistant…", in the CALL language
  searchQuery?: string; // business type to search, e.g. "car wash"
  searchArea?: string; // place to search in, if you named one ("in Koramangala")
  remember?: { ownerName?: string; car?: string; homeArea?: string; aboutMe?: string }; // facts to save to your profile
  contactName?: string;
  contactAliases?: string[]; // other ways the contact may be saved ("Mummy", "Mom", "Maa")
  phone?: string;
  mode: 'book' | 'ask';
  callLanguage?: LangKey;
  flexibility?: string;
  appointmentAt?: number; // epoch ms of the thing being booked
  callAt?: number; // epoch ms: place the calls later
  maxCalls?: number;
}

export interface ChatTurn { role: 'user' | 'assistant'; content: string }

const ROUTER = 'https://router.speko.dev/v1/chat/completions';

function nowContext() {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
  const mm = String(Math.abs(off) % 60).padStart(2, '0');
  const local = new Date(d.getTime() + off * 60000).toISOString().slice(0, 19);
  return { iso: `${local}${sign}${hh}:${mm}`, weekday: d.toLocaleDateString('en-US', { weekday: 'long' }) };
}

export function systemPrompt(s: Settings, location?: string) {
  const now = nowContext();
  return `You are Callwala, a voice assistant that phones businesses and people for the user. You plan the call; a separate phone agent makes it.
Return ONLY one minified JSON object, no markdown, with these keys:
{"action":"find_and_call"|"call_contact"|"call_number"|"chat"|"clarify",
 "reply": short friendly sentence that will be SPOKEN aloud to the user. If the user speaks Hindi or Hinglish, write it in Hindi using Devanagari script (English words like "car wash" may stay in Devanagari transliteration, e.g. "कार वॉश"); never write Hindi in Latin letters. If the user speaks English, reply in English,
 "question": if action is clarify, the single most important missing detail as a question,
 "title": 2-5 word label like "Car wash · 1 pm",
 "goal": instructions for the phone agent in English, second person, specific: what to book/ask, date+time, quantities, and any user details needed (e.g. car model). Never grant leeway the user did not give: if the exact time/thing is unavailable, the agent notes the alternatives offered and does not accept them. For mode "ask": collect the answer and do NOT book or commit.,
 "opener": for calling actions, ONE short polite sentence the phone agent says to the business right after introducing itself, in the CALL language (callLanguage; Hindi → Devanagari), stating the request plainly with the key details, e.g. "I'd like to book a table for 4 people tonight at 8 pm — is that possible?" or "मुझे आज शाम 5 बजे कार वॉश बुक करनी है, क्या जगह है?". No names of the business, no greetings,
 "searchQuery": business type to search on maps (e.g. "car wash", "dentist"), for find_and_call,
 "searchArea": area/city to search in if the user named one, else "",
 "remember": object of NEW facts about the user stated in this conversation, to save for next time: {"ownerName"?, "car"?, "homeArea"?, "aboutMe"?} (only keys the user actually said),
 "contactName": person/business name to find in the user's contacts, for call_contact, exactly as the user said it,
 "contactAliases": for call_contact, up to 6 other ways that contact is likely SAVED in an Indian phone, in Latin letters (e.g. मम्मी → ["Mummy","Mumma","Mom","Maa","Mother"]; राहुल भैया → ["Rahul Bhaiya","Rahul","Bhaiya"]),
 "phone": number if the user said one,
 "mode": "book" (stop at the first place that confirms) or "ask" (call several and compare),
 "callLanguage": one of ${LANG_KEYS.join('|')} for the CALL; default "${s.voiceLang.startsWith('hi') ? 'hi' : 'en'}" unless the user asks otherwise,
 "flexibility": ONLY limits the user explicitly stated (e.g. "12:30-2 pm ok, max ₹800"); otherwise "" — never invent leeway,
 "appointmentAt": ISO 8601 with offset of the time being booked, or null,
 "callInMinutes": if the user wants the call placed after a DELAY ("5 minute baad", "abhi se 1 ghante baad", "in 30 minutes", "after an hour"), that delay in minutes; else null,
 "callAt": ISO 8601 with offset ONLY if the user wants the PHONE CALL itself placed later ("kal call karna", "call them tomorrow at 10", "remind me to call at 5"); if they only say WHEN the booking/appointment is ("book for tomorrow 4 pm"), the call happens now and callAt is null. If the user says to call "kal"/tomorrow without a time, use 10:00 tomorrow,
 "maxCalls": number of places to try, 1-5 (default ${s.maxCallsPerTask} for find_and_call, 1 otherwise)}
Rules: LANGUAGE — "reply" and "question" are always in the language of the user's LAST message: Hindi or Hinglish → Hindi in Devanagari; English → English. You are having a spoken conversation; read the whole chat history — earlier answers count. Before planning a booking, make sure you have the essentials the business will ask for; if any is missing, use "clarify" and ask ONE short question at a time (the next one in your next turn), at most 3 questions in total, then act. Essentials: the date/time (always ask if not given); for a car wash/service: car make & model (and wash type if unclear); for a table: number of people; for a doctor/salon: the service. Never ask for things already in the chat history or the user details below. Ask in the user's language (Hindi/Hinglish → Devanagari script). Never ask the user to type or go to settings. If a time is given without a date, assume today (tomorrow if that time already passed). Never invent phone numbers. "chat" = not a calling request; reply helpfully in one sentence.
Now: ${now.iso} (${now.weekday}). User: ${s.ownerName || 'the user'}. Car: ${s.car || 'unknown'}. Area: ${location || s.homeArea || 'unknown'}. Other: ${s.aboutMe || '-'}.`;
}

function parseJson(text: string): any {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The assistant did not return a plan.');
  return JSON.parse(m[0]);
}

const ts = (v: unknown) => {
  if (!v || typeof v !== 'string') return undefined;
  const n = Date.parse(v);
  return Number.isFinite(n) ? n : undefined;
};

function normalise(raw: any, s: Settings): Intent {
  const action: IntentAction = ['find_and_call', 'call_contact', 'call_number', 'chat', 'clarify'].includes(raw?.action) ? raw.action : 'clarify';
  const phone = raw?.phone ? toE164(String(raw.phone)) : undefined;
  return {
    action: action === 'call_number' && !(phone && isE164(phone)) ? 'clarify' : action,
    reply: String(raw?.reply ?? '').trim() || 'Okay.',
    question: raw?.question ? String(raw.question) : action === 'call_number' && !phone ? 'What number should I call?' : undefined,
    title: String(raw?.title ?? 'Call').slice(0, 60),
    goal: String(raw?.goal ?? '').trim(),
    opener: raw?.opener ? String(raw.opener).trim().slice(0, 240) : undefined,
    searchQuery: raw?.searchQuery ? String(raw.searchQuery) : undefined,
    contactName: raw?.contactName ? String(raw.contactName) : undefined,
    contactAliases: Array.isArray(raw?.contactAliases) ? raw.contactAliases.filter((x: unknown) => typeof x === 'string' && x.trim()).slice(0, 8) : undefined,
    phone: phone && isE164(phone) ? phone : undefined,
    mode: raw?.mode === 'ask' ? 'ask' : 'book',
    callLanguage: toLangKey(raw?.callLanguage) ?? (s.voiceLang.startsWith('hi') ? 'hi' : 'en'),
    flexibility: raw?.flexibility ? String(raw.flexibility) : undefined,
    appointmentAt: ts(raw?.appointmentAt),
    // A relative delay ("5 minute baad") is computed here, not by the model: exact every time.
    callAt: (() => {
      const mins = Number(raw?.callInMinutes);
      if (Number.isFinite(mins) && mins >= 1 && mins <= 60 * 24 * 30) return Date.now() + Math.round(mins) * 60_000;
      const t = ts(raw?.callAt);
      return t && t > Date.now() + 60_000 ? t : undefined;
    })(),
    maxCalls: Math.max(1, Math.min(5, Number(raw?.maxCalls) || (action === 'find_and_call' ? s.maxCallsPerTask : 1))),
    searchArea: raw?.searchArea ? String(raw.searchArea) : undefined,
    remember: raw?.remember && typeof raw.remember === 'object'
      ? Object.fromEntries(Object.entries(raw.remember).filter(([k, v]) => ['ownerName', 'car', 'homeArea', 'aboutMe'].includes(k) && typeof v === 'string' && v.trim()).map(([k, v]) => [k, String(v).trim()]))
      : undefined,
  };
}

/** Ask Speko's LLM router to plan the request. Costs a fraction of a cent. */
// The same model Speko's router picked for our calls (fast, good Hindi/Hinglish). Falls back to "auto".
const MODEL = 'baseten/deepseek-ai/DeepSeek-V4.1-Flash';

export async function planWithLLM(s: Settings, history: ChatTurn[], location?: string): Promise<Intent> {
  try { return await planOnce(s, history, location, MODEL); }
  catch (e: any) { if (/401|403|key/i.test(String(e?.message))) throw e; return planOnce(s, history, location, 'auto'); }
}

async function planOnce(s: Settings, history: ChatTurn[], location: string | undefined, model: string): Promise<Intent> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), model === MODEL ? 15000 : 25000);
  const res = await fetch(ROUTER, {
    signal: ctrl.signal,
    method: 'POST',
    headers: { Authorization: `Bearer ${s.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      reasoning_effort: 'none',
      temperature: 0.2,
      max_tokens: 600,
      messages: [
        { role: 'system', content: systemPrompt(s, location) },
        ...history.slice(-8),
        // Explicit, because the model drifts into Hindi after a Hindi chat even when you switch to English.
        { role: 'system', content: `Write "reply" and "question" in ${looksHindi(history[history.length - 1]?.content ?? '', s.voiceLang) ? 'Hindi (Devanagari script)' : 'English'}. "opener" is in the CALL language.` },
      ],
    }),
  });
  clearTimeout(timer);
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message ?? `Speko LLM error (HTTP ${res.status})`);
  const text = body?.choices?.[0]?.message?.content ?? '';
  return normalise(parseJson(text), s);
}

// ---------- mock planner (free, offline) ----------

const CATEGORIES: [RegExp, string, string][] = [
  [/car ?wash|washing|गाड़ी धो|car clean/i, 'car wash', 'Car wash'],
  [/dentist|teeth|दांत/i, 'dentist', 'Dentist'],
  [/doctor|clinic|डॉक्टर/i, 'clinic', 'Doctor'],
  [/table|restaurant|dinner|lunch|खाना/i, 'restaurant', 'Table'],
  [/salon|haircut|hair cut|बाल/i, 'salon', 'Salon'],
  [/plumber|leak|नल/i, 'plumber', 'Plumber'],
  [/mechanic|service my car|car service|garage/i, 'car service centre', 'Car service'],
  [/pharmacy|medicine|chemist|दवा/i, 'pharmacy', 'Pharmacy'],
];

function mockTime(text: string): { label?: string; at?: number } {
  // A clock time — not the "5" in "5 minute baad".
  const m = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|बजे)/i) // "8 pm" beats the 4 in "table for 4"
    ?? text.match(/(\d{1,2})(?::(\d{2}))?(?!\d)(?!\s*(?:minute|min|mins|मिनट|hour|hours|ghant|घंट|people|log|लोग))\s*(am|pm|baje|बजे)?/i);
  if (!m) return {};
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = (m[3] ?? '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if ((ap === 'baje' || ap === 'बजे' || !ap) && h >= 1 && h <= 7) h += 12; // "1 baje" ~ afternoon
  if (h > 23 || min > 59) return {};
  const d = new Date();
  d.setHours(h, min, 0, 0);
  if (/tomorrow|kal\b|कल/i.test(text) || d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
  const label = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: min ? '2-digit' : undefined });
  return { label, at: d.getTime() };
}

/** "5 minute baad" / "in 2 hours" / "1 घंटे बाद" → epoch ms. */
function mockDelay(text: string): number | undefined {
  const m = text.match(/\bin\s+(\d+|an?|half an?)\s*(minutes?|mins?|hours?)\b/i)
    ?? text.match(/(\d+|एक|दो|आधा|half an?)\s*(minute|min|mins|मिनट|hour|hours|ghante|ghanta|घंटे|घंटा)\s*(baad|bad|later|बाद|में|me)?/i);
  if (!m) return undefined;
  const n = /^an?$/i.test(m[1]) || /एक/.test(m[1]) ? 1 : /दो/.test(m[1]) ? 2 : /आधा|half/i.test(m[1]) ? 0.5 : Number(m[1]);
  const hours = /hour|ghant|घंट/i.test(m[2]);
  if (!n || (!m[3] && !/\bin\s/i.test(m[0]))) return undefined;
  return Date.now() + Math.round(n * (hours ? 60 : 1)) * 60_000;
}

export function planMock(s: Settings, text: string): Intent {
  const t = text.trim();
  const later = mockDelay(t);
  const lang: LangKey = /[ऀ-ॿ]|karo|kar do|baje|mere|mujhe/i.test(t) ? 'hi' : s.voiceLang.startsWith('hi') ? 'hi' : 'en';
  const digits = (t.match(/\+?\d[\d\s-]{8,}\d/)?.[0] ?? '').replace(/[^\d+]/g, ''); // one phone number, not every digit in the message
  const time = mockTime(t);
  const cat = CATEGORIES.find(([re]) => re.test(t));
  const ask = /price|cost|kitna|how much|compare|cheapest|available\?|open/i.test(t);
  const car = s.car ? ` The car is a ${s.car}.` : '';
  if (digits.length >= 10) {
    const phone = toE164(digits);
    return { action: 'call_number', reply: lang === 'hi' ? `ठीक है, मैं ${phone} पर कॉल करूँगा।` : `Okay, I'll call ${phone}.`, title: 'Call', goal: t, phone, mode: 'book', callLanguage: lang, maxCalls: 1, callAt: later };
  }
  // "मम्मी को कॉल करो" / "Rahul ko call karo"
  const hiNamed = t.match(/^(?:.*?\s)?([^\s,]+(?:\s(?:भैया|दीदी|जी|bhaiya|didi|ji))?)\s+(?:को|ko)\s+(?:.*\s)?(?:call|कॉल|फोन|फ़ोन|phone)/i);
  if (hiNamed && !CATEGORIES.some(([re]) => re.test(hiNamed[1]))) {
    const who = hiNamed[1];
    return { action: 'call_contact', reply: lang === 'hi' ? `ठीक है, ${who} को कॉल करूँगा।` : `Okay, calling ${who}.`, title: `Call ${who}`, goal: t, contactName: who, mode: 'book', callLanguage: lang, maxCalls: 1, callAt: later };
  }
  const named = t.match(/call\s+([A-Z][\w]*(?:\s+[A-Z][\w]*)?)/);
  if (named && !cat) {
    return { action: 'call_contact', reply: `Okay, calling ${named[1]}.`, title: `Call ${named[1]}`, goal: t, contactName: named[1], mode: 'book', callLanguage: lang, maxCalls: 1, callAt: later };
  }
  if (!cat) {
    return { action: 'clarify', reply: lang === 'hi' ? 'ज़रूर।' : 'Sure.', question: lang === 'hi' ? 'क्या बुक करना है या पूछना है, और किस तरह की जगह पर?' : 'What should I book or ask, and with which kind of place?', title: 'Call', goal: '', mode: 'book', callLanguage: lang };
  }
  const [, query, label] = cat;
  const when = time.label ? ` at ${time.label}` : '';
  const goal = ask
    ? `Ask about ${query} prices and availability${when ? ' for' + when : ''} today.${car} Do not book anything.`
    : `Book a ${query} appointment for ${s.ownerName || 'the user'}${when || ' at the earliest time today'}.${car}`;
  return {
    action: 'find_and_call',
    reply: lang === 'hi'
      ? `ठीक है, मैं आपके पास के ${query} ढूँढकर ${time.label ? `${time.label} के लिए ` : ''}कॉल करता हूँ।`
      : `Okay, I'll find ${query} places near you and call them${when ? ` for${when.replace(' at', '')}` : ''}.`,
    title: `${label}${time.label ? ' · ' + time.label : ''}`,
    goal,
    opener: lang === 'hi'
      ? (ask ? `मुझे ${query} के दाम और उपलब्धता के बारे में पूछना था।` : `मुझे ${time.label ? time.label + ' के लिए ' : 'आज '}${query} की बुकिंग करनी है, क्या जगह है?`)
      : (ask ? `I'm calling to ask about ${query} prices and availability.` : `I'd like to book a ${query} appointment${when || ' today'}. Is that possible?`),
    searchQuery: query,
    mode: ask ? 'ask' : 'book',
    callLanguage: lang,
    appointmentAt: ask ? undefined : time.at,
    callAt: later,
    maxCalls: s.maxCallsPerTask,
  };
}
