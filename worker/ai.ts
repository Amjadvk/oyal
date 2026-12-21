// Provider-neutral AI layer. Every provider is called with raw fetch so the
// Worker stays tiny and any OpenAI-compatible endpoint (Ollama, Together,
// Mistral, xAI, DeepSeek…) works through the "custom" provider.

export type Provider =
  | 'cloudflare'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'custom';

export interface AIConfig {
  provider: Provider;
  model: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  image?: { mime: string; b64: string };
}

export interface CompleteOpts {
  system: string;
  messages: ChatMsg[];
  json?: boolean;
  maxTokens?: number;
}

const OPENAI_COMPAT_BASE: Partial<Record<Provider, string>> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
};

export const CLOUDFLARE_MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/google/gemma-3-12b-it',
];

// Hosts that are reached through the US relay (see relay/). Providers such as Gemini reject
// requests that leave Cloudflare from unsupported regions (e.g. Hong Kong), which happens
// whenever a user's request is routed through one of those data centers.
const RELAYED_HOSTS = new Set(['generativelanguage.googleapis.com', 'api.openai.com', 'api.anthropic.com', 'openrouter.ai', 'api.groq.com']);

type RelayEnv = Env & { RELAY_URL?: string; RELAY_SECRET?: string };

export async function providerFetch(env: Env, url: string, init: RequestInit = {}): Promise<Response> {
  if (!init.signal) init = { ...init, signal: AbortSignal.timeout(40_000) };
  const { RELAY_URL, RELAY_SECRET } = env as RelayEnv;
  if (RELAY_URL && RELAY_SECRET && RELAYED_HOSTS.has(new URL(url).hostname)) {
    const headers = new Headers(init.headers);
    headers.set('x-relay-secret', RELAY_SECRET);
    headers.set('x-relay-target', url);
    headers.set('user-agent', 'oyal-worker/1.0');
    try {
      const res = await fetch(RELAY_URL, { ...init, method: init.method ?? 'GET', headers });
      // Relay-level failures (bad secret / blocked target) fall back to a direct call.
      if (res.status !== 401 || res.headers.get('content-type')?.includes('json')) return res;
    } catch {
      /* relay unreachable — go direct */
    }
  }
  return fetch(url, init);
}

export class AIError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

function baseFor(cfg: AIConfig): string {
  if (cfg.provider === 'custom') {
    if (!cfg.baseUrl) throw new AIError('Custom provider needs a base URL', 400);
    return cfg.baseUrl.replace(/\/+$/, '');
  }
  return OPENAI_COMPAT_BASE[cfg.provider]!;
}

async function readError(res: Response): Promise<string> {
  const body = await res.text();
  try {
    const j = JSON.parse(body);
    return j.error?.message || j.error?.type || j.message || body.slice(0, 300);
  } catch {
    return body.slice(0, 300) || res.statusText;
  }
}

/** Cloudflare's built-in vision model — always available, no key — used when the chosen provider fails. */
export const FALLBACK_AI: AIConfig = { provider: 'cloudflare', model: CLOUDFLARE_MODELS[0] };
const PRIMARY_BUDGET_MS = 45_000;

function withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new AIError('Your AI model took too long to answer', 504)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

/**
 * Run on the user's chosen model; if it errors, times out, or returns something `validate`
 * rejects (e.g. broken JSON), answer with the built-in Cloudflare model instead.
 */
export async function completeWithFallback(
  env: Env,
  cfg: AIConfig,
  opts: CompleteOpts,
  validate?: (text: string) => void,
): Promise<{ text: string; fallback: boolean; reason?: string }> {
  const run = async (c: AIConfig, deadline?: number) => {
    const text = deadline ? await withDeadline(complete(env, c, opts), deadline) : await complete(env, c, opts);
    validate?.(text);
    return text;
  };
  if (cfg.provider === 'cloudflare') return { text: await run(cfg), fallback: false };
  try {
    return { text: await run(cfg, PRIMARY_BUDGET_MS), fallback: false };
  } catch (primaryError) {
    const reason = primaryError instanceof Error ? primaryError.message : 'failed';
    console.warn(`AI fallback (${cfg.provider}/${cfg.model}): ${reason}`);
    try {
      return { text: await run(FALLBACK_AI), fallback: true, reason };
    } catch {
      throw primaryError; // both failed — report the original problem
    }
  }
}

