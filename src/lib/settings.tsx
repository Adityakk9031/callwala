import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteSecret, getSecret, setSecret } from './secure';

export type MockScenario = 'done' | 'transfer_missed' | 'transfer_answered' | 'no_answer' | 'language_mismatch';
export type VoiceLang = 'en-IN' | 'hi-IN' | 'en-US';
export type BuiltinWake = 'jarvis' | 'computer' | 'porcupine' | 'bumblebee';

export interface Settings {
  // secrets (SecureStore)
  apiKey: string;
  ownerPhone: string; // the "Take over" number
  placesKey: string; // Google Places API key (business search)
  picovoiceKey: string; // Picovoice AccessKey (wake word)
  // profile
  ownerName: string;
  car: string; // e.g. "Mercedes-Benz CLA (sedan), white"
  homeArea: string; // e.g. "Koramangala, Bengaluru" — used when GPS is off
  aboutMe: string; // anything else the agent may use
  shareMyNumber: boolean; // agent may give ownerPhone if a business asks for a contact number
  // assistant
  voiceLang: VoiceLang; // what YOU speak to Callwala in
  speakReplies: boolean;
  autoListen: boolean; // start listening when the app opens (also used by the Assist gesture)
  wakeEnabled: boolean;
  wakeKeywordPath: string; // custom "Hey Callwala" .ppn copied into app storage
  wakeBuiltin: BuiltinWake; // fallback when no custom .ppn
  maxCallsPerTask: number;
  // demo: when set, every outbound call goes to this number (the app still shows the real place)
  demoNumber: string;
  // dev
  mockMode: boolean;
  mockScenario: MockScenario;
}

const SECRET_KEYS = ['apiKey', 'ownerPhone', 'placesKey', 'picovoiceKey'] as const;
type SecretKey = (typeof SECRET_KEYS)[number];
const secretId = (k: SecretKey) => `callwala.${k}`;
const PREFS = 'callwala.prefs.v1';

// Built-in values (EXPO_PUBLIC_*). The owner's personal build may ship with their Speko key (an EAS
// "sensitive" env var set by the owner, never committed). Otherwise the assistant asks for it once in chat.
const ENV = {
  apiKey: process.env.EXPO_PUBLIC_SPEKO_API_KEY ?? '',
  placesKey: __DEV__ ? process.env.EXPO_PUBLIC_GOOGLE_PLACES_KEY ?? '' : '',
  picovoiceKey: __DEV__ ? process.env.EXPO_PUBLIC_PICOVOICE_KEY ?? '' : '',
  ownerName: process.env.EXPO_PUBLIC_OWNER_NAME ?? '',
  ownerPhone: process.env.EXPO_PUBLIC_TRANSFER_TO_NUMBER ?? '',
  callTo: process.env.EXPO_PUBLIC_CALL_TO_NUMBER ?? '',
};
export const DEFAULT_CALL_TO = ENV.callTo;

export const DEFAULTS: Settings = {
  apiKey: '',
  ownerPhone: '',
  placesKey: '',
  picovoiceKey: '',
  ownerName: '',
  car: '',
  homeArea: '',
  aboutMe: '',
  shareMyNumber: false,
  voiceLang: 'en-IN',
  speakReplies: true,
  autoListen: false,
  wakeEnabled: false,
  wakeKeywordPath: '',
  wakeBuiltin: 'jarvis',
  maxCallsPerTask: 3,
  demoNumber: '',
  mockMode: false,
  mockScenario: 'done',
};
const PREFS_VERSION = 2;

interface Ctx {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<void>;
  clearKey: () => Promise<void>;
}

const SettingsContext = createContext<Ctx | null>(null);

// A module-level copy so non-React code (notifications, task runner) can read the latest settings.
let current: Settings = DEFAULTS;
export const getSettings = () => current;

/** Load settings from storage without React (used by the background job runner too). */
export async function loadSettings(): Promise<Settings> {
  const secrets = await Promise.all(SECRET_KEYS.map((k) => getSecret(secretId(k)).catch(() => null)));
  const prefsRaw = await AsyncStorage.getItem(PREFS).catch(() => null);
  const prefs = prefsRaw ? JSON.parse(prefsRaw) : {};
  if (prefs.v !== PREFS_VERSION) { prefs.mockMode = false; prefs.v = PREFS_VERSION; } // v1.2: live by default
  const s: Settings = { ...DEFAULTS, ...prefs, ownerName: prefs.ownerName || ENV.ownerName };
  SECRET_KEYS.forEach((k, i) => { (s as any)[k] = secrets[i] || (ENV as any)[k] || ''; });
  current = s;
  return s;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      const s = await loadSettings();
      setSettings(s);
      setLoaded(true);
    })();
  }, []);

  const update = useCallback(async (patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      for (const k of SECRET_KEYS) {
        const v = patch[k];
        if (v !== undefined) void (v ? setSecret(secretId(k), v) : deleteSecret(secretId(k)));
      }
      const prefs: any = { ...next, v: PREFS_VERSION };
      for (const k of SECRET_KEYS) delete prefs[k];
      void AsyncStorage.setItem(PREFS, JSON.stringify(prefs));
      current = next;
      return next;
    });
  }, []);

  const clearKey = useCallback(async () => {
    await deleteSecret(secretId('apiKey'));
    setSettings((p) => (current = { ...p, apiKey: '' }));
  }, []);

  const value = useMemo(() => ({ settings, loaded, update, clearKey }), [settings, loaded, update, clearKey]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings outside SettingsProvider');
  return ctx;
}
