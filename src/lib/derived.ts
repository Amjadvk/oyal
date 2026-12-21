import { useMemo } from 'react';
import { adaptiveTdee, bmi, computeTargets, dayTotals, fmtWeight, projectGoalDate, trendSeries, weeklyRate, wUnit } from './calc';
import { addDays, daysBetween, today } from './date';
import { exName } from './flex';
import { dayState } from './plan';
import { activityBonus, dayEnergy, weekEnergy } from './energy';
import { game } from './game';
import { useStore, type State } from './store';
import type { Insight } from './types';

export function derive(s: State) {
  const t = today();
  const series = trendSeries(s.weights);
  const latest = series[series.length - 1];
  const currentKg = latest?.kg ?? s.profile?.startWeightKg ?? 80;
  const trendKg = latest?.trend ?? currentKg;
  const adaptive = adaptiveTdee(s.weights, s.foods);
  const baseTargets = s.profile ? computeTargets(s.profile, trendKg, s.profile.useAdaptive && adaptive ? adaptive.tdee : null) : null;
  // Today's target grows by any activity bonus earned (only when the user turned it on).
  const bonus = activityBonus(s, t, trendKg);
  const targets = baseTargets && bonus.bonus ? { ...baseTargets, kcal: baseTargets.kcal + bonus.bonus, carbs: baseTargets.carbs + Math.round(bonus.bonus / 4) } : baseTargets;
  const energy = dayEnergy(s, t, t, trendKg);
  const rate = weeklyRate(s.weights);
  const goalDate = s.profile ? projectGoalDate(trendKg, s.profile.goalWeightKg, rate) : null;
  const totals = dayTotals(s.foods, t);
  const day = s.plan ? dayState(s.train, s.plan, s.workouts) : null;
  const streak = loggingStreak(s);
  const g = game(s, targets, trendKg, day?.kind === 'rest' && s.profile?.trainingMode !== 'flex');
  return { t, series, currentKg, trendKg, adaptive, targets, baseTargets, bonus, energy, rate, goalDate, totals, day, streak, game: g, bmi: s.profile ? bmi(trendKg, s.profile.heightCm) : null };
}

export type Derived = ReturnType<typeof derive>;

export function useDerived() {
  const s = useStore((x) => x);
  return useMemo(() => derive(s), [s]);
}

/** Days in a row (ending today or yesterday) with any food logged or a workout. */
function loggingStreak(s: State) {
  const active = new Set([...s.foods.map((f) => f.date), ...s.workouts.map((w) => w.date)]);
  let d = active.has(today()) ? today() : addDays(today(), -1);
  let n = 0;
  while (active.has(d) && n < 1000) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export function weekAdherence(s: State) {
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  return days.map((d) => ({
    date: d,
    trained: s.workouts.some((w) => w.date === d && !w.skipped),
    logged: s.foods.some((f) => f.date === d),
  }));
}

/** Rule-based insights that work with zero AI. */
export function localInsights(s: State, d: Derived): Insight[] {
  const out: Insight[] = [];
  if (!s.profile || !d.targets) return out;
  const units = s.profile.units;
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(d.t, -i - 1));
  const loggedDays = last7.filter((day) => s.foods.some((f) => f.date === day));
  const proteinHits = loggedDays.filter((day) => dayTotals(s.foods, day).protein >= d.targets!.protein * 0.9).length;
  const avgKcal = loggedDays.length ? Math.round(loggedDays.reduce((a, day) => a + dayTotals(s.foods, day).kcal, 0) / loggedDays.length) : 0;

  if (d.rate !== null) {
    const pct = (-d.rate / d.trendKg) * 100;
    if (d.rate > 0.05) out.push({ title: 'Trend is creeping up', body: `Up ${fmtWeight(d.rate, units)} ${wUnit(units)}/week. Tighten logging — oils, drinks and bites add up fast.`, tone: 'warn' });
    else if (pct > 1.2) out.push({ title: 'Losing a bit fast', body: `${pct.toFixed(1)}%/week. Add ~150 kcal (mostly carbs around training) to protect muscle.`, tone: 'nudge' });
    else if (pct >= 0.4) out.push({ title: 'Right on pace', body: `Losing ${fmtWeight(-d.rate, units)} ${wUnit(units)}/week (${pct.toFixed(1)}%). This is the sweet spot — keep going.`, tone: 'win' });
    else out.push({ title: 'Slow week', body: `Only ${fmtWeight(Math.abs(d.rate), units)} ${wUnit(units)}/week. Add 2k steps a day before cutting food.`, tone: 'nudge' });
  }

  if (loggedDays.length >= 3) {
    if (proteinHits >= 5) out.push({ title: 'Protein locked in', body: `Hit protein ${proteinHits} of the last 7 days. That's how you keep muscle on a cut.`, tone: 'win' });
    else out.push({ title: 'Protein gap', body: `Hit protein on ${proteinHits}/${loggedDays.length} logged days. Anchor every meal with 30–40 g.`, tone: 'nudge' });
    if (avgKcal > d.targets.kcal * 1.08) out.push({ title: 'Running over budget', body: `Averaging ${avgKcal} kcal vs ${d.targets.kcal}. Pre-log dinner so the day ends on target.`, tone: 'warn' });
  } else {
    out.push({ title: 'Log 3 days to unlock trends', body: 'Snap every meal for three days and Oyal starts spotting patterns for you.', tone: 'nudge' });
  }

  if (d.day?.kind === 'workout' && d.day.rolledOver >= 2) {
    out.push({ title: 'Session waiting', body: `${s.plan?.sessions[d.day.sessionKey]?.title} has rolled over ${d.day.rolledOver} days. A 30-min version beats skipping.`, tone: 'nudge' });
  }

  // Plateau: trend change < 0.2 kg over 14+ days.
  const recent = d.series.filter((p) => daysBetween(p.date, d.t) <= 16);
  if (recent.length >= 6 && daysBetween(recent[0].date, recent[recent.length - 1].date) >= 13) {
    const delta = recent[recent.length - 1].trend - recent[0].trend;
    if (Math.abs(delta) < 0.2) out.push({ title: 'Plateau spotted', body: 'Flat for 2 weeks. Check sleep and steps first; if both are fine, drop 100–150 kcal.', tone: 'warn' });
  }

  const weeks = daysBetween(s.profile.startDate, d.t) / 7;
  if (weeks >= 10 && weeks < 12) out.push({ title: 'Diet break soon', body: `${Math.floor(weeks)} weeks in. A 1–2 week break at maintenance can reset energy and adherence.`, tone: 'nudge' });

  // Recent PR celebrate
  const lastW = s.workouts.filter((w) => !w.skipped).slice(-1)[0];
  if (lastW && daysBetween(lastW.date, d.t) <= 2) {
    const top = lastW.exercises
      .map((e) => ({ e, best: Math.max(0, ...e.sets.filter((x) => x.done).map((x) => x.w)) }))
      .sort((a, b) => b.best - a.best)[0];
    if (top && top.best > 0) out.push({ title: 'Strength holding', body: `${exName(top.e)} at ${top.best} kg last session. Keeping strength = keeping muscle.`, tone: 'win' });
  }
  return out.slice(0, 4);
}

