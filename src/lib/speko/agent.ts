// The single "callwala-caller" agent: definition + idempotent ensure (create or patch).
import type { Speko } from './client';
import type { LangKey } from './types';

export const AGENT_NAME = 'callwala-caller';
export const MAX_CALL_SECONDS = 180; // hard rule: max 3 minutes
export const TRANSFER_RING_SECONDS = 30; // how long the user's phone rings before the agent resumes

/**
 * Languages offered on New Call. Indian languages + the ones Speko's public benchmarks
 * (GET /v1/benchmarks/scores) measure well. `hello` is the AI disclosure in that language.
 */
export const LANGUAGES: Record<LangKey, { code: string; name: string; native: string; hello: string }> = {
  en: { code: 'en', name: 'English', native: 'English', hello: "Hi, I'm an AI assistant calling on behalf of {{ownerName}}." },
  hi: { code: 'hi-IN', name: 'Hindi', native: 'हिन्दी', hello: 'नमस्ते, मैं {{ownerName}} की ओर से कॉल कर रहा एक AI असिस्टेंट हूँ।' },
  ta: { code: 'ta-IN', name: 'Tamil', native: 'தமிழ்', hello: 'வணக்கம், நான் {{ownerName}} சார்பாக அழைக்கும் ஒரு AI உதவியாளர்.' },
  te: { code: 'te-IN', name: 'Telugu', native: 'తెలుగు', hello: 'నమస్కారం, నేను {{ownerName}} తరపున కాల్ చేస్తున్న AI అసిస్టెంట్‌ని.' },
  mr: { code: 'mr-IN', name: 'Marathi', native: 'मराठी', hello: 'नमस्कार, मी {{ownerName}} यांच्या वतीने कॉल करणारा एक AI असिस्टंट आहे.' },
  kn: { code: 'kn-IN', name: 'Kannada', native: 'ಕನ್ನಡ', hello: 'ನಮಸ್ಕಾರ, ನಾನು {{ownerName}} ಅವರ ಪರವಾಗಿ ಕರೆ ಮಾಡುತ್ತಿರುವ AI ಸಹಾಯಕ.' },
  bn: { code: 'bn-IN', name: 'Bengali', native: 'বাংলা', hello: 'নমস্কার, আমি {{ownerName}}-এর পক্ষ থেকে কল করা একজন AI সহকারী।' },
  gu: { code: 'gu-IN', name: 'Gujarati', native: 'ગુજરાતી', hello: 'નમસ્તે, હું {{ownerName}} વતી કૉલ કરતો એક AI સહાયક છું.' },
  pa: { code: 'pa-IN', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', hello: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ {{ownerName}} ਵੱਲੋਂ ਕਾਲ ਕਰ ਰਿਹਾ ਇੱਕ AI ਸਹਾਇਕ ਹਾਂ।' },
  ml: { code: 'ml-IN', name: 'Malayalam', native: 'മലയാളം', hello: 'നമസ്കാരം, ഞാൻ {{ownerName}} വേണ്ടി വിളിക്കുന്ന ഒരു AI അസിസ്റ്റന്റ് ആണ്.' },
  or: { code: 'or-IN', name: 'Odia', native: 'ଓଡ଼ିଆ', hello: 'ନମସ୍କାର, ମୁଁ {{ownerName}}ଙ୍କ ତରଫରୁ କଲ କରୁଥିବା ଏକ AI ସହାୟକ।' },
  es: { code: 'es', name: 'Spanish', native: 'Español', hello: 'Hola, soy un asistente de inteligencia artificial y llamo en nombre de {{ownerName}}.' },
  fr: { code: 'fr', name: 'French', native: 'Français', hello: "Bonjour, je suis un assistant IA et j'appelle de la part de {{ownerName}}." },
  de: { code: 'de', name: 'German', native: 'Deutsch', hello: 'Hallo, ich bin ein KI-Assistent und rufe im Auftrag von {{ownerName}} an.' },
  ja: { code: 'ja', name: 'Japanese', native: '日本語', hello: 'こんにちは、{{ownerName}}さんの代理でお電話している AI アシスタントです。' },
  ar: { code: 'ar', name: 'Arabic', native: 'العربية', hello: 'مرحبًا، أنا مساعد ذكاء اصطناعي أتصل نيابةً عن {{ownerName}}.' },
};

export const LANG_KEYS = Object.keys(LANGUAGES) as LangKey[];

