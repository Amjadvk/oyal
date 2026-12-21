const TOKEN_KEY = 'oyal.token';
const OUTBOX_KEY = 'oyal.outbox';

export const auth = {
  get token() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string | null) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* noop */
    }
  },
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const t = auth.token;
  if (t) headers.authorization = `Bearer ${t}`;
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/') && !path.startsWith('/ai/')) onUnauthorized();
    throw new ApiError((data as { error?: string })?.error ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

/* ───────── offline-tolerant write queue ───────── */

interface Op {
  key: string; // coalescing key: method + path
  method: 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
}

let outbox: Op[] = (() => {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]');
  } catch {
    return [];
  }
})();

export const pendingWrites = () => outbox.length;

const listeners = new Set<(n: number) => void>();
export const onOutbox = (fn: (n: number) => void) => {
  listeners.add(fn);
  fn(outbox.length);
  return () => {
    listeners.delete(fn);
  };
};

function persist() {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  } catch {
    // Quota (e.g. large photo thumbs) — keep the queue in memory only.
  }
  listeners.forEach((l) => l(outbox.length));
}

let flushing = false;
export async function flush() {
  if (flushing || !auth.token) return;
  flushing = true;
  try {
    while (outbox.length) {
      const op = outbox[0];
      try {
        await api(op.path, { method: op.method, body: op.body });
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) {
          // Permanent failure — drop it so the queue doesn't jam.
          console.warn('Dropping op', op.path, e.message);
        } else break;
      }
      outbox.shift();
      persist();
    }
  } finally {
    flushing = false;
  }
}

export function enqueue(method: 'PUT' | 'DELETE', path: string, body?: unknown) {
  const key = path; // latest write to a resource wins (PUT or DELETE)
  outbox = outbox.filter((o) => o.key !== key);
  outbox.push({ key, method, path, body });
  persist();
  void flush();
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flush());
  setInterval(() => void flush(), 20_000);
}
