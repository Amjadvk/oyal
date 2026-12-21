// Oyal AI relay — forwards AI-provider requests from a fixed US location, because some
// providers (notably Gemini) reject requests egressing from certain Cloudflare locations.
// Only allow-listed HTTPS hosts can be reached, and every call needs the shared secret.

interface Env {
  RELAY_SECRET: string;
}

const ALLOWED_HOSTS = new Set([
  'generativelanguage.googleapis.com',
  'api.openai.com',
  'api.anthropic.com',
  'openrouter.ai',
  'api.groq.com',
]);

const DROP_HEADERS = new Set(['host', 'x-relay-secret', 'x-relay-target', 'cf-connecting-ip', 'x-forwarded-for', 'x-real-ip', 'content-length']);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    // Diagnostic: which location does the relay run in, and what does Gemini say about it? (no secrets involved)
    if (url.pathname === '/diag') {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=diagnostic-invalid-key');
      const body = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
      return Response.json({ placement: req.headers.get('cf-placement'), colo: (req.cf as { colo?: string } | undefined)?.colo, gemini: body.error?.message ?? r.status });
    }

    if (url.pathname !== '/relay') return new Response('Not found', { status: 404 });
    if (!env.RELAY_SECRET || req.headers.get('x-relay-secret') !== env.RELAY_SECRET) return new Response('Unauthorized', { status: 401 });

    let target: URL;
    try {
      target = new URL(req.headers.get('x-relay-target') ?? '');
    } catch {
      return new Response('Bad target', { status: 400 });
    }
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) return new Response('Target not allowed', { status: 403 });

    const headers = new Headers();
    req.headers.forEach((v, k) => {
      if (!DROP_HEADERS.has(k.toLowerCase()) && !k.toLowerCase().startsWith('cf-')) headers.set(k, v);
    });
    const res = await fetch(target, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer(),
    });
    return new Response(res.body, {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
    });
  },
};
