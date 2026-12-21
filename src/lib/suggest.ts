import { sumItems, type Macros } from './calc';
import { addDays } from './date';
import type { Derived } from './derived';
import type { State } from './store';
import type { FoodEntry, Meal } from './types';

export interface Remaining {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export function remainingToday(d: Derived): Remaining | null {
  const t = d.targets;
  if (!t) return null;
  return {
    kcal: Math.max(0, t.kcal - d.totals.kcal),
    protein: Math.max(0, t.protein - d.totals.protein),
    carbs: Math.max(0, t.carbs - d.totals.carbs),
    fat: Math.max(0, t.fat - d.totals.fat),
    fiber: Math.max(0, t.fiber - d.totals.fiber),
  };
}

/** Which meal is coming up, and is it likely the last one today? */
export function mealSlot(now = new Date()): { slot: string; meal: Meal; lastMeal: boolean } {
  const h = now.getHours() + now.getMinutes() / 60;
  if (h < 10.5) return { slot: 'breakfast', meal: 'breakfast', lastMeal: false };
  if (h < 15) return { slot: 'lunch', meal: 'lunch', lastMeal: false };
  if (h < 17.5) return { slot: 'afternoon snack', meal: 'snack', lastMeal: false };
  if (h < 22) return { slot: 'dinner', meal: 'dinner', lastMeal: true };
  return { slot: 'late snack', meal: 'snack', lastMeal: true };
}

/** How much of the remaining budget this next meal should roughly use. */
export function mealShare(lastMeal: boolean, slot: string) {
  if (lastMeal) return 1;
  if (slot === 'afternoon snack') return 0.3;
  if (slot === 'breakfast') return 0.35;
  return 0.5;
}

/** A sensible calorie target for the next meal: a share of what's left, within one-meal limits. */
export function mealTarget(rem: Remaining, lastMeal: boolean, slot: string) {
  const cap = slot.includes('snack') ? 350 : 850;
  const target = Math.round(Math.min(cap, Math.max(150, rem.kcal * mealShare(lastMeal, slot))) / 10) * 10;
  return { target: Math.min(target, Math.round(rem.kcal)), low: Math.round((target * 0.85) / 10) * 10, high: Math.min(Math.round(rem.kcal), Math.round((target * 1.12) / 10) * 10) };
}

export interface UsualPick {
  entry: FoodEntry;
  totals: Macros;
  times: number;
  fit: number; // share of remaining kcal it uses
}

/**
 * Meals the user has really eaten (last 60 days) that fit what's left — ranked by protein
 * density, how well they fill the target share for this meal, and how often they're eaten.
 */
export function usualPicks(s: State, rem: Remaining, today: string, limit = 3): UsualPick[] {
  if (rem.kcal < 80) return [];
  const { slot, lastMeal } = mealSlot();
  const ideal = mealTarget(rem, lastMeal, slot).target;
  const cutoff = addDays(today, -60);
  const groups = new Map<string, { entry: FoodEntry; times: number }>();
  for (const f of s.foods) {
    if (f.date < cutoff) continue;
    const key = f.title.trim().toLowerCase();
    const g = groups.get(key);
    // Keep the most recent version of each meal.
    if (g) groups.set(key, { entry: f.time > g.entry.time ? f : g.entry, times: g.times + 1 });
    else groups.set(key, { entry: f, times: 1 });
  }
  const eatenToday = new Set(s.foods.filter((f) => f.date === today).map((f) => f.title.trim().toLowerCase()));
  return [...groups.entries()]
    .filter(([k]) => !eatenToday.has(k))
    .map(([, g]) => {
      const totals = sumItems(g.entry.items);
      return { entry: g.entry, totals, times: g.times, fit: totals.kcal / Math.max(1, rem.kcal) };
    })
    .filter((p) => p.totals.kcal >= 60 && p.totals.kcal <= rem.kcal * 1.05)
    .map((p) => {
      const proteinDensity = (p.totals.protein * 4) / Math.max(1, p.totals.kcal); // 0..~0.9
      const closeness = 1 - Math.min(1, Math.abs(p.totals.kcal - ideal) / Math.max(1, ideal));
      const proteinFill = Math.min(1, p.totals.protein / Math.max(1, rem.protein));
      const score = proteinDensity * 1.4 + closeness + proteinFill * 0.8 + Math.min(p.times, 5) * 0.08;
      return { p, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.p);
}

/** Titles the user logs most, for the AI to personalise around. */
export function usualTitles(s: State, today: string) {
  const cutoff = addDays(today, -45);
  const counts = new Map<string, number>();
  for (const f of s.foods) if (f.date >= cutoff) counts.set(f.title, (counts.get(f.title) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => (n > 1 ? `${t} (×${n})` : t));
}

/** When the budget is spent: genuinely low-calorie ways to handle hunger. */
export const ZERO_CAL_IDEAS = [
  { name: 'Cucumber or carrot sticks', note: '~30 kcal a big bowl' },
  { name: 'Clear soup / broth', note: '~20–40 kcal a bowl' },
  { name: 'Black coffee or green tea', note: '~0–5 kcal' },
  { name: 'Sparkling water with lime', note: '0 kcal' },
  { name: 'A big glass of water first', note: 'thirst often feels like hunger' },
];