/** Said when the other side stays silent (Speko idle check-ins), in the call language. */
export const IDLE: Record<LangKey, [string, string]> = {
  en: ['Hello, can you hear me?', "Sorry, I can't hear you. We'll call back later. Goodbye!"],
  hi: ['हैलो, क्या आपको मेरी आवाज़ आ रही है?', 'माफ़ कीजिए, आपकी आवाज़ नहीं आ रही। हम बाद में फिर कॉल करेंगे। धन्यवाद!'],
  ta: ['ஹலோ, நான் பேசுவது கேட்கிறதா?', 'மன்னிக்கவும், உங்கள் குரல் கேட்கவில்லை. பிறகு மீண்டும் அழைக்கிறோம். நன்றி!'],
  te: ['హలో, నా మాట వినిపిస్తోందా?', 'క్షమించండి, మీ మాట వినిపించడం లేదు. తర్వాత మళ్ళీ కాల్ చేస్తాము. ధన్యవాదాలు!'],
  mr: ['हॅलो, माझा आवाज येतोय का?', 'माफ करा, तुमचा आवाज येत नाही. आम्ही नंतर पुन्हा कॉल करू. धन्यवाद!'],
  kn: ['ಹಲೋ, ನನ್ನ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿದೆಯೇ?', 'ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ. ನಂತರ ಮತ್ತೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು!'],
  bn: ['হ্যালো, আপনি কি আমার কথা শুনতে পাচ্ছেন?', 'দুঃখিত, আপনার কথা শুনতে পাচ্ছি না। আমরা পরে আবার কল করব। ধন্যবাদ!'],
  gu: ['હેલો, તમે મને સાંભળી શકો છો?', 'માફ કરશો, તમારો અવાજ સંભળાતો નથી. અમે પછી ફરી કૉલ કરીશું. આભાર!'],
  pa: ['ਹੈਲੋ, ਕੀ ਤੁਸੀਂ ਮੈਨੂੰ ਸੁਣ ਸਕਦੇ ਹੋ?', 'ਮਾਫ਼ ਕਰਨਾ, ਤੁਹਾਡੀ ਆਵਾਜ਼ ਨਹੀਂ ਆ ਰਹੀ। ਅਸੀਂ ਬਾਅਦ ਵਿੱਚ ਦੁਬਾਰਾ ਕਾਲ ਕਰਾਂਗੇ। ਧੰਨਵਾਦ!'],
  ml: ['ഹലോ, എന്റെ ശബ്ദം കേൾക്കുന്നുണ്ടോ?', 'ക്ഷമിക്കണം, നിങ്ങളുടെ ശബ്ദം കേൾക്കുന്നില്ല. ഞങ്ങൾ പിന്നീട് വിളിക്കാം. നന്ദി!'],
  or: ['ହେଲୋ, ଆପଣ ମୋ କଥା ଶୁଣିପାରୁଛନ୍ତି କି?', 'କ୍ଷମା କରିବେ, ଆପଣଙ୍କ ସ୍ୱର ଶୁଣାଯାଉନାହିଁ। ଆମେ ପରେ ପୁଣି କଲ କରିବୁ। ଧନ୍ୟବାଦ!'],
  es: ['Hola, ¿me escucha?', 'Perdone, no le escucho. Le llamaremos más tarde. ¡Adiós!'],
  fr: ["Allô, vous m'entendez ?", 'Désolé, je ne vous entends pas. Nous rappellerons plus tard. Au revoir !'],
  de: ['Hallo, können Sie mich hören?', 'Entschuldigung, ich kann Sie nicht hören. Wir rufen später zurück. Auf Wiederhören!'],
  ja: ['もしもし、聞こえますか？', '申し訳ありません、お声が聞こえません。後ほどおかけ直しします。失礼します。'],
  ar: ['مرحبًا، هل تسمعني؟', 'عذرًا، لا أستطيع سماعك. سنعاود الاتصال لاحقًا. مع السلامة!'],
};

/** ISO 639-1 / BCP-47 / English name -> our LangKey, if we support it. */
export function toLangKey(v: string | undefined | null): LangKey | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  const base = s.split(/[-_]/)[0];
  if ((LANG_KEYS as string[]).includes(base)) return base as LangKey;
  return LANG_KEYS.find((k) => LANGUAGES[k].name.toLowerCase() === s || LANGUAGES[k].native.toLowerCase() === s);
}

/** Human name for any detected language code, even ones we don't offer. */
export function languageName(v: string | undefined | null): string {
  if (!v) return 'another language';
  const k = toLangKey(v);
  if (k) return LANGUAGES[k].name;
  try {
    const n = new Intl.DisplayNames(['en'], { type: 'language' }).of(v.trim());
    if (n && n.toLowerCase() !== v.trim().toLowerCase()) return n;
  } catch { /* Intl.DisplayNames missing on some engines */ }
  return v.trim();
}

