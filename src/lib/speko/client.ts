// Minimal Speko REST client using only fetch — works in React Native and Node.
// The API key is only ever placed in the Authorization header to api.speko.dev. Never logged.

export const SPEKO_BASE = 'https://api.speko.dev';

export class SpekoError extends Error {
  constructor(public status: number, public body: unknown, public path: string) {
    super(SpekoError.describe(status, body, path));
  }
  get code(): string | undefined {
    const b = this.body as any;
    return b?.code ?? b?.error?.code ?? (typeof b?.error === 'string' ? b.error : undefined);
  }
  static describe(status: number, body: unknown, path: string) {
    const b = body as any;
    const msg = b?.message ?? b?.error?.message ?? (typeof body === 'string' ? body : JSON.stringify(body));
    const code = b?.code ?? b?.error?.code;
    return `${code ? code + ': ' : ''}${msg} (HTTP ${status} on ${path})`;
  }
}

/** Friendly explanations for errors the docs say the dial endpoint can return. */
export function friendlyError(e: unknown): string {
  if (e instanceof SpekoError) {
    switch (e.code) {
      case 'POOL_DIAL_CAP_REACHED':
        return 'The shared Speko number hit its limit (10 calls/hour, 30/day). Not charged — try again later.';
      case 'DESTINATION_REQUIRES_CARD':
        return 'Calls to this country need a one-time $5+ top-up on your Speko account.';
      case 'DESTINATION_NOT_ALLOWED':
        return 'Speko does not allow calls to this destination.';
      case 'PHONE_NUMBER_KYB_REQUIRED':
        return 'Speko needs business verification on your account before outbound calls.';
      case 'OUTBOUND_RATE_LIMITED':
        return 'Too many calls at once. Wait a minute and retry.';
      case 'MISSING_TEMPLATE_VARIABLES':
        return 'Internal error: a prompt variable was missing. ' + e.message;
    }
    if (e.status === 401 || e.status === 403) return 'Speko rejected the API key. Check it in Settings. ' + e.message;
    if (e.status === 402) return 'Not enough Speko credit. ' + e.message;
    return e.message;
  }
  if (e instanceof Error) {
    if (/Network request failed|Failed to fetch/i.test(e.message))
      return 'Network error reaching Speko. Check your connection.';
    return e.message;
  }
  return String(e);
}

export type Speko = ReturnType<typeof makeClient>;

export function makeClient(apiKey: string, fetchImpl: typeof fetch = fetch) {
  async function req<T = any>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const res = await fetchImpl(SPEKO_BASE + path, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* keep raw text */
    }
    if (!res.ok) throw new SpekoError(res.status, parsed, `${method} ${path}`);
    return parsed as T;
  }
  return { req };
}

export function randomKey(prefix = 'callwala') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
