// Tiny in-app event bus: lets the wake word, the Assist gesture and notifications ask the assistant to listen.
type Fn = () => void;
const listeners = new Set<Fn>();
let pending = false;

/** Ask the assistant screen to start listening (queued until it mounts). */
export function requestListen() {
  if (listeners.size) listeners.forEach((l) => l());
  else pending = true;
}

export function onListenRequest(fn: Fn) {
  listeners.add(fn);
  if (pending) { pending = false; setTimeout(fn, 300); }
  return () => { listeners.delete(fn); };
}

// Whether the assistant is busy with the mic/speaker, so the wake word pauses.
let busy = false;
const busyListeners = new Set<(b: boolean) => void>();
export function setVoiceBusy(b: boolean) { if (b !== busy) { busy = b; busyListeners.forEach((l) => l(b)); } }
export function onVoiceBusy(fn: (b: boolean) => void) { busyListeners.add(fn); fn(busy); return () => { busyListeners.delete(fn); }; }
