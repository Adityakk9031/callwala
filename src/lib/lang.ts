// Callwala answers in the language you spoke: Hindi/Hinglish → Hindi (Devanagari), else English.
// The assistant sets this on every request; everything that talks back uses tr().

let hindi = false;

export const setReplyHindi = (v: boolean) => { hindi = v; };
export const replyHindi = () => hindi;

/** Pick the English or Hindi version of a message. */
export const tr = (en: string, hi: string) => (hindi ? hi : en);

/** Is this Hindi or Hinglish? (Devanagari, or common Hindi words written in Latin.) */
export function looksHindi(text: string, voiceLang = 'en-IN') {
  if (/[ऀ-ॿ]/.test(text)) return true;
  if (/\b(karo|kar do|kardo|karna|karne|mera|mere|meri|mujhe|hai|hain|kal|parso|baje|haan|nahi|nahin|kya|aur|ke liye|ko|bhai|bhaiya|wala|wali|abhi|baad|ghante|minute baad|jaldi|thik|theek|accha|acha|bol|bolo|batao|dhundo|dhoondo)\b/i.test(text)) return true;
  return voiceLang.startsWith('hi') && !/^[a-z0-9 ,.?!'’-]+$/i.test(text);
}

const HI_DAYS = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const HI_MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];

/** "today 4:30 PM" / "आज शाम 4:30 बजे" — short, and natural when spoken. */
export function fmtWhen(ms: number, inHindi = hindi) {
  const d = new Date(ms);
  const now = new Date();
  const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day0(d) - day0(now)) / 86_400_000);
  const h = d.getHours();
  const m = d.getMinutes();
  const mm = m ? `:${String(m).padStart(2, '0')}` : '';
  if (inHindi) {
    const part = h < 4 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : h < 20 ? 'शाम' : 'रात';
    const day = days === 0 ? 'आज' : days === 1 ? 'कल' : days === 2 ? 'परसों' : days > 0 && days < 7 ? HI_DAYS[d.getDay()] : `${d.getDate()} ${HI_MONTHS[d.getMonth()]}`;
    return `${day} ${part} ${h % 12 || 12}${mm} बजे`;
  }
  const t = `${h % 12 || 12}${mm || ':00'} ${h < 12 ? 'AM' : 'PM'}`;
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 0 && days < 7
    ? d.toLocaleDateString('en-IN', { weekday: 'long' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${day} at ${t}`;
}

/** "in 5 minutes" / "5 मिनट में" for calls coming up soon, else the time. */
export function fmtIn(ms: number, inHindi = hindi) {
  const mins = Math.round((ms - Date.now()) / 60_000);
  if (mins >= 1 && mins < 60) return inHindi ? `${mins} मिनट बाद` : `in ${mins} minute${mins > 1 ? 's' : ''}`;
  if (mins >= 60 && mins < 180 && mins % 60 === 0) return inHindi ? `${mins / 60} घंटे बाद` : `in ${mins / 60} hour${mins > 60 ? 's' : ''}`;
  return fmtWhen(ms, inHindi);
}
