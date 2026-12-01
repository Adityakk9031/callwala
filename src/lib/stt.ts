// Live speech-to-text over Speko Router's WebSocket. No React Native imports (testable in Node).

/** PCM16 bytes for the live STT socket (some Android devices hand us float32 even when asked for int16). */
export function toInt16(buf: ArrayBuffer): ArrayBuffer {
  if (buf.byteLength % 4 === 0 && buf.byteLength >= 64) {
    const f = new Float32Array(buf);
    let floaty = true, nonZero = false;
    for (let i = 0; i < f.length; i += 8) { const x = f[i]; if (!(x >= -1.01 && x <= 1.01)) { floaty = false; break; } if (x !== 0) nonZero = true; }
    if (floaty && nonZero) {
      const out = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767)));
      return out.buffer;
    }
  }
  return buf.byteLength % 2 ? buf.slice(0, buf.byteLength - 1) : buf;
}

/**
 * Live speech-to-text over Speko Router's WebSocket (wss://router.speko.dev/v1/stt/stream).
 * Audio is streamed WHILE you talk, so the text is ready ~0.3 s after you stop
 * (the upload path needs the whole clip again: ~1.3 s + its length).
 * The language is auto-detected: Hindi, English and Hinglish all work.
 */
export class LiveStt {
  private ws: WebSocket;
  ready = false;
  private queue: ArrayBuffer[] = [];
  private finals: string[] = [];
  private partial = '';
  private commitWanted = false;
  private waiters: ((t: string) => void)[] = [];
  failed = false;
  lastChange = Date.now();

  constructor(apiKey: string, private onText: (t: string) => void) {
    const id = `cw-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    // React Native's WebSocket accepts headers as the 3rd argument.
    this.ws = new (WebSocket as any)('wss://router.speko.dev/v1/stt/stream', null, {
      headers: { Authorization: `Bearer ${apiKey}`, 'Idempotency-Key': id },
    });
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => {
      this.ws.send(JSON.stringify({
        type: 'session.configure',
        routing: { mode: 'auto', objective: 'latency' },
        audio: { encoding: 'pcm_s16le', sample_rate_hz: 16000, channels: 1 },
      }));
    };
    this.ws.onmessage = (e: any) => {
      let d: any;
      try { d = JSON.parse(typeof e.data === 'string' ? e.data : ''); } catch { return; }
      if (d.type === 'session.ready') {
        this.ready = true;
        for (const q of this.queue) this.ws.send(q);
        this.queue = [];
        if (this.commitWanted) this.commit();
      } else if (d.type === 'transcript.delta') {
        this.partial = String(d.text ?? '');
        this.lastChange = Date.now();
        this.onText(this.text());
      } else if (d.type === 'transcript.final') {
        if (d.text) this.finals.push(String(d.text));
        this.partial = '';
        this.lastChange = Date.now();
        this.onText(this.text());
        if (d.commit_id === 'end') this.resolve();
      } else if (d.type === 'error') {
        this.failed = true;
        this.resolve();
      } else if (d.type === 'session.closed') {
        this.resolve();
      }
    };
    this.ws.onerror = () => { this.failed = true; this.resolve(); };
    this.ws.onclose = () => { if (!this.ready) this.failed = true; this.resolve(); };
  }

  text() { return [...this.finals, this.partial].join(' ').replace(/\s+/g, ' ').trim(); }
  /** True when everything you said so far has been finalised (you're probably done talking). */
  settled() { return !this.partial && this.finals.length > 0; }

  send(buf: ArrayBuffer) {
    if (this.failed) return;
    if (this.ready) { try { this.ws.send(buf); } catch { this.failed = true; } }
    else if (this.queue.length < 900) this.queue.push(buf); // ~45 s buffered while connecting
  }

  private commit() {
    try { this.ws.send(JSON.stringify({ type: 'input.commit', commit_id: 'end' })); } catch { this.failed = true; this.resolve(); }
  }

  private resolve() {
    const t = this.text();
    const w = this.waiters;
    this.waiters = [];
    w.forEach((f) => f(t));
  }

  /** You stopped talking: ask for the last words and return the whole transcript. */
  finish(timeoutMs = 4000): Promise<string> {
    return new Promise((resolve) => {
      if (this.failed) return resolve(this.text());
      const timer = setTimeout(() => resolve(this.text()), timeoutMs);
      this.waiters.push((t) => { clearTimeout(timer); resolve(t); });
      if (this.ready) this.commit();
      else this.commitWanted = true;
    }).then((t) => { this.close(); return t as string; });
  }

  close() {
    try { this.ws.send(JSON.stringify({ type: 'session.close' })); } catch { /* closed */ }
    setTimeout(() => { try { this.ws.close(); } catch { /* closed */ } }, 1500);
  }
}

