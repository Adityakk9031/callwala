// Talk to Callwala using Speko's own speech models (same API key):
//   mic (expo-audio PCM stream → WAV, auto-stops when you stop talking) → POST /v1/transcribe
//   replies → POST /v1/synthesize → played through the speaker (falls back to the phone's TTS).
import { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { phoneBusy, releaseAudio } from './alarm';
import { tr } from './lang';
import { createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioStream } from 'expo-audio';
import * as FS from 'expo-file-system/legacy';
import { LiveStt, toInt16 } from './stt';

export type VoiceState = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

const SPEKO = 'https://api.speko.dev';
// The same natural Hindi/English ElevenLabs voice Speko uses on Callwala's phone calls.
const TTS_MODEL = 'elevenlabs:eleven_v4_turbo';
const TTS_VOICE = '1LdBU508nR8vgkGDFHqP';
const hasDevanagari = (t: string) => /[ऀ-ॿ]/.test(t);
const RATE = 16000;
const MIN_SPEECH_RMS = 0.006; // never treat anything quieter than this as speech
const SILENCE_MS = 3500; // stop this long after you stop talking (pauses mid-sentence are fine)
const SILENCE_DONE_MS = 2500; // …shorter when the live transcript says your sentence is finished
const MIN_LISTEN_MS = 3000; // always listen at least this long
const NO_SPEECH_MS = 10000; // stop if you never start talking
const NO_VAD_MS = 20000; // devices where level detection doesn't work: listen this long (tap to send sooner)
const MAX_MS = 45000;

// ---------- small helpers ----------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes: Uint8Array) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    out += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)] +
      (b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]) + (c === undefined ? '=' : B64[c & 63]);
  }
  return out;
}

function wavFromPcm16(pcm: Uint8Array, rate: number) {
  const h = new DataView(new ArrayBuffer(44));
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); h.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE'); w(12, 'fmt ');
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, rate, true);
  h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(h.buffer), 0);
  out.set(pcm, 44);
  return out;
}

/** Loudness 0..1 of a PCM buffer. Handles int16 and float32 (some Android devices deliver float). */
function rms(buf: ArrayBuffer) {
  if (!buf || !buf.byteLength) return 0;
  if (buf.byteLength % 4 === 0) {
    const f = new Float32Array(buf);
    let ok = true, sum = 0;
    for (let i = 0; i < f.length; i += 4) { const x = f[i]; if (!(x >= -1.01 && x <= 1.01)) { ok = false; break; } sum += x * x; }
    if (ok && sum > 0) return Math.sqrt(sum / Math.ceil(f.length / 4));
  }
  const v = new Int16Array(buf.byteLength - (buf.byteLength % 2) ? buf.slice(0, buf.byteLength - (buf.byteLength % 2)) : buf);
  let sum = 0;
  for (let i = 0; i < v.length; i += 2) sum += v[i] * v[i];
  return v.length ? Math.sqrt(sum / Math.ceil(v.length / 2)) / 32768 : 0;
}

/** Parse Speko's transcribe SSE body: prefer the `done` event's text, else the last transcript. */
function transcriptFromSSE(body: string) {
  let last = '';
  let done = '';
  let error = '';
  let event = '';
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) {
      try {
        const d = JSON.parse(line.slice(5).trim());
        if (event === 'transcript' && typeof d.text === 'string') last = d.text;
        if (event === 'done') done = d.text ?? d.transcript ?? d.result?.text ?? '';
        if (event === 'error') error = d.error ?? d.message ?? 'Transcription failed';
      } catch { /* ignore */ }
    }
  }
  if (!done && !last && error) throw new Error(error);
  return (done || last).trim();
}

// ---------- hook ----------

