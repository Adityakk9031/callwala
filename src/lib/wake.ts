// "Hey Callwala" wake word with Picovoice Porcupine (on-device). Listens only while the app is open
// and you've turned Hands-free on in Settings; it pauses while you're talking to Callwala.
// A custom "Hey Callwala" model is a .ppn file you train free at console.picovoice.ai and import in Settings;
// without one, a built-in word (e.g. "Jarvis") is used.
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { BuiltinWake } from './settings';

type Manager = { start(): Promise<boolean>; stop(): Promise<boolean>; delete(): Promise<void> };

function porcupine(): any | null {
  if (Platform.OS === 'web') return null;
  try { return require('@picovoice/porcupine-react-native'); } catch { return null; }
}

export const wakeSupported = () => !!porcupine();

export function useWakeWord(opts: {
  enabled: boolean;
  accessKey: string;
  keywordPath?: string;
  builtin: BuiltinWake;
  paused: boolean;
  onWake: () => void;
}) {
  const [status, setStatus] = useState<'off' | 'listening' | 'paused' | 'error'>('off');
  const [error, setError] = useState<string | null>(null);
  const mgr = useRef<Manager | null>(null);
  const onWake = useRef(opts.onWake);
  onWake.current = opts.onWake;
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);

  // Create / destroy the engine when settings change.
  useEffect(() => {
    const P = porcupine();
    if (!opts.enabled || !opts.accessKey || !P) { setStatus('off'); return; }
    let cancelled = false;
    (async () => {
      try {
        const detected = () => onWake.current();
        const onErr = (e: any) => { setError(String(e?.message ?? e)); setStatus('error'); };
        const m: Manager = opts.keywordPath
          ? await P.PorcupineManager.fromKeywordPaths(opts.accessKey, [opts.keywordPath], detected, onErr)
          : await P.PorcupineManager.fromBuiltInKeywords(opts.accessKey, [opts.builtin], detected, onErr);
        if (cancelled) { await m.delete(); return; }
        mgr.current = m;
        setError(null);
        setStatus('paused');
      } catch (e: any) {
        setError(e?.message ?? String(e));
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
      const m = mgr.current;
      mgr.current = null;
      if (m) void m.stop().catch(() => {}).then(() => m.delete().catch(() => {}));
    };
  }, [opts.enabled, opts.accessKey, opts.keywordPath, opts.builtin]);

  // Start/stop the mic around conversations and when the app goes to the background.
  useEffect(() => {
    const m = mgr.current;
    if (!m) return;
    const shouldListen = !opts.paused && appActive;
    if (shouldListen) void m.start().then(() => setStatus('listening')).catch((e) => { setError(String(e?.message ?? e)); setStatus('error'); });
    else void m.stop().then(() => setStatus('paused')).catch(() => {});
  }, [opts.paused, appActive, status === 'off']);

  return { status, error };
}
