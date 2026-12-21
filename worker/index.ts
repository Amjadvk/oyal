import { Hono } from 'hono';
import { AIError, complete, completeWithFallback, extractJSON, listModels, type AIConfig, type ChatMsg } from './ai';
import { clean, fromHealthAutoExport, fromShortcut, localDate, type DayHealth, type HealthActivity } from './health';

type Ctx = { Bindings: Env; Variables: { token: string } };
const app = new Hono<Ctx>().basePath('/api');

/* ───────────────────────── helpers ───────────────────────── */

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const randomToken = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, '');

async function hashPasscode(pass: string, saltB64?: string) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256);
  return { salt: b64(salt), hash: b64(bits) };
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function getMeta<T>(db: D1Database, k: string): Promise<T | null> {
  const row = await db.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first<{ v: string }>();
  return row ? (JSON.parse(row.v) as T) : null;
}

async function setMeta(db: D1Database, k: string, v: unknown) {
  await db
    .prepare('INSERT INTO meta (k, v, updated_at) VALUES (?, ?, unixepoch()) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = unixepoch()')
    .bind(k, JSON.stringify(v))
    .run();
}

const DOC_KEYS = new Set(['profile', 'plan', 'prefs', 'train', 'chat', 'insights', 'brief', 'nextWorkout']);

async function aiConfig(db: D1Database): Promise<AIConfig> {
  return (await getMeta<AIConfig>(db, 'ai')) ?? { provider: 'cloudflare', model: '@cf/meta/llama-4-scout-17b-16e-instruct' };
}

