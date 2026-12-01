// Read-only access to the phone's contacts: the picker, and search by name for voice commands.
import { Platform } from 'react-native';
import { Contact, ContactField, requestPermissionsAsync } from 'expo-contacts';
import { toE164 } from './format';
import { scoreName, soundKey, variantsOf } from './names';

export const canPickContacts = Platform.OS !== 'web';

export interface PickedContact {
  name: string;
  numbers: { label: string; number: string }[]; // normalised toward E.164, de-duplicated
}

function cleanNumbers(phones: any[] | undefined) {
  const seen = new Set<string>();
  const numbers: PickedContact['numbers'] = [];
  for (const p of phones ?? []) {
    const raw = String(p?.number ?? '').trim();
    if (!raw) continue;
    const n = toE164(raw);
    if (seen.has(n)) continue;
    seen.add(n);
    numbers.push({ label: String(p?.label ?? 'phone'), number: n });
  }
  return numbers;
}

async function ensurePermission() {
  const perm = await requestPermissionsAsync();
  if (!perm.granted) throw new Error('Allow Contacts access in Android settings to use your contacts.');
}

/** Opens the system contact picker. Returns null if cancelled. */
export async function pickContact(): Promise<PickedContact | null> {
  await ensurePermission();
  const c = await Contact.presentPicker();
  if (!c) return null;
  const [name, phones] = await Promise.all([c.getFullName().catch(() => ''), c.getPhones().catch(() => [])]);
  return { name: name?.trim() || 'Contact', numbers: cleanNumbers(phones) };
}

let cache: { at: number; list: PickedContact[] } | null = null;
async function allContacts(): Promise<PickedContact[]> {
  if (cache && Date.now() - cache.at < 120_000) return cache.list;
  const found = await Contact.getAllDetails([ContactField.FULL_NAME, ContactField.PHONES] as const).catch(() => []);
  const list = (found as any[])
    .map((d) => ({ name: String(d.fullName ?? '').trim(), numbers: cleanNumbers(d.phones) }))
    .filter((c) => c.name && c.numbers.length);
  cache = { at: Date.now(), list };
  return list;
}

/**
 * Voice commands like "call Ravi car wash" or "मम्मी को कॉल करो": best matches by name (sound-alike),
 * with at least one number. `aliases` are other spellings the planner suggested ("Mummy", "Mom").
 * `strict` (for business types like "salon") only accepts whole-word matches.
 */
export async function findContacts(query: string, limit = 5, aliases: string[] = [], strict = false): Promise<PickedContact[]> {
  if (!canPickContacts || !query.trim()) return [];
  await ensurePermission();
  const variants = variantsOf([query, ...aliases]);
  if (!variants.length) return [];
  const min = strict ? 0.9 : 0.72;
  const direct = [query, ...aliases].map(soundKey).filter(Boolean);
  const scored = (await allContacts())
    // What you actually said beats a family-word synonym ("Mummy" before "Mom").
    .map((c) => ({ c, s: Math.max(scoreName(c.name, direct), 0.97 * scoreName(c.name, variants)) }))
    .filter((x) => x.s >= min)
    .sort((a, b) => b.s - a.s || a.c.name.length - b.c.name.length);
  return scored.slice(0, limit).map((x) => x.c);
}