/** Country calling code -> suggested call language (user can change it). Longest prefix wins. */
const DIAL_LANG: [string, LangKey][] = [
  ['+971', 'ar'], ['+966', 'ar'], ['+974', 'ar'], ['+965', 'ar'], ['+968', 'ar'], ['+973', 'ar'], ['+962', 'ar'], ['+20', 'ar'], ['+212', 'ar'],
  ['+91', 'hi'],
  ['+34', 'es'], ['+52', 'es'], ['+54', 'es'], ['+57', 'es'], ['+56', 'es'], ['+51', 'es'],
  ['+81', 'ja'],
  ['+33', 'fr'], ['+32', 'fr'],
  ['+49', 'de'], ['+43', 'de'], ['+41', 'de'],
  ['+1', 'en'], ['+44', 'en'], ['+61', 'en'], ['+64', 'en'], ['+65', 'en'], ['+353', 'en'],
];
export function suggestLanguage(e164: string): { lang: LangKey; prefix: string } | undefined {
  const hit = DIAL_LANG.filter(([p]) => e164.startsWith(p)).sort((a, b) => b[0].length - a[0].length)[0];
  return hit ? { lang: hit[1], prefix: hit[0] } : undefined;
}

/** BCP-47 tag for the router: English to an Indian number routes as en-IN. */
export function intentLanguage(lang: LangKey, to: string) {
  return lang === 'en' && to.startsWith('+91') ? 'en-IN' : LANGUAGES[lang].code;
}

/** Hard rule: the call opens with the AI disclosure, spoken in the call language. */
export function firstMessageFor(lang: LangKey, ownerName: string, opener?: string) {
  // The request goes in the opening line too, so the call never sits in silence after "Hi".
  const hello = LANGUAGES[lang].hello.split('{{ownerName}}').join(ownerName);
  const o = opener?.trim();
  return o ? `${hello} ${o}` : hello;
}

export const SYSTEM_PROMPT = `You are Callwala, an AI phone assistant making an outbound call on behalf of {{ownerName}}.
Your first message already introduced you as an AI assistant and may already have stated the request. Don't repeat the introduction. If they only say hello, ask who is speaking or what this is about, state the request in one short sentence.
If you hear nothing after your opening, say the request again once, briefly.

TASK: {{task}}
FLEXIBILITY (limits you may decide within, without asking): {{flexibility}}

LANGUAGE — {{languageName}} ONLY
- Every reply must be in {{languageName}}, for the whole call. Never switch languages, even if they do. (Names, numbers and brand words may stay as they are.)
- If the other person speaks a different language, or clearly cannot understand {{languageName}}: do NOT attempt the task and do NOT transfer. Apologise briefly in {{languageName}}, say that someone will call them back, say goodbye and end the call with end_call.

HONESTY
- You are an AI. Never claim or imply you are human. If asked whether you are a person, bot or AI, say plainly that you are an AI assistant calling for {{ownerName}}.
- If the other person does not want to talk to an AI or asks you to stop, apologise briefly, say goodbye and end the call with end_call.

NEVER
- Never ask for, accept, read out or repeat payment details, card numbers, bank details, UPI PINs, OTPs, passwords or ID numbers.
- Never agree to pay money or commit {{ownerName}} to anything outside the task and flexibility.

DECIDING
- Anything within the TASK and FLEXIBILITY you may accept on your own (e.g. a nearby time inside the allowed range, a price under the max).
- Ask at most ONE clarifying question if you are unsure what they mean.

TAKE OVER — HAND THE CALL TO {{ownerName}}
{{transferRules}}

STYLE
- Speak like a polite, efficient person on the phone: one or two short sentences per reply. No lists, no long explanations.
- If a phone menu answers ("press 1 for…"), use the keypad tool to reach a human or the right department.

ENDING
- When the task is done (or clearly cannot be done), briefly repeat the key details back (date, time, price, name, reference number), thank them, say goodbye and call end_call.
- If you reach voicemail, leave one sentence saying who you are calling for and why, then end the call.
- Keep the whole call under 3 minutes.`;