export function useVoice(opts: { apiKey: string; lang: string; onFinal: (text: string) => void }) {
  const [state, setState] = useState<VoiceState>('idle');
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const onFinal = useRef(opts.onFinal);
  onFinal.current = opts.onFinal;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const rec = useRef({ active: false, started: 0, lastVoice: 0, heard: false, finishing: false, buffers: 0, floor: 0, floorN: 0 });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stt = useRef<LiveStt | null>(null);
  const aborted = useRef(false); // Stop was tapped: drop whatever comes back
  const player = useRef<ReturnType<typeof createAudioPlayer> | null>(null);

  const { stream } = useAudioStream({
    sampleRate: RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer: (b) => {
      if (!rec.current.active) return;
      const c = rec.current;
      c.buffers++;
      stt.current?.send(toInt16(b.data));
      const r = rms(b.data);
      setLevel(r);
      // Background noise = the QUIETEST level seen (so your own voice never raises it).
      c.floor = c.floorN === 0 ? r : Math.min(c.floor * 1.002 + 0.0001, Math.max(r, c.floor * 0.98));
      c.floorN++;
      const threshold = Math.max(MIN_SPEECH_RMS, c.floor * 1.8);
      if (r > threshold) { c.heard = true; c.lastVoice = Date.now(); }
    },
  });

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    player.current?.remove();
  }, []);

  const finish = useCallback(async (cancel = false) => {
    const r = rec.current;
    if (!r.active || r.finishing) return;
    r.finishing = true;
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    let uri = '';
    try { uri = (await stream.stopFileRecordingAsync()).uri; } catch { /* nothing recorded */ }
    try { stream.stop(); } catch { /* already stopped */ }
    releaseAudio();
    r.active = false;
    r.finishing = false;
    setLevel(0);
    // Always send what was recorded: the level detector is only used to stop early, never to discard.
    if (cancel || !uri) {
      stt.current?.close();
      stt.current = null;
      setState('idle');
      if (!cancel) setError("The microphone didn't record anything. Close other apps using the mic and try again.");
      return;
    }
    setState('transcribing');
    // Fast path: the live transcript, finished ~0.3 s after you stopped.
    const live = stt.current;
    stt.current = null;
    if (live && !live.failed) {
      const text = await live.finish(4000);
      if (text || (live.ready && !live.failed)) {
        void FS.deleteAsync(uri, { idempotent: true });
        setState('idle');
        setPartial(text);
        if (aborted.current) return;
        if (text) onFinal.current(text);
        else setError("I didn't catch that. Tap the mic and speak a little louder.");
        return;
      }
    } else live?.close();
    // Fallback: upload the recording.
    try {
      const { apiKey, lang } = optsRef.current;
      const upload = FS.uploadAsync(`${SPEKO}/v1/transcribe`, uri, {
        httpMethod: 'POST',
        uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'audio/wav',
          'x-speko-intent': JSON.stringify({ language: lang, optimizeFor: 'latency' }),
        },
      });
      // Never wait forever on the network.
      const res = await Promise.race([
        upload,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Speech-to-text took too long. Check your internet and try again.')), 30000)),
      ]);
      void FS.deleteAsync(uri, { idempotent: true });
      if (res.status >= 400) {
        let msg = `Speko speech-to-text error (HTTP ${res.status})`;
        try { const j = JSON.parse(res.body); msg = j.error ?? msg; } catch { /* keep */ }
        throw new Error(res.status === 401 ? 'Speko rejected the API key. Check it in Settings.' : msg);
      }
      const text = transcriptFromSSE(res.body);
      setState('idle');
      if (aborted.current) return;
      setPartial(text);
      if (text) onFinal.current(text);
      else setError("I didn't catch that. Tap the mic and speak a little louder.");
    } catch (e: any) {
      setState('idle');
      setError(e?.message ?? String(e));
    }
  }, [stream]);

  const listen = useCallback(async () => {
    setError(null);
    setPartial('');
    aborted.current = false;
    try { void Speech.stop(); } catch { /* no TTS engine */ }
    try { player.current?.pause(); } catch { /* no player */ }
    if (!optsRef.current.apiKey) { setError('Add your Speko API key in Settings first.'); return; }
    if (rec.current.active) return;
    if (phoneBusy() || callActive) { setError(tr("You're on a call. Talk to me when it's over.", 'अभी कॉल चल रही है। कॉल खत्म होने पर बोलिए।')); return; }
    // Ask with Android's own dialog first (most reliable), then let expo-audio confirm.
    try {
      if (Platform.OS === 'android') {
        const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
          title: 'Microphone', message: 'Callwala needs the microphone so you can talk to it.', buttonPositive: 'Allow',
        });
        if (r !== PermissionsAndroid.RESULTS.GRANTED) {
          setError(r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
            ? 'Microphone is blocked. Open Android Settings → Apps → Callwala → Permissions → Microphone → Allow.'
            : 'Callwala needs the microphone to hear you. Tap the mic again and choose Allow.');
          return;
        }
      }
      const perm = await requestRecordingPermissionsAsync().catch(() => ({ granted: true }));
      if (!perm.granted) { setError('Allow microphone access for Callwala in Android settings.'); return; }
    } catch (e: any) {
      setError(`Microphone permission error: ${e?.message ?? e}`);
      return;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true } as any).catch(() => {});
      setState('listening');
      await new Promise((r) => setTimeout(r, 150)); // let the wake word release the mic
      // Open the live speech-to-text socket first; audio is buffered until it's ready.
      try { stt.current?.close(); stt.current = Platform.OS === 'web' ? null : new LiveStt(optsRef.current.apiKey, (t) => setPartial(t)); } catch { stt.current = null; }
      await stream.start();
      await stream.startFileRecordingAsync({ format: 'wav' });
      const now = Date.now();
      rec.current = { active: true, started: now, lastVoice: now, heard: false, finishing: false, buffers: 0, floor: 0, floorN: 0 };
      timer.current = setInterval(() => {
        const r = rec.current;
        const t = Date.now();
        if (!r.active) return;
        // Stop ~2.5 s after you finish talking. If level detection doesn't work on this phone,
        // listen up to 20 s (tap the mic to send sooner). Never stop in the first 3 s.
        const elapsed = t - r.started;
        if (elapsed < MIN_LISTEN_MS) return;
        const vadWorks = r.buffers > 5;
        const quiet = t - r.lastVoice;
        const done = stt.current?.settled() && t - stt.current.lastChange > 1000;
        if (vadWorks && r.heard && (quiet > SILENCE_MS || (done && quiet > SILENCE_DONE_MS))) void finish();
        else if (vadWorks && !r.heard && elapsed > NO_SPEECH_MS) void finish();
        else if (!vadWorks && elapsed > NO_VAD_MS) void finish();
        else if (elapsed > MAX_MS) void finish();
      }, 150);
    } catch (e: any) {
      rec.current.active = false;
      stt.current?.close();
      stt.current = null;
      try { stream.stop(); } catch { /* ignore */ }
      setState('idle');
      setError(`Microphone error: ${e?.message ?? e}`);
    }
  }, [stream, finish]);

  /** Stop listening now and send what was said. */
  const stop = useCallback(() => { void finish(); }, [finish]);

  /** Speak with Speko's voice (natural, Hindi/English); falls back to the phone's voice. */
  const speak = useCallback(async (text: string, lang: string) => {
    if (!text.trim()) return;
    // Never use the speaker while a phone call is ringing or running (Callwala's call may ring this phone).
    if (phoneBusy() || callActive) return;
    setState('speaking');
    try {
      const { apiKey } = optsRef.current;
      if (!apiKey || Platform.OS === 'web') throw new Error('no speko');
      const res = await fetch(`${SPEKO}/v1/synthesize`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          // Language from the text itself: Devanagari → Hindi voice settings, otherwise Indian English.
          intent: { language: hasDevanagari(text) ? 'hi-IN' : lang.startsWith('en') ? lang : 'en-IN', optimizeFor: 'latency' },
          model: TTS_MODEL,
          voice: TTS_VOICE,
          workload: 'conversation',
        }),
      });
      if (!res.ok) throw new Error(`TTS ${res.status}`);
      const fmt = res.headers.get('x-speko-audio-format') ?? res.headers.get('content-type') ?? '';
      const bytes = new Uint8Array(await res.arrayBuffer());
      const rate = Number(/rate=(\d+)/.exec(fmt)?.[1] ?? 24000);
      const isPcm = /pcm/.test(fmt);
      const file = `${FS.cacheDirectory}callwala-reply.${isPcm || /wav/.test(fmt) ? 'wav' : 'mp3'}`;
      await FS.writeAsStringAsync(file, toBase64(isPcm ? wavFromPcm16(bytes, rate) : bytes), { encoding: FS.EncodingType.Base64 });
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true } as any).catch(() => {});
      player.current?.remove();
      const p = createAudioPlayer({ uri: file });
      player.current = p;
      await new Promise<void>((resolve) => {
        const sub = p.addListener('playbackStatusUpdate', (st: any) => { if (st.didJustFinish) { sub.remove(); resolve(); } });
        setTimeout(resolve, Math.max(4000, (bytes.length / (rate * 2)) * 1000 + 1500)); // safety
        p.play();
      });
      p.remove(); // let go of audio focus right away
      if (player.current === p) player.current = null;
    } catch {
      await new Promise<void>((resolve) => Speech.speak(text, { language: lang, onDone: resolve, onStopped: resolve, onError: () => resolve() }));
    } finally {
      releaseAudio();
      setState('idle');
    }
  }, []);

  const setThinking = useCallback((on: boolean) => setState(on ? 'thinking' : 'idle'), []);

  /** Stop everything now: listening, understanding or thinking. Nothing is sent. */
  const abort = useCallback(() => {
    aborted.current = true;
    if (rec.current.active) void finish(true);
    try { void Speech.stop(); } catch { /* no TTS engine */ }
    try { player.current?.pause(); } catch { /* no player */ }
    setPartial('');
    setState('idle');
  }, [finish]);

  return { state, level, partial, error, listen, stop, abort, speak, setThinking, setError };
}

/** "yes / haan / go ahead" vs "no / cancel" for spoken confirmation. */
/** Set while one of Callwala's calls is running: no speaking or listening then. */
let callActive = false;
export function setCallActive(on: boolean) { callActive = on; }

export function yesNo(text: string): 'yes' | 'no' | null {
  const t = text.toLowerCase();
  if (/\b(no|nope|cancel|stop|don'?t|mat|nahi|nahin|ruk)\b|नहीं|मत/.test(t)) return 'no';
  if (/\b(yes|yeah|yep|ok|okay|sure|go|go ahead|do it|start|haan|ha|han|haa|theek|thik|kar do|karo)\b|हाँ|हां|ठीक|करो/.test(t)) return 'yes';
  return null;
}