/** Compact data summary sent to the AI coach. */
export function aiContext(s: State, d: Derived) {
  const p = s.profile;
  if (!p || !d.targets) return 'No profile yet.';
  const t = d.t;
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(t, -i));
  const foodLines = last7
    .map((day) => {
      const tot = dayTotals(s.foods, day);
      return tot.kcal ? `${day}: ${Math.round(tot.kcal)} kcal, P${Math.round(tot.protein)} C${Math.round(tot.carbs)} F${Math.round(tot.fat)}` : null;
    })
    .filter(Boolean)
    .join('; ');
  const todayFoods = s.foods
    .filter((f) => f.date === t)
    .map((f) => `${f.meal}: ${f.title} (${Math.round(f.items.reduce((a, i) => a + i.kcal, 0))} kcal)`)
    .join('; ');
  const weights = d.series
    .slice(-10)
    .map((w) => `${w.date} ${w.kg}kg (trend ${w.trend})`)
    .join('; ');
  const recentW = s.workouts
    .slice(-5)
    .map((w) => `${w.date} ${w.skipped ? 'skipped' : 'did'} ${w.title}`)
    .join('; ');
  const dayLine =
    d.day?.kind === 'workout'
      ? `Today's plan: ${s.plan?.sessions[d.day.sessionKey].title}${d.day.rolledOver ? ` (rolled over ${d.day.rolledOver} days)` : ''}`
      : d.day?.kind === 'rest'
        ? 'Today: rest day'
        : d.day?.kind === 'done'
          ? `Today: finished ${d.day.workout.title}`
          : '';
  const water = s.daily[t]?.waterMl ?? 0;
  const steps = s.daily[t]?.steps ?? 0;
  const vitals = last7
    .map((day) => {
      const x = s.daily[day];
      if (!x) return null;
      const bits = [x.steps ? `${x.steps} steps` : '', x.activeKcal ? `${Math.round(x.activeKcal)} active kcal` : '', x.exerciseMin ? `${x.exerciseMin} exercise min` : '', ...(x.activities ?? []).map((a) => `${a.type} ${a.minutes}min`), x.sleep ? `${x.sleep}h sleep` : '', x.rhr ? `RHR ${x.rhr}` : ''].filter(Boolean);
      return bits.length ? `${day}: ${bits.join(', ')}` : null;
    })
    .filter(Boolean)
    .join('; ');
  const now = new Date();
  const clock = `Local time now: ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}, ${now.toLocaleDateString([], { weekday: 'long' })}. Judge timing questions (late-night eating, training late, sleep) against this.`;
  return [
    clock,
    `Profile: ${p.name || 'User'}, ${p.sex}, ${p.age}y, ${p.heightCm}cm. Start ${p.startWeightKg}kg → goal ${p.goalWeightKg}kg. Phase: fat-loss cut since ${p.startDate}. Pace: ${p.pace}. Training ${p.daysPerWeek}x/week at ${p.equipment}, ${p.experience}. Limitations: ${p.limitations.join(', ') || 'none'}. Diet: ${p.diet}${p.cuisine ? `, usual cuisine ${p.cuisine}` : ''}.`,
    `Current trend weight ${d.trendKg.toFixed(1)}kg, BMI ${d.bmi?.toFixed(1)}. Weekly rate: ${d.rate === null ? 'not enough data' : `${d.rate.toFixed(2)} kg/week`}.${d.goalDate ? ` Projected goal date ${d.goalDate}.` : ''}`,
    `Targets: ${d.targets.kcal} kcal, protein ${d.targets.protein}g, carbs ${d.targets.carbs}g, fat ${d.targets.fat}g, fiber ${d.targets.fiber}g, water ${d.targets.waterMl}ml, steps ${d.targets.steps}. Est. maintenance ${d.targets.tdee} kcal${d.adaptive ? ` (data-driven estimate ${d.adaptive.tdee})` : ''}.`,
    `Today (${t}) so far: ${Math.round(d.totals.kcal)} kcal, P${Math.round(d.totals.protein)} C${Math.round(d.totals.carbs)} F${Math.round(d.totals.fat)} fiber ${Math.round(d.totals.fiber)}. Remaining ${Math.round(d.targets.kcal - d.totals.kcal)} kcal. Water ${water}ml. Steps ${steps}. Meals: ${todayFoods || 'none yet'}.`,
    dayLine,
    `Last 7 days intake: ${foodLines || 'none logged'}.`,
    energyLine(s, d),
    `Recent weigh-ins: ${weights || 'none'}.`,
    `Recent workouts: ${recentW || 'none yet'}. Plan: ${s.plan?.name}.`,
    `Activity & recovery (Apple Health / manual): ${vitals || 'none'}. Active energy is informational — do not suggest eating it back on a cut.`,
  ].join('\n');
}