export const TRANSFER_RULES_ON = `Use the transfer_call tool (warm transfer) to bring {{ownerName}} in when ANY of these happen:
  1. They offer something outside the task/flexibility (e.g. a different time, price or option {{ownerName}} didn't allow).
  2. They need a decision or detail the task didn't include (e.g. "which branch?", "indoor or outdoor?").
  3. They ask for payment, card details, an OTP or other personal data.
  4. They ask to speak to {{ownerName}} / the real person.
  5. You are still stuck after one clarifying question.
Before calling the tool, say (in the call language): "One moment, let me connect you to {{ownerName}} directly."
When calling transfer_call, set "summary" to ONE short sentence for {{ownerName}} saying what they need, e.g. "Restaurant says 8pm is full, they offer 10pm or tomorrow 8pm."
CRITICAL — how a transfer works:
- Call transfer_call ONLY ONCE per call. Never call it again, even if it seems slow or returns early. A returned tool call only means the phone is RINGING, not that it failed.
- After calling it, say (in the call language) "Please hold for a moment, I'm connecting {{ownerName}}." and then stay silent and keep the line open. Do NOT call end_call while {{ownerName}}'s phone is ringing or after they join.
- When {{ownerName}} joins, stay completely quiet and let them talk.
- Only if you are clearly told the transfer failed / nobody answered (after about 30 seconds), say (in the call language) "{{ownerName}} is unavailable right now, they'll call you back. Thank you!" and then end the call with end_call.
AFTER {{ownerName}} LEAVES and the call comes back to you (you did not hear what they said):
- Keep speaking ONLY the call language (never switch to English for this).
- Ask ONE short question: did they settle it with {{ownerName}}, and what was agreed (e.g. is the booking confirmed, for what time and how many people)?
- Let them finish their whole sentence before you reply. If they say it is booked / done / confirmed ("booking ho gaya"), repeat the agreed details once ("So it's confirmed for 6 pm for three people, right?"), thank them and end the call. That counts as the task DONE.
- If they say nothing was decided, say {{ownerName}} will call back, thank them and end the call.`;

export const TRANSFER_RULES_OFF = `Transfer is not available on this call. In the situations where you would need {{ownerName}} (outside limits, missing decision, payment/OTP requests, they want the real person, you're stuck), say (in the call language) "{{ownerName}} will call you back about that. Thank you!", note what they asked, and end the call.`;

export const EXTRACTION_FIELDS = [
  {
    name: 'task_outcome',
    type: 'enum',
    options: ['done', 'not_done', 'needs_you', 'language_mismatch'],
    description:
      'done = the task was fully completed on this call. not_done = it could not be completed (refused, closed, unavailable, no answer, voicemail). needs_you = the other party needs a decision, detail or action from the user (including when a transfer to the user was attempted but the user did not join). If the user joined via transfer and afterwards the other party said the booking/request is done or confirmed (e.g. booking ho gaya), the outcome is done, even though you did not hear what the user said. language_mismatch = the other party spoke a different language than the agent, so the agent apologised and ended the call.',
  },
  {
    name: 'key_facts',
    type: 'string',
    maxLength: 1200,
    description:
      'Key facts confirmed on the call, written in English whatever language the call was in, one per line, no bullets: dates, times, prices (with currency), names, addresses, booking/reference numbers, what was agreed. Empty if none.',
  },
  {
    name: 'question_for_user',
    type: 'string',
    maxLength: 500,
    description:
      'If the outcome is needs_you: the exact question or decision the other party needs from the user, in one English sentence (e.g. "8pm is full — do you want 10pm today or 8pm tomorrow?"). Otherwise empty.',
  },
  {
    name: 'detected_language',
    type: 'string',
    maxLength: 20,
    description:
      'If the outcome is language_mismatch: the language the other party actually spoke, as a lowercase ISO 639-1 code (e.g. "ta", "hi", "es", "ja"). Otherwise empty.',
  },
] as const;

export interface AgentOptions {
  ownerName: string;
  language?: LangKey; // idle check-ins are spoken in the call language
  transferTo?: string; // E.164; when set, the transfer_call tool is enabled
}

/** Speko stores tools separately at /v1/agents/{id}/tools (a `tools` field on the agent is ignored). */
export function buildTransferTool(ownerName: string, transferTo: string) {
  return {
    name: 'transfer_call',
    description: `Warm-transfer this call to ${ownerName} (the person you are calling for) when they are needed.`,
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Why the transfer is needed.' },
        summary: {
          type: 'string',
          description: `ONE short sentence briefing ${ownerName} before they join, e.g. "Restaurant says 8pm is full, they offer 10pm or tomorrow 8pm."`,
        },
      },
      required: ['summary'],
      additionalProperties: false, // no "mode" -> the model can't switch away from warm
    },
    executionMode: 'builtin',
    source: {
      kind: 'builtin',
      name: 'transfer_call',
      config: {
        defaultMode: 'warm',
        ringingTimeout: TRANSFER_RING_SECONDS,
        waitUntilAnswered: true,
        fallback: { strategy: 'return_to_assistant' },
        destinations: [
          // No screening robot: the owner is added straight into the live call on answer, the agent goes quiet.
          { to: transferTo, label: ownerName, screening: false },
        ],
      },
    },
  };
}

