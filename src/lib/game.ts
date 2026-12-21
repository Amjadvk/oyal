// Gamification: daily quests, XP, levels and badges — all derived from what you already log.
// Nothing is stored server-side; it's recomputed from history so it can never drift.

import { sumItems } from './calc';
import { addDays, today } from './date';
import type { State } from './store';
import type { Targets } from './types';

export type QuestId = 'meals' | 'protein' | 'water' | 'move' | 'steps' | 'weigh';

export interface Quest {
  id: QuestId;
  title: string;
  detail: string;
  xp: number;
  progress: number; // 0..1
  done: boolean;
  color: string; // css var
  soft: string;
}

export const PERFECT_BONUS = 50;

const QUEST_META: Record<QuestId, { title: string; xp: number; color: string; soft: string }> = {
  meals: { title: 'Log 3 meals', xp: 30, color: 'var(--color-ember)', soft: 'var(--color-ember-soft)' },
  protein: { title: 'Hit your protein', xp: 40, color: 'var(--color-brand)', soft: 'var(--color-brand-soft)' },
  water: { title: 'Drink your water', xp: 20, color: 'var(--color-sky)', soft: 'var(--color-sky-soft)' },
  move: { title: 'Train — or rest on purpose', xp: 40, color: 'var(--color-rose)', soft: 'var(--color-rose-soft)' },
  steps: { title: 'Walk your steps', xp: 25, color: 'var(--color-mint)', soft: 'var(--color-mint-soft)' },
  weigh: { title: 'Morning weigh-in', xp: 15, color: 'var(--color-amber)', soft: 'var(--color-amber-soft)' },
};

/** Per-day lookups so scoring all of history stays cheap. */
function index(s: State) {
  const foods = new Map<string, State['foods']>();
  for (const f of s.foods) foods.set(f.date, [...(foods.get(f.date) ?? []), f]);
  const trained = new Set(s.workouts.filter((w) => !w.skipped).map((w) => w.date));
  const weighed = new Set(s.weights.map((w) => w.date));
  return { foods, trained, weighed };
}

type Index = ReturnType<typeof index>;

function questsOn(s: State, ix: Index, date: string, t: Targets, planRest = false): Quest[] {
  const dayFoods = ix.foods.get(date) ?? [];
  const tot = sumItems(dayFoods.flatMap((f) => f.items));
  const daily = s.daily[date] ?? {};
  const moved = ix.trained.has(date) || !!daily.rest || planRest || (daily.exerciseMin ?? 0) >= 20;
  const raw: Record<QuestId, { progress: number; detail: string }> = {
    meals: { progress: dayFoods.length / 3, detail: `${Math.min(dayFoods.length, 3)}/3 logged` },
    protein: { progress: tot.protein / (t.protein * 0.9), detail: `${Math.round(tot.protein)}/${t.protein} g` },
    water: { progress: (daily.waterMl ?? 0) / t.waterMl, detail: `${((daily.waterMl ?? 0) / 1000).toFixed(1)}/${(t.waterMl / 1000).toFixed(1)} L` },
    move: { progress: moved ? 1 : 0, detail: moved ? (ix.trained.has(date) ? 'Session logged' : 'Recovery day') : 'Log a session or a rest day' },
    steps: { progress: (daily.steps ?? 0) / t.steps, detail: `${((daily.steps ?? 0) / 1000).toFixed(1)}k/${t.steps / 1000}k` },
    weigh: { progress: ix.weighed.has(date) ? 1 : 0, detail: ix.weighed.has(date) ? 'Done' : 'Before breakfast' },
  };
  return (Object.keys(QUEST_META) as QuestId[]).map((id) => {
    const p = Math.max(0, Math.min(1, raw[id].progress));
    return { id, ...QUEST_META[id], detail: raw[id].detail, progress: p, done: p >= 1 };
  });
}

export function dayXp(quests: Quest[]) {
  const base = quests.filter((q) => q.done).reduce((a, q) => a + q.xp, 0);
  return base + (quests.every((q) => q.done) ? PERFECT_BONUS : 0);
}

/* ───────── Levels ───────── */

const TITLES = ['Fresh Bean', 'Warming Up', 'Habit Builder', 'Steady Burner', 'Lean Machine', 'Iron Will', 'Cut Master', 'Legend'];

/** XP needed to go from level n to n+1. */
const step = (n: number) => 150 + (n - 1) * 75;

export function levelFor(xp: number) {
  let level = 1;
  let floor = 0;
  while (xp >= floor + step(level)) {
    floor += step(level);
    level++;
  }
  const need = step(level);
  return { level, title: TITLES[Math.min(level, TITLES.length) - 1], into: xp - floor, need, progress: (xp - floor) / need };
}

/* ───────── Badges ───────── */

export interface Badge {
  id: string;
  title: string;
  desc: string;
  icon: 'camera' | 'flame' | 'barbell' | 'scale' | 'drop' | 'egg' | 'flag' | 'star' | 'trophy';
  color: string;
  soft: string;
  unlocked: boolean;
  progress: number; // 0..1
  hint: string;
}

