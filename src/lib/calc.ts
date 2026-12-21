import type { Activity, FoodEntry, FoodItem, Pace, Profile, Targets, WeightEntry } from './types';
import { addDays, daysBetween, today } from './date';

export const ACTIVITY: Record<Activity, { mult: number; label: string; hint: string }> = {
  sedentary: { mult: 1.2, label: 'Desk-bound', hint: 'Mostly sitting, < 5k steps' },
  light: { mult: 1.375, label: 'Lightly active', hint: '5–7k steps a day' },
  moderate: { mult: 1.5, label: 'Moderately active', hint: '7–10k steps or on your feet' },
  active: { mult: 1.65, label: 'Very active', hint: 'Physical job or 10k+ steps' },
  very: { mult: 1.8, label: 'Athlete', hint: 'Hard training + active job' },
};

export const PACE: Record<Pace, { pct: number; label: string; hint: string }> = {
  gentle: { pct: 0.005, label: 'Gentle', hint: '~0.5% bodyweight / week · easiest to sustain' },
  steady: { pct: 0.0075, label: 'Steady', hint: '~0.75% / week · the sweet spot' },
  aggressive: { pct: 0.01, label: 'Aggressive', hint: '~1% / week · fast, harder on recovery' },
};

export function bmi(kg: number, cm: number) {
  const m = cm / 100;
  return kg / (m * m);
}

export function bmiBand(v: number) {
  if (v < 18.5) return { label: 'Underweight', tone: 'nudge' as const };
  if (v < 25) return { label: 'Healthy', tone: 'win' as const };
  if (v < 30) return { label: 'Overweight', tone: 'nudge' as const };
  if (v < 35) return { label: 'Obese I', tone: 'warn' as const };
  return { label: 'Obese II+', tone: 'warn' as const };
}

export function bmr(p: Pick<Profile, 'sex' | 'age' | 'heightCm'>, kg: number) {
  // Mifflin–St Jeor
  return 10 * kg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
}

const round = (n: number, step = 5) => Math.round(n / step) * step;

export function computeTargets(p: Profile, currentKg: number, adaptiveTdee?: number | null): Targets {
  const b = bmr(p, currentKg);
  const formulaTdee = b * ACTIVITY[p.activity].mult;
  const tdee = adaptiveTdee ? adaptiveTdee : formulaTdee;
  const weeklyLossKg = currentKg * PACE[p.pace].pct;
  const rawDeficit = (weeklyLossKg * 7700) / 7;
  const maxDeficit = tdee * (p.pace === 'aggressive' ? 0.3 : 0.25);
  const floor = p.sex === 'male' ? 1500 : 1200;
  let kcal = Math.max(floor, tdee - Math.min(rawDeficit, maxDeficit));
  kcal = round(kcal, 10);

  // Protein anchored to goal weight — generous on a cut to protect muscle.
  const protein = round(Math.min(2.2 * p.goalWeightKg, 2.0 * currentKg) * 1, 5);
  const fat = round(Math.max(0.6 * p.goalWeightKg, (kcal * 0.25) / 9), 5);
  const carbs = Math.max(50, round((kcal - protein * 4 - fat * 9) / 4, 5));
  const fiber = Math.max(25, round((kcal / 1000) * 14, 1));
  const waterMl = Math.min(4500, round(currentKg * 35, 250));
  const steps = p.activity === 'sedentary' ? 8000 : p.activity === 'light' ? 9000 : 10000;

  const t: Targets = { kcal, protein, carbs, fat, fiber, waterMl, steps, bmr: Math.round(b), tdee: Math.round(tdee), weeklyLossKg };
  return { ...t, ...(p.targetsOverride ?? {}) };
}

