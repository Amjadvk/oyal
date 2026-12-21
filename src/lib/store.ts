import { useSyncExternalStore } from 'react';
import { api, enqueue, flush, pendingWrites } from './api';
import { addDays, today } from './date';
import { evaluate, generatePlan, initialTrain } from './plan';
import { configureFeedback } from './sound';
import { react } from '../companion/bus';
import type { AIBrief, NextWorkoutAI, AIInfo, ChatTurn, Daily, FoodEntry, HealthInfo, Insight, Plan, Prefs, Profile, TrainState, WeightEntry, Workout } from './types';

export interface State {
  loaded: boolean;
  synced: boolean;
  profile: Profile | null;
  plan: Plan | null;
  train: TrainState;
  prefs: Prefs;
  chat: ChatTurn[];
  insights: { at: string; items: Insight[]; fp?: string; ts?: number; count?: number } | null;
  brief: AIBrief | null;
  nextWorkout: NextWorkoutAI | null;
  workouts: Workout[];
  foods: FoodEntry[];
  weights: WeightEntry[];
  daily: Record<string, Daily>;
  ai: AIInfo;
  health: HealthInfo;
}

const CACHE_KEY = 'oyal.cache.v1';

const initial: State = {
  loaded: false,
  synced: false,
  profile: null,
  plan: null,
  train: initialTrain(),
  prefs: { sound: true, haptics: true },
  chat: [],
  insights: null,
  brief: null,
  nextWorkout: null,
  workouts: [],
  foods: [],
  weights: [],
  daily: {},
  ai: { provider: 'cloudflare', model: '@cf/meta/llama-4-scout-17b-16e-instruct', baseUrl: '', keyHint: '' },
  health: { connected: false, createdAt: null, lastSync: null },
};

let state: State = initial;
const subs = new Set<() => void>();

function emit() {
  subs.forEach((s) => s());
}

let cacheTimer: number | undefined;
function saveCache() {
  clearTimeout(cacheTimer);
  cacheTimer = window.setTimeout(() => {
    try {
      const { loaded: _l, synced: _s, ...rest } = state;
      // Thumbs are big — only keep the last 3 days locally.
      const cutoff = addDays(today(), -3);
      const foods = rest.foods.map((f) => (f.date >= cutoff ? f : { ...f, thumb: undefined }));
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ...rest, foods }));
    } catch {
      try {
        const { loaded: _l, synced: _s, ...rest } = state;
        localStorage.setItem(CACHE_KEY, JSON.stringify({ ...rest, foods: rest.foods.map((f) => ({ ...f, thumb: undefined })) }));
      } catch {
        /* storage full — server is the source of truth */
      }
    }
  }, 250);
}

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  if (p.prefs) configureFeedback(state.prefs);
  saveCache();
  emit();
}

export const getState = () => state;

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => sel(state),
  );
}

/* ───────── bootstrap ───────── */

export function loadCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const c = JSON.parse(raw) as Partial<State>;
      state = { ...initial, ...c, loaded: true, synced: false };
      configureFeedback(state.prefs);
      runEvaluation();
      emit();
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

interface Bootstrap {
  docs: { profile?: Profile; plan?: Plan; prefs?: Prefs; train?: TrainState; chat?: ChatTurn[]; insights?: State['insights']; brief?: AIBrief; nextWorkout?: NextWorkoutAI };
  workouts: Workout[];
  foods: FoodEntry[];
  weights: WeightEntry[];
  daily: Record<string, Daily>;
  ai: AIInfo;
  health?: HealthInfo;
}

let lastSyncAt = 0;

export async function syncFromServer() {
  await flush();
  const b = await api<Bootstrap>('/bootstrap');
  // Keep a locally-active workout if the server copy is older.
  const localActive = state.train.active;
  const train = b.docs.train ?? initialTrain();
  if (localActive && !train.active) train.active = localActive;
  // Preserve local thumbs where server lacks them (e.g. not yet flushed).
  const localThumbs = new Map(state.foods.map((f) => [f.id, f.thumb]));
  state = {
    ...state,
    loaded: true,
    synced: true,
    profile: b.docs.profile ?? null,
    plan: b.docs.plan ?? null,
    train,
    prefs: b.docs.prefs ?? state.prefs,
    chat: b.docs.chat ?? [],
    insights: b.docs.insights ?? null,
    brief: b.docs.brief ?? null,
    nextWorkout: b.docs.nextWorkout ?? null,
    workouts: b.workouts,
    foods: b.foods.map((f) => ({ ...f, thumb: f.thumb ?? localThumbs.get(f.id) })),
    weights: b.weights,
    daily: b.daily,
    ai: b.ai,
    health: b.health ?? initial.health,
  };
  lastSyncAt = Date.now();
  configureFeedback(state.prefs);
  // The Health sync runs server-side and needs to know what "today" means for you.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && state.prefs.tz !== tz) {
    state = { ...state, prefs: { ...state.prefs, tz } };
    enqueue('PUT', '/doc/prefs', state.prefs);
  }
  runEvaluation();
  saveCache();
  emit();
}

export function resetLocal() {
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem('oyal.outbox');
  } catch {
    /* noop */
  }
  state = { ...initial, loaded: true };
  emit();
}

