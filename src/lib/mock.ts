// MOCK MODE: a deterministic, time-based fake call. Zero cost, no network.
// State is derived from (now - createdAt), so polling, navigation and app restarts all just work.
import { LANGUAGES, firstMessageFor } from './speko/agent';
import type { CallRecord, TranscriptLine } from './speko/types';

// What the agent says (in the call language) when the other side speaks something else.
const MISMATCH_SORRY: Partial<Record<CallRecord['language'], string>> = {
  en: "I'm sorry, I can only speak English on this call. Someone will call you back. Goodbye!",
  hi: 'माफ़ कीजिए, मैं इस कॉल पर सिर्फ़ हिंदी बोल सकता हूँ। कोई आपको वापस कॉल करेगा। धन्यवाद!',
  bn: 'নমস্কার, আমি এই কলে শুধু বাংলা বলতে পারি। bấtুকে কল করবে। ধন্যবাদ!',
  gu: 'મોફિડી કૃપા કરીને, હું આ કૅલ માં દરેક Gujarati બોલી શકું છું. કોઈ તો ફરીથી કોલ કરશે. ધણ્યા વાદ!',
  pa: 'ਮੁਆਫ ਕਰੋ, ਮੈਂ ਇਹ ਕਾਲ਼ੇਂ ਗੱਲ ਸਿਰਫ ਪੰਜਾਬੀ ਬੋਲ ਸਕਦਾ ਹਾਂ। ਕੋਈ ਦੂਜਾ ਕਾਲ ਕਰਵੇਗਾ। ਧੰਕਲੇ ਵੱਦ!',
  ml: 'ക്ഷമിക്കരമേ, ഈ ഓളിന് മനുഷ്യന്‍ Simply മലയാളം മാത്രം സംസാരിക്കാം. എനിക്ക് വിക്കരിക്കും. ശ്യൂത്ര!',
  or: 'ମୋଫ୍ କରିଯାଉଁଁ, ମୁଁ ଏକାଳରେ ସୀକ୍ଷା ଓଡ଼ିଆ ବୋଲ୍ନ୍ତ୍ରୀବାକୁ କରିପାରୁ। କୋଇ ପୁରୁ କାଳ କରିପାରୁ। ଧନ୍ୟବାଦ!',
  es: 'Lo siento, en esta llamada solo puedo hablar español. Alguien le devolverá la llamada. ¡Adiós!',
};

/** The request in one spoken sentence, from the agent task text. */
function shortAsk(task: string) {
  const sentences = task.split(/(?<=[.!?])\s+/).filter((x) => !/^You are calling|^Details about|^Other details|^If they ask/i.test(x));
  const main = (sentences[0] || task).trim().replace(/\.$/, '');
  return `I'd like to ${main.charAt(0).toLowerCase()}${main.slice(1)}.`;
}

type Step = { at: number; role: TranscriptLine['role']; text: string };

const DIAL_MS = 1800;
const RING_MS = 3600; // answered at DIAL+RING

function script(rec: CallRecord): { steps: Step[]; endAt: number; transferAt?: number; transferEndAt?: number } {
  const n = rec.ownerName || 'the user';
  const first = firstMessageFor(rec.language, n);
  const ask = shortAsk(rec.task);
  const place = rec.toName || 'the business';
  const base: Step[] = [
    { at: 0, role: 'agent', text: first },
    { at: 2.6, role: 'them', text: `Hello, ${place}. Yes, tell me.` },
    { at: 5.0, role: 'agent', text: ask },
  ];
  switch (rec.mockScenario) {
    case 'no_answer':
      return { steps: [], endAt: -1 };
    case 'language_mismatch': {
      const theyHindi = rec.language !== 'hi';
      return {
        steps: [
          { at: 0, role: 'agent', text: first },
          {
            at: 3,
            role: 'them',
            text: theyHindi
              ? 'माफ़ कीजिए, मुझे समझ नहीं आया। आप हिंदी में बात कीजिए।'
              : 'மன்னிக்கவும், எனக்கு ஹிந்தி தெரியாது. தமிழில் பேசுங்கள்.',
          },
          { at: 7, role: 'agent', text: MISMATCH_SORRY[rec.language] ?? MISMATCH_SORRY.en! },
          { at: 11, role: 'them', text: theyHindi ? 'ठीक है।' : 'சரி.' },
        ],
        endAt: 13,
      };
    }
    case 'done':
      return {
        steps: [
          ...base,
          { at: 8.5, role: 'them', text: 'Yes, we can do that. What name should I put it under?' },
          { at: 11.5, role: 'agent', text: `Under ${n}, please.` },
          { at: 15.5, role: 'them', text: "Done, it's booked. Your reference is CW-4821." },
          { at: 19.5, role: 'agent', text: `Perfect, so that's confirmed under ${n}, reference CW-4821. Thank you so much, goodbye!` },
          { at: 24, role: 'them', text: 'Bye!' },
        ],
        endAt: 26,
      };
    case 'transfer_answered':
      return {
        steps: [
          ...base,
          { at: 8.5, role: 'them', text: "That slot is full. I can only give you 3 pm." },
          { at: 11.5, role: 'agent', text: `One moment, let me connect you to ${n} directly.` },
          { at: 14, role: 'system', text: `Calling ${n}… whisper: "${place} says that slot is full, they offer 3 pm."` },
          { at: 20, role: 'system', text: `${n} joined the call. Callwala stepped back.` },
        ],
        transferAt: 13,
        transferEndAt: 20,
        endAt: 42,
      };
    case 'transfer_missed':
    default:
      return {
        steps: [
          ...base,
          { at: 8.5, role: 'them', text: 'That slot is full. We have 3 pm, or tomorrow same time.' },
          { at: 11.5, role: 'agent', text: `One moment, let me connect you to ${n} directly.` },
          { at: 14, role: 'system', text: `Calling ${n}… whisper: "${place} says that slot is full, they offer 3 pm or tomorrow."` },
          { at: 34, role: 'system', text: `${n} didn't pick up in 20 seconds.` },
          { at: 35, role: 'agent', text: `${n} is unavailable right now, they'll call you back. Thank you!` },
          { at: 38, role: 'them', text: 'Okay, no problem. Bye.' },
        ],
        transferAt: 13,
        transferEndAt: 34,
        endAt: 40,
      };
  }
}