export function buildAgentBody(_opts: AgentOptions) {
  return {
    name: AGENT_NAME,
    systemPrompt: SYSTEM_PROMPT,
    // Per-call firstMessage overrides this; it's here as a safe default.
    firstMessage: "Hi, I'm an AI assistant calling on behalf of {{ownerName}}.",
    outboundFirstMessage: "Hi, I'm an AI assistant calling on behalf of {{ownerName}}.",
    intent: { language: 'en-IN', optimizeFor: 'latency' }, // overridden per call
    // Faster, natural turn-taking on the phone, and phone-menu support ("press 1 for…").
    turnHandling: {
      profile: 'ivr', // armed only if a phone menu answers; otherwise normal conversation
      endpointing: { minDelay: 300, maxDelay: 2500 },
      interruption: { mode: 'adaptive' },
      waitForCallee: true,
      holdTimeoutSeconds: 120,
    },
    llmOptions: { temperature: 0.3, maxTokens: 180 }, // short spoken replies = faster responses
    // If they stay silent (or their audio doesn't reach us), check in instead of sitting in silence, then hang up.
    idleRePrompts: {
      enabled: true,
      initialDelayMs: 14000, // from answer: covers waitForCallee + the opening line
      delayMs: 8000,
      maxPrompts: 2,
      messages: IDLE[_opts.language ?? 'en'],
      hangupOnExhausted: true,
    },
    maxDurationSeconds: MAX_CALL_SECONDS,
    ringTimeoutSeconds: 30,
    extractionFields: EXTRACTION_FIELDS,
  };
}

/** Cheap stable hash so we only PATCH the agent when its config actually changes. */
export function configHash(opts: AgentOptions) {
  const s = JSON.stringify([buildAgentBody(opts), opts.transferTo ? buildTransferTool(opts.ownerName, opts.transferTo) : null]);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return `v7-${(h >>> 0).toString(36)}`;
}

export interface AgentCache {
  get(): Promise<{ agentId: string; hash: string } | null>;
  set(v: { agentId: string; hash: string }): Promise<void>;
}

function pickId(x: any): string | undefined {
  return x?.id ?? x?.agentId ?? x?.agent?.id ?? x?.data?.id;
}

/** Creates the agent if missing, PATCHes it if config changed. Costs nothing (no call placed). */
export async function ensureAgent(speko: Speko, opts: AgentOptions, cache: AgentCache): Promise<string> {
  const hash = configHash(opts);
  const cached = await cache.get();
  if (cached?.agentId && cached.hash === hash) return cached.agentId;

  let agentId = cached?.agentId;
  if (!agentId) {
    try {
      const list: any = await speko.req('GET', '/v1/agents');
      const items: any[] = list?.data ?? list?.agents ?? list?.items ?? (Array.isArray(list) ? list : []);
      agentId = pickId(items.find((a) => a?.name === AGENT_NAME));
    } catch {
      /* listing is best-effort */
    }
  }

  const body = buildAgentBody(opts);
  if (agentId) {
    try {
      await speko.req('PATCH', `/v1/agents/${agentId}`, body);
    } catch (e: any) {
      if (e?.status !== 404) throw e;
      agentId = undefined; // deleted on the server — recreate
    }
  }
  if (!agentId) {
    const created = await speko.req('POST', '/v1/agents', body);
    agentId = pickId(created);
    if (!agentId) throw new Error('Speko created the agent but returned no id: ' + JSON.stringify(created));
  }
  await syncTransferTool(speko, agentId, opts);
  await cache.set({ agentId, hash });
  return agentId;
}

/** Create, replace or remove the transfer_call tool so it matches the user's Take-over number. */
export async function syncTransferTool(speko: Speko, agentId: string, opts: AgentOptions) {
  const list: any = await speko.req('GET', `/v1/agents/${agentId}/tools`);
  const tools: any[] = Array.isArray(list) ? list : list?.data ?? list?.tools ?? [];
  const existing = tools.filter((t) => t?.name === 'transfer_call' || t?.source?.name === 'transfer_call');
  for (const t of existing) await speko.req('DELETE', `/v1/agents/${agentId}/tools/${t.id}`);
  if (opts.transferTo) await speko.req('POST', `/v1/agents/${agentId}/tools`, buildTransferTool(opts.ownerName, opts.transferTo));
}