function maskKey(k?: string) {
  if (!k) return '';
  return k.length <= 8 ? '••••' : `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

app.onError((err, c) => {
  if (err instanceof AIError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: err.message || 'Server error' }, 500);
});

/* ───────────────────────── auth ───────────────────────── */

app.get('/auth/status', async (c) => {
  const pass = await getMeta(c.env.DB, 'passcode');
  return c.json({ initialized: !!pass });
});

app.post('/auth/setup', async (c) => {
  const existing = await getMeta(c.env.DB, 'passcode');
  if (existing) return c.json({ error: 'Already set up' }, 409);
  const { passcode } = await c.req.json<{ passcode: string }>();
  if (!passcode || passcode.length < 4) return c.json({ error: 'Passcode must be at least 4 characters' }, 400);
  await setMeta(c.env.DB, 'passcode', await hashPasscode(passcode));
  const token = randomToken();
  await c.env.DB.prepare('INSERT INTO sessions (token) VALUES (?)').bind(token).run();
  return c.json({ token });
});

app.post('/auth/login', async (c) => {
  const db = c.env.DB;
  const lock = (await getMeta<{ fails: number; until: number }>(db, 'lock')) ?? { fails: 0, until: 0 };
  if (lock.until > Date.now()) return c.json({ error: 'Too many attempts. Try again in a minute.' }, 429);
  const stored = await getMeta<{ salt: string; hash: string }>(db, 'passcode');
  if (!stored) return c.json({ error: 'Not set up' }, 400);
  const { passcode } = await c.req.json<{ passcode: string }>();
  const { hash } = await hashPasscode(passcode ?? '', stored.salt);
  if (!timingSafeEqual(hash, stored.hash)) {
    const fails = lock.fails + 1;
    await setMeta(db, 'lock', { fails, until: fails >= 5 ? Date.now() + 60_000 : 0 });
    return c.json({ error: 'Wrong passcode' }, 401);
  }
  await setMeta(db, 'lock', { fails: 0, until: 0 });
  const token = randomToken();
  await db.prepare('INSERT INTO sessions (token) VALUES (?)').bind(token).run();
  return c.json({ token });
});

app.use('*', async (c, next) => {
  if (c.req.path.startsWith('/api/auth/') || c.req.path === '/api/health/ingest') return next();
  const token = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return c.json({ error: 'Unauthorized' }, 401);
  const row = await c.env.DB.prepare('SELECT token FROM sessions WHERE token = ?').bind(token).first();
  if (!row) return c.json({ error: 'Unauthorized' }, 401);
  c.set('token', token);
  await next();
});

app.post('/auth/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(c.get('token')).run();
  return c.json({ ok: true });
});

/* ───────────────────────── data ───────────────────────── */

app.get('/bootstrap', async (c) => {
  const db = c.env.DB;
  const [meta, workouts, foods, weights, daily, ai] = await Promise.all([
    db.prepare(`SELECT k, v FROM meta WHERE k IN (${[...DOC_KEYS].map(() => '?').join(',')})`).bind(...DOC_KEYS).all<{ k: string; v: string }>(),
    db.prepare("SELECT data FROM workouts WHERE date >= date('now', '-400 days') ORDER BY date").all<{ data: string }>(),
    db.prepare("SELECT data, thumb FROM foods WHERE date >= date('now', '-120 days') ORDER BY date").all<{ data: string; thumb: string | null }>(),
    db.prepare('SELECT date, kg, note FROM weights ORDER BY date').all(),
    db.prepare("SELECT date, data FROM daily WHERE date >= date('now', '-120 days')").all<{ date: string; data: string }>(),
    aiConfig(db),
  ]);
  const health = await healthStatus(db);
  const docs: Record<string, unknown> = {};
  for (const r of meta.results) docs[r.k] = JSON.parse(r.v);
  return c.json({
    docs,
    workouts: workouts.results.map((r) => JSON.parse(r.data)),
    foods: foods.results.map((r) => ({ ...JSON.parse(r.data), thumb: r.thumb ?? undefined })),
    weights: weights.results,
    daily: Object.fromEntries(daily.results.map((r) => [r.date, JSON.parse(r.data)])),
    ai: { provider: ai.provider, model: ai.model, baseUrl: ai.baseUrl ?? '', keyHint: maskKey(ai.apiKey) },
    health,
  });
});

app.put('/doc/:key', async (c) => {
  const key = c.req.param('key');
  if (!DOC_KEYS.has(key)) return c.json({ error: 'Unknown doc' }, 404);
  await setMeta(c.env.DB, key, await c.req.json());
  return c.json({ ok: true });
});

app.put('/workouts/:id', async (c) => {
  const w = await c.req.json<{ id: string; date: string }>();
  await c.env.DB.prepare(
    'INSERT INTO workouts (id, date, data, updated_at) VALUES (?, ?, ?, unixepoch()) ON CONFLICT(id) DO UPDATE SET date = excluded.date, data = excluded.data, updated_at = unixepoch()',
  )
    .bind(c.req.param('id'), w.date, JSON.stringify(w))
    .run();
  return c.json({ ok: true });
});

app.delete('/workouts/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM workouts WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

/** Meal photos are kept for 7 days only; the food entry and its numbers stay forever. */
const PHOTO_DAYS = 7;
async function purgeOldPhotos(db: D1Database) {
  const r = await db.prepare(`UPDATE foods SET thumb = NULL WHERE thumb IS NOT NULL AND date < date('now', '-${PHOTO_DAYS} days')`).run();
  return r.meta.changes ?? 0;
}

app.put('/foods/:id', async (c) => {
  const { thumb: rawThumb, ...f } = await c.req.json<{ id: string; date: string; thumb?: string }>();
  // Don't store a photo for a meal that's already outside the 7-day window.
  const cutoff = new Date(Date.now() - PHOTO_DAYS * 86_400_000).toISOString().slice(0, 10);
  const thumb = f.date >= cutoff ? rawThumb : undefined;
  c.executionCtx.waitUntil(purgeOldPhotos(c.env.DB));
  await c.env.DB.prepare(
    'INSERT INTO foods (id, date, data, thumb, updated_at) VALUES (?, ?, ?, ?, unixepoch()) ON CONFLICT(id) DO UPDATE SET date = excluded.date, data = excluded.data, thumb = COALESCE(excluded.thumb, foods.thumb), updated_at = unixepoch()',
  )
    .bind(c.req.param('id'), f.date, JSON.stringify(f), thumb ?? null)
    .run();
  return c.json({ ok: true });
});

app.delete('/foods/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM foods WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

app.put('/weights/:date', async (c) => {
  const { kg, note } = await c.req.json<{ kg: number; note?: string }>();
  await c.env.DB.prepare(
    'INSERT INTO weights (date, kg, note, updated_at) VALUES (?, ?, ?, unixepoch()) ON CONFLICT(date) DO UPDATE SET kg = excluded.kg, note = excluded.note, updated_at = unixepoch()',
  )
    .bind(c.req.param('date'), kg, note ?? null)
    .run();
  return c.json({ ok: true });
});

app.delete('/weights/:date', async (c) => {
  await c.env.DB.prepare('DELETE FROM weights WHERE date = ?').bind(c.req.param('date')).run();
  return c.json({ ok: true });
});

app.put('/daily/:date', async (c) => {
  // Merge rather than replace, so values written by the Health sync survive app writes.
  await mergeDaily(c.env.DB, c.req.param('date'), await c.req.json());
  return c.json({ ok: true });
});

async function mergeDaily(db: D1Database, date: string, patch: Record<string, unknown>) {
  const row = await db.prepare('SELECT data FROM daily WHERE date = ?').bind(date).first<{ data: string }>();
  const next = { ...(row ? JSON.parse(row.data) : {}), ...patch };
  await db
    .prepare('INSERT INTO daily (date, data, updated_at) VALUES (?, ?, unixepoch()) ON CONFLICT(date) DO UPDATE SET data = excluded.data, updated_at = unixepoch()')
    .bind(date, JSON.stringify(next))
    .run();
  return next;
}

/* ───────────────────────── Apple Health ───────────────────────── */

async function sha256(text: string) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

interface HealthSync {
  at: number;
  dates: string[];
  fields: string[];
  source: 'shortcut' | 'health-auto-export';
}

async function healthStatus(db: D1Database) {
  const [key, shortcutKey, file, last] = await Promise.all([
    getMeta<{ hash: string; createdAt: number }>(db, 'healthKey'),
    getMeta<{ hash: string; createdAt: number }>(db, 'healthShortcutKey'),
    db.prepare("SELECT updated_at FROM meta WHERE k = 'healthShortcut'").first<{ updated_at: number }>(),
    getMeta<HealthSync>(db, 'healthSync'),
  ]);
  return {
    connected: !!key || !!shortcutKey,
    createdAt: key?.createdAt ?? shortcutKey?.createdAt ?? null,
    lastSync: last,
    shortcutReady: !!file && !!shortcutKey,
  };
}

/** The personal, pre-keyed Shortcut (built & signed on a Mac by scripts/build-shortcut.py --personal). */
app.get('/health/shortcut', async (c) => {
  const file = await getMeta<{ b64: string }>(c.env.DB, 'healthShortcut');
  if (!file) return c.json({ error: 'No personal Shortcut has been built yet' }, 404);
  const bytes = Uint8Array.from(atob(file.b64), (ch) => ch.charCodeAt(0));
  return new Response(bytes, {
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': 'attachment; filename="Oyal Sync.shortcut"',
      'cache-control': 'no-store',
    },
  });
});

app.get('/health/status', async (c) => c.json(await healthStatus(c.env.DB)));

app.post('/health/key', async (c) => {
  const key = `oyal_${randomToken().slice(0, 32)}`;
  await setMeta(c.env.DB, 'healthKey', { hash: await sha256(key), createdAt: Date.now() });
  return c.json({ key });
});

app.delete('/health/key', async (c) => {
  await c.env.DB.prepare("DELETE FROM meta WHERE k IN ('healthKey', 'healthShortcutKey', 'healthShortcutKeyPrev', 'healthShortcut', 'healthSync')").run();
  return c.json({ ok: true });
});

app.post('/health/ingest', async (c) => {
  const db = c.env.DB;
  // Two valid keys: one created in the app (Health Auto Export / manual Shortcut) and one baked into the personal Shortcut.
  const [appKey, shortcutKey, prevShortcutKey] = await Promise.all([
    getMeta<{ hash: string }>(db, 'healthKey'),
    getMeta<{ hash: string }>(db, 'healthShortcutKey'),
    getMeta<{ hash: string }>(db, 'healthShortcutKeyPrev'),
  ]);
  const given = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '').trim() || c.req.header('x-oyal-key')?.trim() || '';
  const givenHash = given ? await sha256(given) : '';
  const valid = [appKey?.hash, shortcutKey?.hash, prevShortcutKey?.hash].some((h) => h && givenHash && timingSafeEqual(givenHash, h));
  if (!valid)
    return c.json({ error: 'Invalid or missing Oyal health key', message: 'Sync key not accepted — reinstall the Shortcut from Oyal → Settings → Apple Health.' }, 401);

  const raw = await c.req.text();
  let body: Record<string, unknown> = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    // Shortcuts "Form" bodies arrive url-encoded.
    body = Object.fromEntries(new URLSearchParams(raw));
  }

  const prefs = await getMeta<{ tz?: string }>(db, 'prefs');
  const today = localDate(prefs?.tz);
  let days: Record<string, DayHealth>;
  let source: HealthSync['source'];
  if (body.data && typeof body.data === 'object' && 'metrics' in (body.data as object)) {
    days = fromHealthAutoExport(body as { data: { metrics: [] } });
    source = 'health-auto-export';
  } else {
    const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.date) ? body.date.slice(0, 10) : today;
    days = { [date]: fromShortcut(body) };
    source = 'shortcut';
  }

  const fields = new Set<string>();
  const dates: string[] = [];
  for (const [date, rawDay] of Object.entries(days)) {
    if (date > today) continue;
    const h = clean(rawDay);
    let wrote = false;
    const patch: Record<string, number> = {};
    if (h.steps !== undefined) patch.steps = h.steps;
    if (h.activeKcal !== undefined) patch.activeKcal = h.activeKcal;
    if (h.restingHR !== undefined) patch.rhr = h.restingHR;
    if (h.sleepHours !== undefined) patch.sleep = h.sleepHours;
    if (h.bodyFat !== undefined) patch.bodyFat = h.bodyFat;
    if (h.exerciseMin !== undefined) patch.exerciseMin = h.exerciseMin;
    if (h.restingKcal !== undefined) patch.restingKcal = h.restingKcal;
    let activities: HealthActivity[] | undefined;
    if (h.activities?.length) {
      // Merge with what's already stored for the day (same start time = same workout).
      const row = await db.prepare('SELECT data FROM daily WHERE date = ?').bind(date).first<{ data: string }>();
      const prev: HealthActivity[] = row ? (JSON.parse(row.data).activities ?? []) : [];
      const byStart = new Map(prev.map((a) => [a.start, a]));
      h.activities.forEach((a) => byStart.set(a.start, a));
      activities = [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
      fields.add('workouts');
    }
    if (Object.keys(patch).length || activities) {
      patch.healthAt = Date.now();
      await mergeDaily(db, date, activities ? { ...patch, activities } : patch);
      Object.keys(patch).forEach((k) => k !== 'healthAt' && fields.add(k));
      wrote = true;
    }
    if (h.weightKg !== undefined) {
      // A weigh-in typed into Oyal wins over one synced from Health for the same day.
      const existing = await db.prepare('SELECT note FROM weights WHERE date = ?').bind(date).first<{ note: string | null }>();
      if (!existing || existing.note === 'health') {
        await db
          .prepare("INSERT INTO weights (date, kg, note, updated_at) VALUES (?, ?, 'health', unixepoch()) ON CONFLICT(date) DO UPDATE SET kg = excluded.kg, note = 'health', updated_at = unixepoch()")
          .bind(date, h.weightKg)
          .run();
        fields.add('weight');
        wrote = true;
      }
    }
    if (wrote) dates.push(date);
  }

  if (!fields.size) {
    return c.json({ ok: false, error: 'No recognisable health values in the request', received: Object.keys(body), message: 'Nothing new in Apple Health for today yet.' }, 422);
  }
  const sync: HealthSync = { at: Date.now(), dates: dates.sort(), fields: [...fields], source };
  await setMeta(db, 'healthSync', sync);
  // Human summary for the Shortcut's notification.
  const t = clean(days[today] ?? {});
  const bits = [
    t.steps !== undefined ? `${t.steps.toLocaleString('en-US')} steps` : '',
    t.activeKcal !== undefined ? `${t.activeKcal} kcal burned` : '',
    t.weightKg !== undefined && fields.has('weight') ? `${t.weightKg} kg` : '',
    t.restingHR !== undefined ? `${t.restingHR} bpm resting` : '',
    t.exerciseMin ? `${t.exerciseMin} min exercise` : '',
  ].filter(Boolean);
  const message = bits.length ? `✓ Synced · ${bits.join(' · ')}` : `✓ Synced ${dates.length} day${dates.length === 1 ? '' : 's'}`;
  return c.json({ ok: true, message, ...sync });
});

app.get('/export', async (c) => {
  const db = c.env.DB;
  const [meta, workouts, foods, weights, daily] = await Promise.all([
    db.prepare("SELECT k, v FROM meta WHERE k NOT IN ('passcode', 'lock', 'ai', 'healthShortcut', 'healthShortcutKey', 'healthShortcutKeyPrev', 'healthKey')").all(),
    db.prepare('SELECT data FROM workouts ORDER BY date').all(),
    db.prepare('SELECT data FROM foods ORDER BY date').all(),
    db.prepare('SELECT * FROM weights ORDER BY date').all(),
    db.prepare('SELECT * FROM daily ORDER BY date').all(),
  ]);
  return c.json({ exportedAt: new Date().toISOString(), meta: meta.results, workouts: workouts.results, foods: foods.results, weights: weights.results, daily: daily.results });
});

/* ───────────────────────── AI ───────────────────────── */

app.put('/ai/config', async (c) => {
  const body = await c.req.json<Partial<AIConfig> & { apiKey?: string | null }>();
  const prev = await aiConfig(c.env.DB);
  const providerChanged = body.provider && body.provider !== prev.provider;
  const next: AIConfig = {
    provider: body.provider ?? prev.provider,
    model: body.model ?? prev.model,
    baseUrl: body.baseUrl ?? prev.baseUrl,
    // undefined keeps the stored key, null/"" clears it, a new provider never inherits the old key
    apiKey: body.apiKey === undefined ? (providerChanged ? undefined : prev.apiKey) : body.apiKey || undefined,
  };
  await setMeta(c.env.DB, 'ai', next);
  return c.json({ provider: next.provider, model: next.model, baseUrl: next.baseUrl ?? '', keyHint: maskKey(next.apiKey) });
});

app.post('/ai/models', async (c) => {
  // Allows listing with a not-yet-saved key from the settings form.
  const body = await c.req.json<Partial<AIConfig>>().catch(() => ({}) as Partial<AIConfig>);
  const saved = await aiConfig(c.env.DB);
  const cfg: AIConfig = {
    provider: body.provider ?? saved.provider,
    model: '',
    baseUrl: body.baseUrl || saved.baseUrl,
    apiKey: body.apiKey || (body.provider && body.provider !== saved.provider ? undefined : saved.apiKey),
  };
  return c.json({ models: await listModels(c.env, cfg) });
});

app.post('/ai/test', async (c) => {
  const cfg = await aiConfig(c.env.DB);
  const started = Date.now();
  const text = await complete(c.env, cfg, {
    system: 'You are a connectivity check. Reply with exactly: ready',
    messages: [{ role: 'user', text: 'ping' }],
    maxTokens: 20,
  });
  return c.json({ ok: true, reply: text.trim().slice(0, 60), ms: Date.now() - started });
});

const FOOD_SYSTEM = `You are a meticulous sports nutritionist who estimates nutrition from meal photos and descriptions.
Identify every distinct food and drink item. Estimate each portion in grams (or ml) using visual cues: plate size (~26 cm dinner plate), utensils, hands, packaging, typical serving sizes. Account for hidden calories: cooking oil, butter, ghee, sauces, dressings, sugar in drinks.
Be realistic, not optimistic — people on a cut under-count. If you assume cooking oil, ghee, butter or a sauce that isn't clearly separate, list it as its own item (e.g. "Cooking oil (assumed)") so the user can remove it.
Typical references: cooked chicken breast ~165 kcal/100 g, cooked white rice ~130 kcal/100 g, 1 tbsp oil ~120 kcal, 1 chapati ~110 kcal, 1 egg ~70 kcal. If the cuisine is regional (e.g. Indian, Arabic, Kerala), use regional recipes.
Return ONLY a JSON object with this exact shape:
{
  "title": "short meal name, max 5 words",
  "items": [
    { "name": "item name", "count": number of pieces/units if the item is countable (e.g. 3 for three eggs or chapatis), otherwise 1, "portion": "human portion e.g. '1 cup', '2 pieces', '1 medium bowl'", "grams": number, "kcal": number, "protein": number, "carbs": number, "fat": number, "fiber": number, "sugar": number, "pos": [x, y] }
  ],
  "confidence": number between 0 and 1,
  "notes": "one short sentence on key assumptions (oil, portion size)",
  "cutScore": integer 1-10 (how well this fits a fat-loss cut: protein density, calorie density, satiety),
  "tip": "one short, specific, practical tip for this meal on a cut"
}
All macro values are grams for the full portion shown (all units together), rounded to 1 decimal.
"pos" is only for photos: the centre of that item in the image as [x, y], where x is the HORIZONTAL position (fraction of the width from the left edge, first) and y the VERTICAL position (fraction of the height from the top, second), both between 0 and 1 (e.g. [0.32, 0.6]). Omit "pos" for items you cannot see (assumed oil, drinks out of frame) and for text-only descriptions. kcal must be consistent with 4/4/9 kcal per gram (protein/carbs/fat) within ~10%.
If the image contains no food, return {"title":"No food found","items":[],"confidence":0,"notes":"…","cutScore":0,"tip":""}.`;

interface FoodItem {
  name: string;
  count?: number;
  pos?: [number, number];
  portion: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
}

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '0'));
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 10) / 10) : 0;
};

function normalizeFood(raw: Record<string, unknown>) {
  const items = (Array.isArray(raw.items) ? raw.items : []).map((it: Record<string, unknown>): FoodItem => {
    const protein = num(it.protein);
    const carbs = num(it.carbs);
    const fat = num(it.fat);
    const kcal = num(it.kcal) || Math.round(protein * 4 + carbs * 4 + fat * 9);
    const count = Math.round(num(it.count));
    // Fractions [x, y]. Some models answer on a 0–1000 (or 0–100) grid, so scale those down.
    let p = Array.isArray(it.pos) ? it.pos.map(num) : [];
    if (p.length === 2 && p.some((v) => v > 1)) p = p.map((v) => v / (Math.max(...p) > 100 ? 1000 : 100));
    const pos: [number, number] | undefined = p.length === 2 && p.every((v) => v > 0 && v < 1) ? [p[0], p[1]] : undefined;
    return {
      name: String(it.name ?? 'Item'),
      ...(count > 1 && count < 100 ? { count } : {}),
      ...(pos ? { pos } : {}),
      portion: String(it.portion ?? ''),
      grams: num(it.grams),
      kcal: Math.round(kcal),
      protein,
      carbs,
      fat,
      fiber: num(it.fiber),
      sugar: num(it.sugar),
    };
  });
  return {
    title: String(raw.title ?? 'Meal'),
    items,
    confidence: Math.min(1, num(raw.confidence)),
    notes: String(raw.notes ?? ''),
    cutScore: Math.min(10, Math.round(num(raw.cutScore))),
    tip: String(raw.tip ?? ''),
  };
}

/** Lets the app say "answered by the backup model" when the fallback kicked in. */
function fallbackInfo(ai: { fallback: boolean; reason?: string }) {
  return ai.fallback ? { aiFallback: true, aiFallbackReason: ai.reason?.slice(0, 160) } : {};
}

app.post('/ai/food', async (c) => {
  const { image, note, context, previous, changes } = await c.req.json<{
    image?: string;
    note?: string;
    context?: string;
    /** "Make changes": the current result (as shown, after any manual edits) plus what the user wants changed. */
    previous?: { title: string; items: FoodItem[] };
    changes?: string;
  }>();
  if (!image && !note && !previous) return c.json({ error: 'Send a photo or a description' }, 400);
  if (previous && !changes?.trim()) return c.json({ error: 'Say what to change' }, 400);
  let img: ChatMsg['image'];
  if (image) {
    const m = image.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (!m) return c.json({ error: 'Bad image' }, 400);
    img = { mime: m[1], b64: m[2] };
  }
  const prompt = previous
    ? [
        img ? 'This is the meal photo you analysed.' : '',
        note ? `What I told you about it: "${note}"` : '',
        `Your current analysis (JSON, may include my manual edits): ${JSON.stringify({ title: previous.title, items: previous.items.slice(0, 30) })}`,
        `Apply ALL of these changes from me in one go: "${changes!.trim().slice(0, 600)}"`,
        'Return the complete updated JSON in the same schema. Keep every item I did not ask to change exactly as it is (same name, count, grams and macros). Recalculate only what the changes affect, and update the title if the meal changed.',
        context ? `My context: ${context}` : '',
      ]
    : [img ? 'Analyse this meal photo.' : `Estimate nutrition for this meal: "${note}"`, img && note ? `Extra info from me: "${note}"` : '', context ? `My context: ${context}` : ''];
  const ai = await completeWithFallback(
    c.env,
    await aiConfig(c.env.DB),
    { system: FOOD_SYSTEM, messages: [{ role: 'user', text: prompt.filter(Boolean).join('\n'), image: img }], json: true, maxTokens: 2000 },
    (t) => void extractJSON(t),
  );
  return c.json({ ...normalizeFood(extractJSON(ai.text)), ...fallbackInfo(ai) });
});

/**
 * Shared coaching stance: the user explicitly asked for blunt, evidence-based answers —
 * never flattery or "permission" that depends on how the question is phrased.
 */
const HONESTY = `HONESTY RULES (non-negotiable):
- Tell the truth from evidence and the user's actual data, even when it is unwelcome. Do not soften a fact into a different fact.
- Never tell the user what they want to hear. Do not agree just because they hope for a yes, push back, or rephrase. The same question asked in different words must get the same answer.
- If something works against their goal (late-night eating, a calorie overshoot, skipped sessions, low protein, poor sleep), say so plainly, quantify the cost with their numbers, then give the best realistic option.
- No sycophancy, no hype, no "it's fine" by default. Praise only what the data shows they did well.
- If the evidence is mixed or their data is too thin to judge, say exactly that instead of guessing.`;

app.post('/ai/chat', async (c) => {
  const { messages, context } = await c.req.json<{ messages: { role: 'user' | 'assistant'; text: string }[]; context: string }>();
  const ai = await completeWithFallback(c.env, await aiConfig(c.env.DB), {
    system: `You are Oyal, a sharp, warm, no-nonsense personal coach for someone on a fat-loss cut. You know evidence-based training and nutrition (progressive overload, high protein ~1.8–2.2 g/kg, 0.5–1% bodyweight loss per week, sleep, NEAT/steps, diet breaks).
Use the user's live data below. Be specific with numbers. Keep replies short for a phone screen: 2–6 short sentences or a tight list. No medical diagnoses; suggest a professional for pain, injury or health conditions.
Use plain text with occasional **bold** and simple "- " bullets. Never use tables or headings.

${HONESTY}

LIVE DATA:
${context}`,
    messages: messages.slice(-16).map((m) => ({ role: m.role, text: m.text })),
    maxTokens: 900,
  });
  return c.json({ text: ai.text.trim(), ...fallbackInfo(ai) });
});

app.post('/ai/insight', async (c) => {
  const { context } = await c.req.json<{ context: string }>();
  const ai = await completeWithFallback(c.env, await aiConfig(c.env.DB), {
    system: `You are a concise fat-loss coach. From the user's data write exactly 3 insights as JSON: {"insights":[{"title":"max 5 words","body":"max 22 words, specific, actionable, uses their numbers","tone":"win|nudge|warn"}]}. Be candid: if the data shows a problem, at least one insight must name it plainly.
${HONESTY}
Return only JSON.`,
    messages: [{ role: 'user', text: context }],
    json: true,
    maxTokens: 700,
  }, (t) => void extractJSON(t));
  const j = extractJSON<{ insights?: { title: string; body: string; tone: string }[] }>(ai.text);
  return c.json({ insights: (j.insights ?? []).slice(0, 3), ...fallbackInfo(ai) });
});

app.post('/ai/brief', async (c) => {
  const { context, signals } = await c.req.json<{ context: string; signals?: string }>();
  const ai = await completeWithFallback(c.env, await aiConfig(c.env.DB), {
    system: `You are Oyal, a sharp, warm personal coach for someone on a fat-loss cut. Write their monthly check-in from their live data: how the last ~30 days went.
Return ONLY JSON: {"headline": "max 9 words, specific, uses a real number", "body": "max 40 words: the month's real trend (weight change, average intake vs target, training count), what happens if the next month looks the same, and the single most useful change"}.
No greetings, no emojis, no generic advice. Write dates like "10 Jul" and round numbers sensibly (e.g. "0.5 kg/week", "1,960 kcal"). If the data is thin, focus on the one habit that would unlock better insights.
${HONESTY}`,
    messages: [{ role: 'user', text: `${context}${signals ? `\n\nSignals the app already detected: ${signals}` : ''}\n\nLocal time: ${new Date().toISOString()}` }],
    json: true,
    maxTokens: 500,
  }, (t) => {
    const b = extractJSON<{ headline?: string; body?: string }>(t);
    if (!b.headline || !b.body) throw new AIError('empty brief');
  });
  const j = extractJSON<{ headline?: string; body?: string }>(ai.text);
  if (!j.headline || !j.body) throw new AIError('The model returned an empty brief');
  return c.json({ headline: String(j.headline).slice(0, 120), body: String(j.body).slice(0, 400), ...fallbackInfo(ai) });
});

interface SuggestReq {
  remaining: { kcal: number; protein: number; carbs: number; fat: number; fiber: number };
  slot: string; // breakfast | lunch | snack | dinner | late snack
  lastMeal: boolean;
  target?: { target: number; low: number; high: number };
  diet: string;
  cuisine: string;
  usual: string[]; // titles of meals the user eats often
  eatenToday: string[];
  intent?: string;
  avoid?: string[]; // titles already suggested, for "More ideas"
}

/** Models often ignore calorie targets — scale the whole meal in quarter steps so it lands in range. */
function fitPortions(items: FoodItem[], t: { target: number; low: number; high: number }, remainingKcal: number): FoodItem[] {
  const total = items.reduce((a, i) => a + i.kcal, 0);
  if (!total || (total >= t.low && total <= t.high)) return items;
  let f = Math.round((t.target / total) * 4) / 4;
  f = Math.min(3, Math.max(0.5, f));
  while (f > 0.5 && total * f > remainingKcal) f -= 0.25;
  if (f === 1) return items;
  const r1 = (n: number) => Math.round(n * f * 10) / 10;
  const label = Number.isInteger(f) ? `× ${f}` : `× ${f.toFixed(2).replace(/0$/, '')}`;
  return items.map((i) => ({
    ...i,
    portion: i.portion ? `${i.portion} ${label}` : label,
    grams: Math.round(i.grams * f),
    kcal: Math.round(i.kcal * f),
    protein: r1(i.protein),
    carbs: r1(i.carbs),
    fat: r1(i.fat),
    fiber: r1(i.fiber),
    sugar: r1(i.sugar),
  }));
}

app.post('/ai/suggest', async (c) => {
  const r = await c.req.json<SuggestReq>();
  const rem = r.remaining;
  const budget = r.target
    ? `${r.target.low}–${r.target.high} kcal (aim for about ${r.target.target} kcal)`
    : r.lastMeal
      ? `most of the remaining ${Math.round(rem.kcal)} kcal (aim 75–100%)`
      : `a sensible ${r.slot} portion of the remaining ${Math.round(rem.kcal)} kcal, leaving room for later meals`;
  const ai = await completeWithFallback(c.env, await aiConfig(c.env.DB), {
    system: `You are a practical nutrition coach for someone on a fat-loss cut. Suggest exactly 3 different things they could eat for ${r.slot} right now.
Each option's total must land in ${budget} — scale the portions to hit it — never exceed the remaining calories, and get as much of the remaining protein (${Math.round(rem.protein)} g) as that budget allows. Prefer high-volume, high-fiber, filling foods.
Personalise hard: build on foods and cuisine they already eat, respect their diet, use realistic home or restaurant dishes with specific portions (grams, pieces, cups). Vary the 3 options (e.g. one familiar, one quick/no-cook, one different).
Return ONLY JSON:
{"options":[{"title":"max 5 words","tag":"usual|quick|high-protein|filling|treat|eat-out","why":"max 14 words, specific to their numbers","prep":"max 8 words, e.g. 'No cooking, 2 min' or 'Order: grilled, sauce on side'","items":[{"name":"","portion":"","grams":0,"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0,"sugar":0}]}]}
Macros are grams for the stated portion; kcal must match 4/4/9 within 10%.`,
    messages: [
      {
        role: 'user',
        text: [
          `Remaining today: ${Math.round(rem.kcal)} kcal, ${Math.round(rem.protein)} g protein, ${Math.round(rem.carbs)} g carbs, ${Math.round(rem.fat)} g fat, ${Math.round(rem.fiber)} g fiber.`,
          `Meal: ${r.slot}${r.lastMeal ? ' (probably the last meal of the day)' : ''}.`,
          `Diet: ${r.diet}.${r.cuisine ? ` Usual cuisine: ${r.cuisine}.` : ''}`,
          r.usual.length ? `Meals they often log: ${r.usual.slice(0, 15).join('; ')}.` : '',
          r.eatenToday.length ? `Already eaten today: ${r.eatenToday.join('; ')}.` : 'Nothing logged yet today.',
          r.intent ? `Right now they want: ${r.intent}.` : '',
          r.avoid?.length ? `Do not repeat these ideas: ${r.avoid.join('; ')}.` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ],
    json: true,
    maxTokens: 1800,
  }, (t) => {
    if (!extractJSON<{ options?: unknown[] }>(t).options?.length) throw new AIError('no options');
  });
  const j = extractJSON<{ options?: Record<string, unknown>[] }>(ai.text);
  const options = (j.options ?? [])
    .slice(0, 3)
    .map((o) => {
      const f = normalizeFood({ title: o.title, items: o.items });
      const items = r.target ? fitPortions(f.items, r.target, rem.kcal) : f.items;
      return {
        title: f.title,
        items,
        tag: String(o.tag ?? ''),
        why: String(o.why ?? ''),
        prep: String(o.prep ?? ''),
      };
    })
    .filter((o) => o.items.length);
  if (!options.length) throw new AIError('No suggestions came back — try again');
  return c.json({ options, ...fallbackInfo(ai) });
});

/* ───────────────────────── Voice & freestyle workouts ───────────────────────── */

const GYM_VOCAB =
  'Gym workout log. Exercises: bench press, incline dumbbell press, chest fly, pec deck, cable crossover, lat pulldown, pull-ups, seated cable row, T-bar row, deadlift, Romanian deadlift, squat, leg press, hack squat, leg extension, leg curl, lunges, calf raises, shoulder press, lateral raises, rear delt fly, face pulls, shrugs, bicep curls, hammer curls, preacher curl, tricep pushdown, skull crushers, dips, plank, crunches. Units: kg, kilos, pounds, reps, sets, drop set, superset, warm-up.';

const FOOD_VOCAB =
  'What I ate. Dishes: chapati, roti, parotta, appam, puttu, idli, dosa, sambar, biryani, pulao, dal, paneer, chicken curry, fish curry, beef fry, egg roast, rice, oats, Greek yogurt, whey protein shake, salad, sandwich, wrap, pizza, burger, shawarma, mandi, coffee, tea, black coffee. Quantities: grams, cups, bowls, pieces, slices, tablespoons, teaspoons, glass, plate, half plate.';

app.post('/ai/transcribe', async (c) => {
  const { audio, vocab, kind } = await c.req.json<{ audio: string; vocab?: string[]; kind?: 'workout' | 'food' }>();
  if (!audio || audio.length < 1000) return c.json({ error: 'No audio received' }, 400);
  if (audio.length > 12_000_000) return c.json({ error: 'Recording too long — keep it under ~5 minutes' }, 413);
  const b64 = audio.replace(/^data:[^,]+,/, '');
  try {
    const out = (await c.env.AI.run('@cf/openai/whisper-large-v3-turbo' as keyof AiModels, {
      audio: b64,
      task: 'transcribe',
      vad_filter: true,
      // Bias recognition towards gym words and the user's own exercise names.
      initial_prompt: `${kind === 'food' ? FOOD_VOCAB : GYM_VOCAB}${vocab?.length ? ` Also: ${vocab.slice(0, 40).join(', ')}.` : ''}`,
    } as never)) as { text?: string };
    const text = (out?.text ?? '').trim();
    if (!text) return c.json({ error: "Didn't catch anything — try again a bit closer to the mic" }, 422);
    return c.json({ text });
  } catch (e) {
    throw new AIError(`Transcription failed: ${(e as Error).message}`);
  }
});

const GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'legs', 'core', 'cardio'] as const;

app.post('/ai/workout-parse', async (c) => {
  const { text, knownExercises, units } = await c.req.json<{ text: string; knownExercises?: string[]; units?: 'metric' | 'imperial' }>();
  if (!text?.trim()) return c.json({ error: 'Nothing to organise' }, 400);
  const ai = await completeWithFallback(
    c.env,
    await aiConfig(c.env.DB),
    {
      system: `You turn a spoken or typed gym log into structured data. The text may be messy speech-to-text: fix obvious mis-hearings of exercise names ("lad pull down" → "Lat Pulldown").
Return ONLY JSON:
{"title":"2–4 words, e.g. 'Chest & Triceps'","groups":[subset of ${JSON.stringify(GROUPS)}],"durationMin":number|null,"exercises":[{"name":"Title Case exercise name","group":"one of the groups","sets":[{"w":number,"r":number}],"note":"optional short note"}],"cardio":[{"name":"e.g. Incline Treadmill Walk","minutes":number,"distanceKm":number|null,"kcal":number|null,"detail":"short, e.g. '12% incline, 5 km/h'"}],"notes":"anything else worth keeping, short"}
Rules:
- One entry per set. "3 sets of 10 at 60" → three {"w":60,"r":10}. "10, 8, 8 at 60" → three sets with those reps. Different weights per set → list them in order.
- Weights in kg. ${units === 'imperial' ? 'The user usually speaks in pounds — convert lb to kg (÷2.2046) unless they say kg.' : 'Convert pounds to kg if they say pounds/lbs.'} Dumbbells: use the weight of ONE dumbbell. Bodyweight or no weight → w: 0.
- If reps or sets are missing, make the most sensible reading; never invent extra exercises.
- Every distinct cardio activity is its OWN item in "cardio" (treadmill walk, cycling, ski erg, rowing, stairs… → separate entries with their own minutes). Never merge them, and never put cardio in "exercises".
- Reuse these exact exercise names when it is the same movement: ${(knownExercises ?? []).slice(0, 60).join('; ') || 'none yet'}.`,
      messages: [{ role: 'user', text }],
      json: true,
      maxTokens: 2500,
    },
    (t) => {
      const j = extractJSON<{ exercises?: unknown[]; cardio?: unknown }>(t);
      if (!j.exercises && !j.cardio) throw new AIError('Nothing recognisable in that log');
    },
  );
  const j = extractJSON<Record<string, unknown>>(ai.text);
  const exercises = (Array.isArray(j.exercises) ? (j.exercises as Record<string, unknown>[]) : [])
    .map((e: Record<string, unknown>) => ({
      name: String(e.name ?? '').trim(),
      group: GROUPS.includes(String(e.group) as (typeof GROUPS)[number]) ? String(e.group) : 'core',
      note: e.note ? String(e.note) : undefined,
      sets: (Array.isArray(e.sets) ? e.sets : [])
        .map((st: Record<string, unknown>) => ({ w: Math.max(0, Math.round(num(st.w) * 4) / 4), r: Math.max(0, Math.round(num(st.r))) }))
        .filter((st) => st.r > 0 || st.w > 0)
        .slice(0, 12),
    }))
    .filter((e) => e.name);
  const rawCardio = Array.isArray(j.cardio) ? j.cardio : j.cardio && typeof j.cardio === 'object' ? [j.cardio] : [];
  const cardio = (rawCardio as Record<string, unknown>[])
    .map((x) => ({
      name: String(x.name ?? 'Cardio').trim(),
      minutes: Math.round(num(x.minutes)),
      distanceKm: num(x.distanceKm) || undefined,
      kcal: Math.round(num(x.kcal)) || undefined,
      detail: x.detail ? String(x.detail).slice(0, 80) : undefined,
    }))
    .filter((x) => x.name && x.minutes > 0)
    .slice(0, 8);
  // Cardio that slipped into the lifting list (no sets) becomes its own cardio item.
  for (const e of exercises) {
    if (e.group === 'cardio' && e.sets.length === 0 && !cardio.some((x) => x.name.toLowerCase() === e.name.toLowerCase())) {
      const mins = parseInt(String(e.note ?? '').match(/(\d+)\s*min/)?.[1] ?? '0', 10);
      if (mins) cardio.push({ name: e.name, minutes: mins, distanceKm: undefined, kcal: undefined, detail: undefined });
    }
  }
  // Cardio belongs in `cardio`, not in the lifting list.
  const lifts = exercises.filter((e) => !(e.group === 'cardio' && e.sets.length === 0));
  return c.json({
    title: String(j.title ?? 'Workout').slice(0, 40),
    groups: (Array.isArray(j.groups) ? j.groups : []).map(String).filter((g) => GROUPS.includes(g as (typeof GROUPS)[number])),
    durationMin: j.durationMin ? Math.round(num(j.durationMin)) : null,
    exercises: lifts,
    cardio,
    notes: j.notes ? String(j.notes).slice(0, 300) : '',
    ...fallbackInfo(ai),
  });
});

app.post('/ai/next-workout', async (c) => {
  const { history, suggestion, profile } = await c.req.json<{ history: string; suggestion: string; profile: string }>();
  const ai = await completeWithFallback(
    c.env,
    await aiConfig(c.env.DB),
    {
      system: `You are a strength coach for someone on a fat-loss cut who trains freestyle with a more experienced gym partner. Plan their NEXT session from their real logs: respect their split pattern and recovery, reuse exercises they actually do, and apply progressive overload from their last numbers (cut: keep weights heavy, modest volume).
Never invent past numbers: only quote "last:" values that appear in the logs. A set logged without a weight (e.g. "6,6,6") means the weight is unknown — then say "pick a weight for 8–10 reps" instead of guessing.
Return ONLY JSON: {"title":"2–4 words","groups":["..."],"why":"max 22 words, cites their pattern/recovery","exercises":[{"name":"","sets":3,"reps":"8–10","weight":"e.g. '62.5 kg' or 'bodyweight'","note":"max 10 words, e.g. 'last: 60×10,10,9 → add 2.5'"}],"tip":"max 16 words"}. 4–7 exercises.`,
      messages: [{ role: 'user', text: `Profile: ${profile}\n\nApp's pattern analysis: ${suggestion}\n\nRecent sessions (newest first):\n${history}` }],
      json: true,
      maxTokens: 1600,
    },
    (t) => {
      if (!extractJSON<{ exercises?: unknown[] }>(t).exercises?.length) throw new AIError('no exercises');
    },
  );
  const j = extractJSON<Record<string, unknown>>(ai.text);
  return c.json({
    title: String(j.title ?? 'Next session'),
    groups: (Array.isArray(j.groups) ? j.groups : []).map(String),
    why: String(j.why ?? ''),
    tip: String(j.tip ?? ''),
    exercises: (Array.isArray(j.exercises) ? j.exercises : []).slice(0, 8).map((e: Record<string, unknown>) => ({
      name: String(e.name ?? ''),
      sets: Math.round(num(e.sets)) || 3,
      reps: String(e.reps ?? '8–12'),
      weight: String(e.weight ?? ''),
      note: String(e.note ?? ''),
    })),
    ...fallbackInfo(ai),
  });
});

app.all('*', (c) => c.json({ error: 'Not found' }, 404));

export default {
  fetch: app.fetch,
  // Daily housekeeping (see "triggers" in wrangler.jsonc).
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      purgeOldPhotos(env.DB).then((n) => console.log(`Removed ${n} meal photos older than ${PHOTO_DAYS} days`)),
    );
  },
} satisfies ExportedHandler<Env>;
