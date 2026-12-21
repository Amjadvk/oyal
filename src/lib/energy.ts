// Energy balance: what you ate vs what you burned, combining Apple Health activity
// with a resting-burn estimate. Burn = resting + active (Health) + digestion (~10% of intake).

import { ACTIVITY, bmr, dayTotals, trendSeries } from './calc';
import { addDays, daysBetween } from './date';
import type { State } from './store';
import type { Profile } from './types';

const TEF = 0.1; // thermic effect of food
const KCAL_PER_KG = 7700;
export const BONUS_SHARE = 0.5; // share of extra activity you can eat back
export const BONUS_CAP = 400;

export interface DayEnergy {
  date: string;
  eaten: number;
  resting: number;
  active: number;
  digestion: number;
  burned: number;
  deficit: number; // burned − eaten (positive = deficit)
  activeFromHealth: boolean;
  logged: boolean;
  partial: boolean; // today, still in progress
}

/** Active calories your activity level already assumes, per day. */
export function baselineActive(p: Profile, kg: number) {
  const b = bmr(p, kg);
  return Math.max(150, Math.round(b * ACTIVITY[p.activity].mult - b * (1 + TEF)));
}

function dayFraction(now = new Date()) {
  return (now.getHours() * 60 + now.getMinutes()) / 1440;
}

export function dayEnergy(s: State, date: string, today: string, kg: number): DayEnergy | null {
  const p = s.profile;
  if (!p) return null;
  const partial = date === today;
  // Health's resting energy is already "so far" for today; the formula estimate needs prorating.
  const healthResting = s.daily[date]?.restingKcal;
  const resting = Math.round(healthResting ?? (partial ? bmr(p, kg) * dayFraction() : bmr(p, kg)));
  const eaten = Math.round(dayTotals(s.foods, date).kcal);
  const healthActive = s.daily[date]?.activeKcal;
  const active = Math.round(healthActive ?? (partial ? baselineActive(p, kg) * dayFraction() : baselineActive(p, kg)));
  const digestion = Math.round(eaten * TEF);
  const burned = resting + active + digestion;
  return {
    date,
    eaten,
    resting,
    active,
    digestion,
    burned,
    deficit: burned - eaten,
    activeFromHealth: healthActive !== undefined,
    logged: s.foods.some((f) => f.date === date),
    partial,
  };
}

/** Extra food you've earned today by moving more than your usual (0 if the bonus is off). */
export function activityBonus(s: State, today: string, kg: number) {
  const p = s.profile;
  const active = s.daily[today]?.activeKcal;
  if (!p || active === undefined) return { extra: 0, bonus: 0, baseline: p ? baselineActive(p, kg) : 0 };
  const baseline = baselineActive(p, kg);
  const extra = Math.max(0, Math.round(active - baseline));
  const bonus = p.activityBonus ? Math.min(BONUS_CAP, Math.round((extra * BONUS_SHARE) / 10) * 10) : 0;
  return { extra, bonus, baseline };
}

/** Last N complete days, plus a check of logged deficit vs the scale trend. */
export function weekEnergy(s: State, today: string, kg: number, n = 7) {
  const days = Array.from({ length: n }, (_, i) => addDays(today, i - n + 1))
    .map((d) => dayEnergy(s, d, today, kg))
    .filter((x): x is DayEnergy => !!x);
  const complete = days.filter((d) => !d.partial && d.logged && d.eaten > 600);
  const totalDeficit = complete.reduce((a, d) => a + d.deficit, 0);
  const predictedKg = totalDeficit / KCAL_PER_KG;

  // Scale trend change over the same span.
  let actualKg: number | null = null;
  if (complete.length >= 4) {
    const from = complete[0].date;
    const to = addDays(complete[complete.length - 1].date, 1);
    const series = trendSeries(s.weights);
    const at = (date: string) => {
      const before = series.filter((p) => p.date <= date);
      return before.length ? before[before.length - 1].trend : null;
    };
    const a = at(from);
    const b = at(to);
    const span = daysBetween(from, to);
    if (a !== null && b !== null && span >= 4 && series.some((p) => p.date >= from)) actualKg = a - b;
  }
  // Positive gap = you lost less than your logs predict → likely under-logged kcal per day.
  const gapPerDay = actualKg !== null && complete.length ? Math.round(((predictedKg - actualKg) * KCAL_PER_KG) / complete.length) : null;
  return { days, complete, totalDeficit, predictedKg, actualKg, gapPerDay };
}

export function accuracyText(gap: number | null) {
  if (gap === null) return 'Weigh in a few more mornings this week to compare against your logs.';
  if (gap > 250) return `You're losing less than your logs predict — about ${gap} kcal/day isn't being counted. Usual suspects: cooking oil, drinks, bites and sauces.`;
  if (gap < -250) return `You're losing more than your logs predict (~${-gap} kcal/day). Great — but check you're not under-eating protein.`;
  return 'Your logs and the scale agree — your tracking is accurate.';
}