export function foodContext(s: State, d: Derived) {
  if (!s.profile || !d.targets) return '';
  return `On a fat-loss cut. ${Math.round(d.targets.kcal - d.totals.kcal)} kcal and ${Math.round(d.targets.protein - d.totals.protein)} g protein left today. Diet: ${s.profile.diet}.${s.profile.cuisine ? ` Usually eats ${s.profile.cuisine} food.` : ''}`;
}

/** Apple Health shows real training today, but nothing is logged in Oyal yet. */
export function healthTrainingToday(s: State, d: Derived) {
  const flex = s.profile?.trainingMode === 'flex';
  if (s.train.active) return null;
  if (flex ? s.workouts.some((w) => w.date === d.t && !w.skipped) || s.daily[d.t]?.rest : d.day?.kind !== 'workout') return null;
  const day = s.daily[d.t];
  if (!day) return null;
  const strength = (day.activities ?? []).filter((a) => /strength|functional|core|cross|hiit|weight/i.test(a.type) && a.minutes >= 15);
  const minutes = strength.length ? strength.reduce((a, x) => a + x.minutes, 0) : (day.exerciseMin ?? 0);
  if (!strength.length && minutes < 25) return null;
  const label = strength[0]?.type ?? 'exercise';
  if (flex) return { minutes: Math.round(minutes), sessionKey: 'FREE', title: 'your workout', label, flex: true as const };
  if (d.day?.kind !== 'workout') return null;
  const session = s.plan?.sessions[d.day.sessionKey];
  if (!session) return null;
  return { minutes: Math.round(minutes), sessionKey: d.day.sessionKey, title: session.title, label, flex: false as const };
}

function energyLine(s: State, d: Derived) {
  const e = d.energy;
  if (!e) return '';
  const w = weekEnergy(s, d.t, d.trendKg);
  const parts = [
    `Energy today so far: eaten ${e.eaten}, burned ${e.burned} (resting ${e.resting}, active ${e.active}${e.activeFromHealth ? ' from Apple Health' : ' estimated'}, digestion ${e.digestion}), deficit ${e.deficit} kcal.`,
    d.bonus.extra ? `Active ${d.bonus.extra} kcal above usual today${d.bonus.bonus ? `; ${d.bonus.bonus} kcal added to today's target` : ''}.` : '',
    w.complete.length >= 3 ? `Last ${w.complete.length} complete days: total deficit ${w.totalDeficit} kcal → predicts ${w.predictedKg.toFixed(2)} kg fat loss${w.actualKg !== null ? `; scale trend changed ${(-w.actualKg).toFixed(2)} kg` : ''}.` : '',
  ];
  return parts.filter(Boolean).join(' ');
}