export function mockSnapshot(rec: CallRecord, now = Date.now()): Partial<CallRecord> {
  const t = now - rec.createdAt;
  const s = script(rec);
  const answeredAt = rec.createdAt + DIAL_MS + RING_MS;

  if (s.endAt < 0) {
    // no answer: rings for 12s then ends
    if (t < DIAL_MS) return { phase: 'dialing' };
    if (t < DIAL_MS + 12000) return { phase: 'ringing' };
    return {
      phase: 'ended', endedAt: rec.createdAt + DIAL_MS + 12000, durationSec: 0, outcome: 'not_done',
      summary: 'Nobody answered the call. You were not charged for talk time.', facts: [], reportReady: true,
      endReason: 'sip_no_answer',
    };
  }

  if (t < DIAL_MS) return { phase: 'dialing' };
  if (t < DIAL_MS + RING_MS) return { phase: 'ringing' };

  const sec = (now - answeredAt) / 1000;
  const transcript = s.steps.filter((st) => st.at <= sec).map((st) => ({ role: st.role, text: st.text, atSec: Math.round(st.at) }));
  const transfer =
    s.transferAt != null && sec >= s.transferAt
      ? {
          atSec: s.transferAt,
          to: rec.transferTo,
          status:
            sec < (s.transferEndAt ?? 0) ? 'screening' : rec.mockScenario === 'transfer_answered' ? 'completed' : 'failed',
          failureCause: rec.mockScenario === 'transfer_missed' && sec >= (s.transferEndAt ?? 0) ? 'no_answer' : undefined,
        }
      : undefined;

  if (sec < s.endAt) {
    return {
      phase: transfer?.status === 'screening' ? 'transferring' : 'in_call',
      answeredAt,
      transcript,
      transfer,
    };
  }

  const n = rec.ownerName || 'you';
  const endedAt = answeredAt + s.endAt * 1000;
  const common = {
    phase: 'ended' as const, answeredAt, endedAt, durationSec: Math.round(s.endAt), transcript, transfer, reportReady: true, hasRecording: false, costUsd: 0,
    // Sample values so the "Models used" section can be previewed; real calls read Speko's pipelineConfig.
    models: { stt: 'soniox · stt-rt-v6 (sample)', llm: 'openai · gpt-4.1-mini (sample)', tts: 'cartesia · sonic-3 (sample)' },
  };
  switch (rec.mockScenario) {
    case 'language_mismatch': {
      const spoke = rec.language === 'hi' ? 'ta' : 'hi';
      return {
        ...common,
        outcome: 'language_mismatch',
        detectedLanguage: spoke,
        summary: `They replied in ${LANGUAGES[spoke].name}, not ${LANGUAGES[rec.language].name}. Callwala apologised, said someone would call back, and ended the call without attempting the task.`,
        facts: [`They speak ${LANGUAGES[spoke].name}`],
      };
    }
    case 'done':
      return {
        ...common,
        outcome: 'done',
        summary: `${rec.toName || 'They'} confirmed the booking under ${n}, reference CW-4821.`,
        facts: ['Booking confirmed', `Under the name ${n}`, 'Reference: CW-4821'],
      };
    case 'transfer_answered':
      return {
        ...common,
        outcome: 'done',
        summary: `The requested slot was full and they offered 3 pm, which was outside your limits, so Callwala transferred the call to ${n}, who took over.`,
        facts: ['Requested slot — full', '3:00 pm — offered', `${n} took over the call`],
      };
    default:
      return {
        ...common,
        outcome: 'needs_you',
        summary: `The requested slot is full. They offered 3 pm today or the same time tomorrow. Callwala tried to connect ${n} but there was no answer, so it said you'd call back.`,
        facts: ['Requested slot — full', 'Offered: 3:00 pm today', 'Offered: same time tomorrow', 'You promised to call back'],
        questionForUser: 'Your slot is full — do you want 3 pm today or the same time tomorrow?',
      };
  }
}