export function sumItems(items: FoodItem[]) {
  return items.reduce(
    (a, i) => ({
      kcal: a.kcal + i.kcal,
      protein: a.protein + i.protein,
      carbs: a.carbs + i.carbs,
      fat: a.fat + i.fat,
      fiber: a.fiber + i.fiber,
      sugar: a.sugar + (i.sugar || 0),
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 },
  );
}

export type Macros = ReturnType<typeof sumItems>;

export function dayTotals(foods: FoodEntry[], date: string): Macros {
  return sumItems(foods.filter((f) => f.date === date).flatMap((f) => f.items));
}

export function scaleItem(i: FoodItem, factor: number): FoodItem {
  const r = (n: number) => Math.round(n * factor * 10) / 10;
  return {
    ...i,
    ...(i.count ? { count: Math.round(i.count * factor * 100) / 100 } : {}),
    grams: Math.round(i.grams * factor),
    kcal: Math.round(i.kcal * factor),
    protein: r(i.protein),
    carbs: r(i.carbs),
    fat: r(i.fat),
    fiber: r(i.fiber),
    sugar: r(i.sugar || 0),
  };
}

/** Exponentially smoothed trend weight per entry (gap-aware). */
export function trendSeries(weights: WeightEntry[]) {
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const out: { date: string; kg: number; trend: number }[] = [];
  let trend = 0;
  sorted.forEach((w, i) => {
    if (i === 0) trend = w.kg;
    else {
      const gap = Math.max(1, daysBetween(sorted[i - 1].date, w.date));
      const alpha = 1 - Math.pow(0.9, gap);
      trend = trend + alpha * (w.kg - trend);
    }
    out.push({ date: w.date, kg: w.kg, trend: Math.round(trend * 100) / 100 });
  });
  return out;
}

/** kg/week from the trend line over the last `days` days (linear regression on trend). */
export function weeklyRate(weights: WeightEntry[], days = 21) {
  const series = trendSeries(weights);
  const cutoff = addDays(today(), -days);
  const pts = series.filter((s) => s.date >= cutoff);
  if (pts.length < 3) return null;
  const xs = pts.map((p) => daysBetween(pts[0].date, p.date));
  if (xs[xs.length - 1] < 6) return null;
  const ys = pts.map((p) => p.trend);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den ? (num / den) * 7 : null;
}

/**
 * Adaptive maintenance estimate: average logged intake + energy from the trend change.
 * Needs ≥14 days of span, ≥10 logged food days and ≥4 weigh-ins in the window.
 */
export function adaptiveTdee(weights: WeightEntry[], foods: FoodEntry[], windowDays = 21) {
  const start = addDays(today(), -windowDays);
  const end = addDays(today(), -1);
  const days = new Map<string, number>();
  for (const f of foods) {
    if (f.date < start || f.date > end) continue;
    days.set(f.date, (days.get(f.date) ?? 0) + f.items.reduce((a, i) => a + i.kcal, 0));
  }
  const logged = [...days.values()].filter((k) => k > 600);
  const series = trendSeries(weights).filter((s) => s.date >= start);
  if (logged.length < 10 || series.length < 4) return null;
  const span = daysBetween(series[0].date, series[series.length - 1].date);
  if (span < 14) return null;
  const avgIntake = logged.reduce((a, b) => a + b, 0) / logged.length;
  const deltaKg = series[series.length - 1].trend - series[0].trend;
  const tdee = avgIntake - (deltaKg * 7700) / span;
  if (!Number.isFinite(tdee) || tdee < 1200 || tdee > 5000) return null;
  return { tdee: Math.round(tdee / 10) * 10, loggedDays: logged.length, span, avgIntake: Math.round(avgIntake) };
}

export function projectGoalDate(currentTrend: number, goal: number, ratePerWeek: number | null) {
  if (!ratePerWeek || ratePerWeek >= -0.05 || currentTrend <= goal) return null;
  const weeks = (currentTrend - goal) / -ratePerWeek;
  if (weeks > 200) return null;
  return addDays(today(), Math.round(weeks * 7));
}

export const kgToLb = (kg: number) => kg * 2.20462;
export const lbToKg = (lb: number) => lb / 2.20462;

export function fmtWeight(kg: number, units: 'metric' | 'imperial', digits = 1) {
  return units === 'imperial' ? `${kgToLb(kg).toFixed(digits)}` : `${kg.toFixed(digits)}`;
}
export const wUnit = (units: 'metric' | 'imperial') => (units === 'imperial' ? 'lb' : 'kg');

export function mealForNow(): FoodEntry['meal'] {
  const h = new Date().getHours();
  if (h >= 4 && h < 11) return 'breakfast';
  if (h >= 11 && h < 16) return 'lunch';
  if (h >= 18 && h < 23) return 'dinner';
  return 'snack';
}