/** Roll the training cycle forward for days that have passed. */
export function runEvaluation() {
  if (!state.plan) return;
  const next = evaluate(state.train, state.plan, state.workouts);
  if (next !== state.train) {
    state = { ...state, train: next };
    enqueue('PUT', '/doc/train', next);
  }
}

/* ───────── docs ───────── */

function putDoc<K extends 'profile' | 'plan' | 'prefs' | 'train' | 'chat' | 'insights' | 'brief' | 'nextWorkout'>(key: K, value: State[K]) {
  setState({ [key]: value } as Partial<State>);
  enqueue('PUT', `/doc/${key}`, value);
}

export const actions = {
  saveProfile(p: Profile, opts: { regenPlan?: boolean } = {}) {
    putDoc('profile', p);
    if (!state.plan || opts.regenPlan) {
      const plan = generatePlan(p);
      putDoc('plan', plan);
      putDoc('train', { ...initialTrain(), active: state.train.active, dueSince: today() });
    }
    // Seed the starting weight once.
    if (!state.weights.length) actions.logWeight(today(), p.startWeightKg);
  },
  setPrefs(p: Partial<Prefs>) {
    putDoc('prefs', { ...state.prefs, ...p });
  },
  setTrain(t: TrainState) {
    putDoc('train', t);
  },
  setPlan(p: Plan) {
    putDoc('plan', p);
  },
  setChat(c: ChatTurn[]) {
    putDoc('chat', c.slice(-60));
  },
  setBrief(b: AIBrief) {
    putDoc('brief', b);
  },
  setNextWorkout(n: NextWorkoutAI) {
    putDoc('nextWorkout', n);
  },
  setInsights(items: Insight[], fp?: string) {
    const prev = state.insights?.at === today() ? (state.insights.count ?? 1) : 0;
    putDoc('insights', { at: today(), items, fp, ts: Date.now(), count: prev + 1 });
  },

  /* workouts */
  saveWorkout(w: Workout) {
    const prev = state.workouts.find((x) => x.id === w.id);
    if (w.finishedAt && !prev?.finishedAt && !w.skipped) react('excited', 2600);
    setState((s) => {
      const exists = s.workouts.some((x) => x.id === w.id);
      const workouts = exists ? s.workouts.map((x) => (x.id === w.id ? w : x)) : [...s.workouts, w];
      return { workouts: workouts.sort((a, b) => a.date.localeCompare(b.date) || a.startedAt - b.startedAt) };
    });
    enqueue('PUT', `/workouts/${w.id}`, w);
  },
  deleteWorkout(id: string) {
    setState((s) => ({ workouts: s.workouts.filter((w) => w.id !== id) }));
    enqueue('DELETE', `/workouts/${id}`);
  },

  /* food */
  saveFood(f: FoodEntry) {
    if (!state.foods.some((x) => x.id === f.id)) react('happy', 2200);
    setState((s) => {
      const exists = s.foods.some((x) => x.id === f.id);
      const foods = exists ? s.foods.map((x) => (x.id === f.id ? f : x)) : [...s.foods, f];
      return { foods: foods.sort((a, b) => a.time - b.time) };
    });
    enqueue('PUT', `/foods/${f.id}`, f);
  },
  deleteFood(id: string) {
    react('surprised', 1200);
    setState((s) => ({ foods: s.foods.filter((f) => f.id !== id) }));
    enqueue('DELETE', `/foods/${id}`);
  },

  /* weight */
  logWeight(date: string, kg: number) {
    const kgR = Math.round(kg * 100) / 100;
    const last = [...state.weights].filter((w) => w.date < date).at(-1);
    if (last) react(kgR < last.kg - 0.05 ? 'happy' : kgR > last.kg + 0.4 ? 'concerned' : 'idle', 2200);
    setState((s) => ({ weights: [...s.weights.filter((w) => w.date !== date), { date, kg: kgR }].sort((a, b) => a.date.localeCompare(b.date)) }));
    enqueue('PUT', `/weights/${date}`, { kg: kgR });
  },
  deleteWeight(date: string) {
    setState((s) => ({ weights: s.weights.filter((w) => w.date !== date) }));
    enqueue('DELETE', `/weights/${date}`);
  },

  /* daily */
  patchDaily(date: string, patch: Partial<Daily>) {
    const cur = state.daily[date] ?? {};
    const next = { ...cur, ...patch };
    if ((patch.waterMl ?? 0) > (cur.waterMl ?? 0)) react('happy', 1500);
    setState((s) => ({ daily: { ...s.daily, [date]: next } }));
    enqueue('PUT', `/daily/${date}`, next);
  },
};

// Re-evaluate the cycle when the app comes back to the foreground on a new day.
if (typeof document !== 'undefined') {
  let lastDay = today();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (today() !== lastDay) {
      lastDay = today();
      runEvaluation();
      emit();
    }
    void refresh();
  });
}

/** Pull fresh server data (e.g. Apple Health syncs) when nothing local is waiting to upload. */
export async function refresh(force = false) {
  if (!force && Date.now() - lastSyncAt < 45_000) return void flush();
  await flush();
  if (pendingWrites() > 0) return;
  try {
    await syncFromServer();
  } catch {
    /* offline — keep local state */
  }
}