export async function complete(env: Env, cfg: AIConfig, opts: CompleteOpts): Promise<string> {
  const maxTokens = opts.maxTokens ?? 2000;
  switch (cfg.provider) {
    case 'cloudflare':
      return completeCloudflare(env, cfg, opts, maxTokens);
    case 'anthropic':
      return completeAnthropic(env, cfg, opts, maxTokens);
    case 'gemini':
      return completeGemini(env, cfg, opts, maxTokens);
    default:
      return completeOpenAICompat(env, cfg, opts, maxTokens);
  }
}

function openAIMessages(opts: CompleteOpts) {
  return [
    { role: 'system', content: opts.system },
    ...opts.messages.map((m) =>
      m.image
        ? {
            role: m.role,
            content: [
              { type: 'text', text: m.text },
              { type: 'image_url', image_url: { url: `data:${m.image.mime};base64,${m.image.b64}` } },
            ],
          }
        : { role: m.role, content: m.text },
    ),
  ];
}

async function completeCloudflare(env: Env, cfg: AIConfig, opts: CompleteOpts, maxTokens: number) {
  const model = cfg.model || CLOUDFLARE_MODELS[0];
  try {
    const out = (await env.AI.run(model as keyof AiModels, {
      messages: openAIMessages(opts),
      max_tokens: maxTokens,
      temperature: 0.2,
      ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
    } as never)) as { response?: unknown };
    const r = out?.response;
    if (r == null) throw new AIError('Workers AI returned an empty response');
    return typeof r === 'string' ? r : JSON.stringify(r);
  } catch (e) {
    if (e instanceof AIError) throw e;
    throw new AIError(`Workers AI: ${(e as Error).message}`);
  }
}

async function completeOpenAICompat(env: Env, cfg: AIConfig, opts: CompleteOpts, maxTokens: number) {
  if (!cfg.apiKey && cfg.provider !== 'custom') throw new AIError('Add an API key in Settings → AI', 400);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
  if (cfg.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://oyal.app';
    headers['X-Title'] = 'Oyal';
  }
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: openAIMessages(opts),
  };
  // OpenAI's newer models reject max_tokens in favour of max_completion_tokens.
  if (cfg.provider === 'openai') body.max_completion_tokens = maxTokens;
  else body.max_tokens = maxTokens;
  if (opts.json) body.response_format = { type: 'json_object' };

  let res = await providerFetch(env, `${baseFor(cfg)}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) });
  // Some compatible servers don't support response_format; retry once without it.
  if (!res.ok && opts.json && res.status === 400) {
    delete body.response_format;
    res = await providerFetch(env, `${baseFor(cfg)}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) });
  }
  if (!res.ok) throw new AIError(`${cfg.provider}: ${await readError(res)}`, res.status === 401 ? 401 : 502);
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = j.choices?.[0]?.message?.content;
  if (!text) throw new AIError(`${cfg.provider} returned no content`);
  return text;
}

