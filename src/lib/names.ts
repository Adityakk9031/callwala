// Sound-alike name matching for voice commands (pure functions, no React Native).
// You say "मम्मी को कॉल करो"; the phone has "Mummy" (or "Mumma", "Mom", "Maa ❤️").
// So names are compared by sound: Devanagari is transliterated, spellings are normalised
// (mummy ≈ mammi, suneel ≈ sunil), family words expand to their usual saved names, and
// what's left is a fuzzy match.

const DEV: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y',
};
const DEV_VOWEL: Record<string, string> = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o' };
const DEV_MATRA: Record<string, string> = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ं': 'n', 'ँ': 'n', 'ः': 'h' };

/** Devanagari → rough Latin ("मम्मी" → "mammee", "सुनील" → "suneel"). Other text is returned as is. */
export function transliterate(text: string): string {
  const chars = Array.from(text.normalize('NFC'));
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i];
    if (chars[i + 1] === '़') { ch += '़'; i++; }
    if (DEV[ch] !== undefined) {
      out += DEV[ch];
      const next = chars[i + 1];
      const wordEnd = !next || !/[ऀ-ॿ]/.test(next);
      // inherent "a", except before a vowel sign / virama, and at the end of a word
      if (!wordEnd && !(next in DEV_MATRA) && next !== '्' && next !== '़') out += 'a';
    } else if (DEV_VOWEL[ch] !== undefined) out += DEV_VOWEL[ch];
    else if (DEV_MATRA[ch] !== undefined) out += DEV_MATRA[ch];
    else if (ch === '्' || ch === '़') continue;
    else out += ch;
  }
  return out;
}

/** A sound key: "Mummy", "मम्मी", "Mammi" → "mami". */
export function soundKey(text: string): string {
  return transliterate(text).toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/ck/g, 'k').replace(/x/g, 'ks')
    .replace(/ee|ii/g, 'i').replace(/oo|ou/g, 'u').replace(/ai|ay/g, 'e')
    .replace(/(ie|y)\b/g, 'i')
    .replace(/([bcdgjkpstr])h/g, '$1')
    .replace(/u/g, 'a')
    .replace(/(.)\1+/g, '$1')
    .replace(/\b(\w{3,}?)a\b/g, '$1')
    .replace(/\s+/g, ' ').trim();
}

// Family words → how people usually save them.
const RELATIONS: string[][] = [
  ['mummy', 'mumma', 'mom', 'mommy', 'maa', 'mother', 'mamma', 'ammi', 'amma', 'mataji', 'mata ji', 'mai', 'माँ', 'मां', 'मम्मी', 'मम्मा', 'माता जी', 'अम्मी'],
  ['papa', 'pappa', 'dad', 'daddy', 'father', 'pitaji', 'pita ji', 'abbu', 'baba', 'bauji', 'babuji', 'पापा', 'पिताजी', 'डैडी', 'अब्बू', 'बाबूजी'],
  ['bhaiya', 'bhaiyya', 'bhai', 'brother', 'bro', 'bhaiyu', 'भैया', 'भाई'],
  ['didi', 'di', 'sister', 'behen', 'behna', 'sis', 'दीदी', 'बहन'],
  ['dadi', 'daadi', 'grandma', 'dadima', 'दादी'],
  ['dadaji', 'dada ji', 'grandpa', 'दादाजी', 'दादा जी'],
  ['nani', 'naani', 'नानी'], ['nana', 'nanaji', 'नाना', 'नानाजी'],
  ['chacha', 'chachu', 'chachaji', 'चाचा', 'चाचू'], ['chachi', 'chachiji', 'चाची'],
  ['mama', 'mamu', 'mamaji', 'मामा', 'मामू'], ['mami', 'mamiji', 'मामी'],
  ['wife', 'biwi', 'patni', 'wifey', 'मेरी पत्नी', 'बीवी', 'पत्नी'],
  ['husband', 'pati', 'hubby', 'पति'],
  ['jiju', 'jijaji', 'jija', 'जीजू', 'जीजाजी'], ['bhabhi', 'भाभी'],
];

function lev(a: string, b: string) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const sim = (a: string, b: string) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);

/** All the ways a spoken name may be saved: itself, its transliteration, and family-word synonyms. */
export function variantsOf(names: string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const k = soundKey(n);
    if (!k) continue;
    out.add(k);
    for (const group of RELATIONS) {
      const keys = group.map(soundKey);
      if (keys.some((g) => g === k || (k.length >= 4 && sim(g, k) >= 0.8))) keys.forEach((g) => g && out.add(g));
    }
  }
  return [...out];
}

/** 0..1: how well a saved contact name matches what you said. */
export function scoreName(name: string, variants: string[]): number {
  const nk = soundKey(name);
  if (!nk) return 0;
  const words = nk.split(' ');
  let best = 0;
  for (const v of variants) {
    if (nk === v) return 1;
    if (words.includes(v) || (v.includes(' ') && nk.includes(v))) best = Math.max(best, 0.93);
    else if (v.length >= 4 && nk.includes(v)) best = Math.max(best, 0.86);
    else for (const w of [nk, ...words]) if (w.length >= 2 && v.length >= 2) best = Math.max(best, sim(w, v) * 0.92);
  }
  return best;
}