/* ───────── Everything at once ───────── */

export function game(s: State, targets: Targets | null, trendKg: number, planRestToday = false) {
  const t = today();
  const ix = index(s);
  if (!targets || !s.profile) return null;

  // Score every day from the first log (or the start date) to today.
  const firstDates = [s.profile.startDate, s.foods[0]?.date, s.weights[0]?.date, s.workouts[0]?.date].filter(Boolean) as string[];
  let d = firstDates.sort()[0] ?? t;
  if (d < addDays(t, -400)) d = addDays(t, -400);
  let xp = 0;
  let perfectDays = 0;
  let proteinDays = 0;
  let waterDays = 0;
  let todayQuests: Quest[] = [];
  while (d <= t) {
    const q = questsOn(s, ix, d, targets, d === t && planRestToday);
    xp += dayXp(q);
    if (q.every((x) => x.done)) perfectDays++;
    if (q.find((x) => x.id === 'protein')!.done) proteinDays++;
    if (q.find((x) => x.id === 'water')!.done) waterDays++;
    if (d === t) todayQuests = q;
    d = addDays(d, 1);
  }

  // Longest run of days with any food or workout logged.
  const active = [...new Set([...ix.foods.keys(), ...ix.trained])].sort();
  let best = 0;
  let run = 0;
  for (let i = 0; i < active.length; i++) {
    run = i > 0 && addDays(active[i - 1], 1) === active[i] ? run + 1 : 1;
    best = Math.max(best, run);
  }

  const sessions = s.workouts.filter((w) => !w.skipped).length;
  const lost = s.profile.startWeightKg - trendKg;
  const toLose = s.profile.startWeightKg - s.profile.goalWeightKg;
  const scans = s.foods.filter((f) => f.source === 'scan').length;

  const B = (id: string, title: string, desc: string, icon: Badge['icon'], color: string, soft: string, have: number, need: number, unit: string): Badge => ({
    id,
    title,
    desc,
    icon,
    color,
    soft,
    unlocked: have >= need,
    progress: Math.max(0, Math.min(1, have / need)),
    hint: have >= need ? desc : `${Math.max(0, Math.floor(have * 10) / 10)}/${need} ${unit}`,
  });

  const badges: Badge[] = [
    B('scan1', 'First snap', 'Scanned your first meal', 'camera', 'var(--color-brand)', 'var(--color-brand-soft)', scans, 1, 'scans'),
    B('streak3', 'On a roll', '3 days logged in a row', 'flame', 'var(--color-ember)', 'var(--color-ember-soft)', best, 3, 'days'),
    B('streak7', 'Week warrior', '7-day logging streak', 'flame', 'var(--color-ember)', 'var(--color-ember-soft)', best, 7, 'days'),
    B('streak30', 'Unstoppable', '30-day logging streak', 'flame', 'var(--color-ember)', 'var(--color-ember-soft)', best, 30, 'days'),
    B('lift10', 'Getting strong', '10 sessions logged', 'barbell', 'var(--color-rose)', 'var(--color-rose-soft)', sessions, 10, 'sessions'),
    B('lift50', 'Gym regular', '50 sessions logged', 'barbell', 'var(--color-rose)', 'var(--color-rose-soft)', sessions, 50, 'sessions'),
    B('kg1', 'First kilo', 'Trend down 1 kg', 'scale', 'var(--color-mint)', 'var(--color-mint-soft)', lost, 1, 'kg'),
    B('kg5', 'Five down', 'Trend down 5 kg', 'scale', 'var(--color-mint)', 'var(--color-mint-soft)', lost, 5, 'kg'),
    B('half', 'Halfway there', 'Half your goal reached', 'flag', 'var(--color-mint)', 'var(--color-mint-soft)', toLose > 0 ? lost / toLose : 0, 0.5, ''),
    B('protein7', 'Protein pro', 'Hit protein on 7 days', 'egg', 'var(--color-brand)', 'var(--color-brand-soft)', proteinDays, 7, 'days'),
    B('water7', 'Hydrated', 'Hit water on 7 days', 'drop', 'var(--color-sky)', 'var(--color-sky-soft)', waterDays, 7, 'days'),
    B('perfect1', 'Perfect day', 'Every quest done in one day', 'star', 'var(--color-amber)', 'var(--color-amber-soft)', perfectDays, 1, 'days'),
  ];
  badges.find((b) => b.id === 'half')!.hint = lost / (toLose || 1) >= 0.5 ? 'Half your goal reached' : `${Math.round(Math.max(0, lost / (toLose || 1)) * 100)}% of the way`;

  const todayXp = dayXp(todayQuests);
  return { xp, todayXp, level: levelFor(xp), quests: todayQuests, badges, bestStreak: best, perfectDays };
}

export type Game = NonNullable<ReturnType<typeof game>>;