async function completeAnthropic(env: Env, cfg: AIConfig, opts: CompleteOpts, maxTokens: number) {
  if (!cfg.apiKey) throw new AIError('Add an Anthropic API key in Settings → AI', 400);
  const res = await providerFetch(env, 'https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: Math.max(maxTokens, 4000),
      system: opts.json ? `${opts.system}\n\nRespond with a single JSON object and nothing else.` : opts.system,
      messages: opts.messages.map((m) => ({
        role: m.role,
        content: m.image
          ? [
              { type: 'image', source: { type: 'base64', media_type: m.image.mime, data: m.image.b64 } },
              { type: 'text', text: m.text },
            ]
          : m.text,
      })),
    }),
  });
  if (!res.ok) throw new AIError(`Anthropic: ${await readError(res)}`, res.status === 401 ? 401 : 502);
  const j = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string }[] };
  if (j.stop_reason === 'refusal') throw new AIError('The model declined this request');
  const text = (j.content ?? [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  if (!text) throw new AIError('Anthropic returned no text');
  return text;
}

// Tried in order after the user's chosen model when it's slow, overloaded (503) or out of quota (429).
// 3.5 Flash-Lite is Google's fastest model (~1–5 s even with photos); 3.8 Flash is a heavy agentic
// model that often takes 45 s+ on the free tier, so it's never used as a fallback.
const GEMINI_DEFAULT = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACKS = [GEMINI_DEFAULT, 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
const GEMINI_MODEL_TIMEOUT_MS = 20_000;
const RETRYABLE = new Set([429, 500, 503, 504]);

async function completeGemini(env: Env, cfg: AIConfig, opts: CompleteOpts, maxTokens: number) {
  if (!cfg.apiKey) throw new AIError('Add a Gemini API key in Settings → AI', 400);
  const chosen = cfg.model.replace(/^models\//, '');
  const models = [chosen, ...GEMINI_FALLBACKS.filter((m) => m !== chosen)];
  const started = Date.now();
  let lastError = '';
  let lastStatus = 502;

  for (const model of models) {
    // Stay well inside Cloudflare's 100 s request limit across all attempts.
    const remaining = 40_000 - (Date.now() - started); // leaves room for the Cloudflare fallback
    if (remaining < 8_000) break;
    // Gemini 3+ thinks a lot by default; "low" is plenty for food estimates and coaching, and much faster.
    // It also deprecates temperature — anything below the default can make it loop until it times out.
    const modern = /^gemini-([3-9]|\d{2})|latest$/.test(model);
    let thinking = modern;
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await providerFetch(env, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
          signal: AbortSignal.timeout(Math.min(GEMINI_MODEL_TIMEOUT_MS, remaining)),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: opts.system }] },
            contents: opts.messages.map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [...(m.image ? [{ inline_data: { mime_type: m.image.mime, data: m.image.b64 } }] : []), { text: m.text }],
            })),
            generationConfig: {
              maxOutputTokens: Math.max(maxTokens, 4000),
              ...(modern ? {} : { temperature: 0.2 }),
              ...(opts.json ? { responseMimeType: 'application/json' } : {}),
              ...(thinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
            },
          }),
        });
      } catch {
        lastError = `${model} took too long to answer`;
        lastStatus = 504;
        break; // timed out — try the next model
      }
      if (res.ok) {
        const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
        if (text) return text;
        lastError = 'Gemini returned no text';
        break;
      }
      const msg = await readError(res);
      lastError = msg;
      lastStatus = res.status;
      if (res.status === 400 && thinking && /thinking/i.test(msg)) {
        thinking = false; // this model doesn't take a thinking level — retry plainly
        continue;
      }
      if (res.status === 401 || res.status === 403 || /API key/i.test(msg)) throw new AIError(`Gemini: ${msg}`, 401);
      if (/location is not supported/i.test(msg))
        throw new AIError('Gemini refused this region. Oyal relays AI calls through the US — if this keeps happening, switch to OpenRouter (Gemini models are available there).');
      if (!RETRYABLE.has(res.status) && res.status !== 404) throw new AIError(`Gemini: ${msg}`);
      break; // overloaded / out of quota / model gone — fall through to the next model
    }
  }
  if (lastStatus === 429) throw new AIError('Gemini free quota is used up for now. Try again later, or pick another model in Settings → AI model.', 429);
  if (lastStatus === 503) throw new AIError('Gemini is overloaded right now (Google-side). Try again in a minute.', 503);
  throw new AIError(`Gemini: ${lastError || 'request failed'}`);
}

export async function listModels(env: Env, cfg: AIConfig): Promise<string[]> {
  if (cfg.provider === 'cloudflare') return CLOUDFLARE_MODELS;
  if (cfg.provider === 'anthropic') {
    const res = await providerFetch(env, 'https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': cfg.apiKey ?? '', 'anthropic-version': '2023-06-01' },
    });
    if (!res.ok) throw new AIError(`Anthropic: ${await readError(res)}`, 400);
    const j = (await res.json()) as { data: { id: string }[] };
    return j.data.map((m) => m.id);
  }
  if (cfg.provider === 'gemini') {
    const res = await providerFetch(env, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': cfg.apiKey ?? '' },
    });
    if (!res.ok) throw new AIError(`Gemini: ${await readError(res)}`, 400);
    const j = (await res.json()) as { models: { name: string; supportedGenerationMethods?: string[] }[] };
    return j.models
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
  }
  const headers: Record<string, string> = {};
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
  const res = await providerFetch(env, `${baseFor(cfg)}/models`, { headers });
  if (!res.ok) throw new AIError(`${cfg.provider}: ${await readError(res)}`, 400);
  const j = (await res.json()) as { data?: { id: string }[] };
  return (j.data ?? []).map((m) => m.id).sort();
}

/** Pull the first JSON object out of a model reply (handles ```json fences and chatter). */
export function extractJSON<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf('{');
  const end = src.lastIndexOf('}');
  if (start === -1 || end <= start) throw new AIError('Model did not return JSON');
  try {
    return JSON.parse(src.slice(start, end + 1)) as T;
  } catch {
    throw new AIError('Model returned malformed JSON');
  }
}
