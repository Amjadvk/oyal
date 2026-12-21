// The "smart brief" engine behind the card at the top of Today.
// Pure functions over the store: every candidate gets a score, only the worthwhile ones show.

import { dayTotals, fmtWeight, wUnit } from './calc';
import { addDays, daysBetween, fmtDay } from './date';
import { healthTrainingToday, type Derived } from './derived';
import { accuracyText, weekEnergy } from './energy';
import type { State } from './store';

export type BriefAction =
  | { kind: 'scan' }
  | { kind: 'weigh' }
  | { kind: 'workout' }
  | { kind: 'water'; ml: number }
  | { kind: 'coach'; prompt: string }
  | { kind: 'suggest' }
  | { kind: 'logPlanned'; sessionKey: string }
  | { kind: 'energy' }
  | { kind: 'logFree' }
  | { kind: 'tab'; tab: 'fuel' | 'body' | 'train' };

export interface BriefItem {
  id: string;
  score: number; // 0–100; < 30 is never shown
  tone: 'win' | 'nudge' | 'warn' | 'info';
  eyebrow: string;
  headline: string;
  detail?: string;
  /** Optional "now → later → goal" projection rail. */
  projection?: { now: string; mid: string; midLabel: string; goal: string; goalLabel: string; progress: number };
  stats?: { label: string; value: string }[];
  action?: { label: string; do: BriefAction };
}

const hourNow = () => {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
};

/** Share of the day's calories you'd typically have eaten by this hour. */
function expectedKcalShare(h: number) {
  if (h < 9) return 0.1;
  if (h < 12) return 0.1 + ((h - 9) / 3) * 0.2;
  if (h < 15) return 0.3 + ((h - 12) / 3) * 0.25;
  if (h < 18) return 0.55 + ((h - 15) / 3) * 0.1;
  if (h < 21) return 0.65 + ((h - 18) / 3) * 0.3;
  return 1;
}

const fmtK = (n: number) => Math.round(n).toLocaleString();

export function buildBrief(s: State, d: Derived): BriefItem[] {
  const p = s.profile;
  const t = d.targets;
  if (!p || !t) return [];
  const out: BriefItem[] = [];
  const h = hourNow();
  const u = p.units;
  const today = s.daily[d.t] ?? {};
  const eaten = d.totals;
  const kcalLeft = t.kcal - eaten.kcal;
  const proteinLeft = t.protein - eaten.protein;
  const loggedToday = s.foods.some((f) => f.date === d.t);

  // Recent intake (yesterday and the 6 days before).
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(d.t, -i - 1));
  const loggedDays = last7.filter((day) => s.foods.some((f) => f.date === day));
  const avgKcal = loggedDays.length ? loggedDays.reduce((a, day) => a + dayTotals(s.foods, day).kcal, 0) / loggedDays.length : null;
  const proteinHits = loggedDays.filter((day) => dayTotals(s.foods, day).protein >= t.protein * 0.9).length;

  /* ── 1. Where this is heading ─────────────────────────────────────── */
  if (d.rate !== null && d.rate < -0.05 && d.trendKg > p.goalWeightKg) {
    const in4 = d.trendKg + d.rate * 4;
    const total = p.startWeightKg - p.goalWeightKg;
    const progress = total > 0 ? Math.min(1, Math.max(0, (p.startWeightKg - d.trendKg) / total)) : 0;
    const pct = (-d.rate / d.trendKg) * 100;
    out.push({
      id: 'projection',
      score: 72,
      tone: pct > 1.2 ? 'nudge' : 'win',
      eyebrow: 'If you keep this up',
      headline: d.goalDate ? `${fmtWeight(p.goalWeightKg, u, 0)} ${wUnit(u)} by ${fmtDay(d.goalDate, { day: 'numeric', month: 'short', year: daysBetween(d.t, d.goalDate) > 300 ? 'numeric' : undefined })}` : `Down ${fmtWeight(-d.rate, u)} ${wUnit(u)} a week`,
      detail:
        pct > 1.2
          ? `You're losing ${pct.toFixed(1)}% a week — fast enough to cost muscle. Add ~150 kcal on training days.`
          : `Losing ${fmtWeight(-d.rate, u)} ${wUnit(u)}/week (${pct.toFixed(1)}% of bodyweight) — right in the sweet spot.`,
      projection: {
        now: `${fmtWeight(d.trendKg, u)}`,
        mid: `${fmtWeight(Math.max(p.goalWeightKg, in4), u)}`,
        midLabel: 'in 4 wks',
        goal: `${fmtWeight(p.goalWeightKg, u, 0)}`,
        goalLabel: 'goal',
        progress,
      },
      action: { label: 'See trend', do: { kind: 'tab', tab: 'body' } },
    });
  } else if (d.rate !== null && d.rate > 0.05) {
    out.push({
      id: 'gaining',
      score: 78,
      tone: 'warn',
      eyebrow: 'Trend check',
      headline: `Trend is up ${fmtWeight(d.rate, u)} ${wUnit(u)}/week`,
      detail: avgKcal !== null ? `You've averaged ${fmtK(avgKcal)} kcal vs your ${fmtK(t.kcal)} target. Tighten oils, drinks and weekend bites.` : 'Log every meal for a few days so we can see where the extra comes from.',
      action: { label: 'Ask why', do: { kind: 'coach', prompt: 'My weight trend is going up. Look at my recent logs and tell me what to change.' } },
    });
  }

  /* ── 2. What your current eating predicts ─────────────────────────── */
  if (avgKcal !== null && loggedDays.length >= 3) {
    const expectedWeekly = ((t.tdee - avgKcal) * 7) / 7700;
    const planned = t.weeklyLossKg;
    const diff = avgKcal - t.kcal;
    if (Math.abs(diff) > t.kcal * 0.07) {
      out.push({
        id: 'intake-forecast',
        score: diff > 0 ? 68 : 55,
        tone: diff > 0 ? 'nudge' : 'info',
        eyebrow: `Last ${loggedDays.length} logged days`,
        headline: diff > 0 ? `Averaging ${fmtK(diff)} kcal over target` : `Eating ${fmtK(-diff)} kcal under target`,
        detail:
          diff > 0
            ? `At ${fmtK(avgKcal)} kcal/day you'd lose about ${fmtWeight(Math.max(0, expectedWeekly), u)} ${wUnit(u)}/week instead of ${fmtWeight(planned, u)}.`
            : `That's ~${fmtWeight(expectedWeekly, u)} ${wUnit(u)}/week — faster than planned. Make sure protein stays high so the loss is fat, not muscle.`,
        stats: [
          { label: 'avg kcal', value: fmtK(avgKcal) },
          { label: 'protein hit', value: `${proteinHits}/${loggedDays.length}d` },
        ],
      });
    } else if (proteinHits >= Math.max(3, loggedDays.length - 1)) {
      out.push({
        id: 'consistency-win',
        score: 45,
        tone: 'win',
        eyebrow: 'Consistency',
        headline: `Calories on target, protein hit ${proteinHits}/${loggedDays.length} days`,
        detail: 'This is exactly what a good cut looks like. Keep stacking these days.',
      });
    }
  }

  /* ── 3. Today's fuel, paced to the clock ──────────────────────────── */
  if (loggedToday) {
    const share = expectedKcalShare(h);
    if (kcalLeft < -100) {
      out.push({
        id: 'over',
        score: 74,
        tone: 'warn',
        eyebrow: 'Today',
        headline: `${fmtK(-kcalLeft)} kcal over budget`,
        detail: `No big deal — one day doesn't decide a cut. A brisk 30-min walk claws back ~150 kcal; keep the rest of today light and protein-first.`,
      });
    } else if (h >= 15 && proteinLeft > 35 && kcalLeft > 150) {
      const ratio = (proteinLeft * 4) / kcalLeft; // share of remaining kcal that must be protein
      out.push({
        id: 'protein-gap',
        score: ratio > 0.5 ? 80 : 64,
        tone: 'nudge',
        eyebrow: h >= 18 ? 'Dinner plan' : 'Rest of today',
        headline: `${Math.round(proteinLeft)} g protein in ${fmtK(kcalLeft)} kcal`,
        detail:
          ratio > 0.5
            ? 'Tight — go almost pure protein: chicken breast, egg whites, fish, Greek yogurt or a whey shake.'
            : 'Build the next meal around a lean protein, then fill up with veg.',
        action: { label: 'What to eat', do: { kind: 'suggest' } },
      });
    } else if (eaten.kcal > t.kcal * (share + 0.25) && h < 18) {
      out.push({
        id: 'front-loaded',
        score: 58,
        tone: 'nudge',
        eyebrow: 'Pacing',
        headline: `${Math.round((eaten.kcal / t.kcal) * 100)}% of today's calories already`,
        detail: `${fmtK(kcalLeft)} kcal left for the rest of the day — keep the next meal lean and high-volume.`,
      });
    } else if (((h >= 11.5 && h < 14.5) || (h >= 18.5 && h < 21.5)) && kcalLeft > 350) {
      out.push({
        id: 'meal-idea',
        score: 48,
        tone: 'info',
        eyebrow: h < 15 ? 'Lunch time' : 'Dinner time',
        headline: `${fmtK(kcalLeft)} kcal left — here's what fits`,
        detail: `Meal ideas built around what you usually eat, with ${Math.round(Math.max(0, proteinLeft))} g protein still to hit.`,
        action: { label: 'Show ideas', do: { kind: 'suggest' } },
      });
    } else if (h >= 20 && kcalLeft >= 0 && kcalLeft < t.kcal * 0.12 && proteinLeft <= 15) {
      out.push({
        id: 'day-nailed',
        score: 60,
        tone: 'win',
        eyebrow: 'Today',
        headline: 'Calories and protein nailed',
        detail: `${fmtK(eaten.kcal)} kcal, ${Math.round(eaten.protein)} g protein. That's a textbook cut day.`,
      });
    }
  } else if (h >= 13) {
    out.push({
      id: 'not-logged',
      score: h >= 17 ? 62 : 50,
      tone: 'nudge',
      eyebrow: 'Fuel',
      headline: 'Nothing logged yet today',
      detail: 'Snap your next plate — even rough logs keep the trend honest.',
      action: { label: 'Scan a meal', do: { kind: 'scan' } },
    });
  }

  /* ── 4. Training ──────────────────────────────────────────────────── */
  const detected = healthTrainingToday(s, d);
  if (detected) {
    out.push({
      id: 'health-trained',
      score: 84,
      tone: 'win',
      eyebrow: 'Apple Health',
      headline: `${detected.minutes} min of ${detected.label.toLowerCase()} today`,
      detail: detected.flex
        ? "Looks like you trained. Tell Oyal what you did — it'll organise the sets and suggest tomorrow's session."
        : `Looks like you trained. Log it as ${detected.title} so your plan moves on and tomorrow's session is ready.`,
      action: detected.flex ? { label: 'Log it', do: { kind: 'logFree' } } : { label: `Log ${detected.title}`, do: { kind: 'logPlanned', sessionKey: detected.sessionKey } },
    });
  }
  if (!detected && p.trainingMode !== 'flex' && !s.train.active && d.day?.kind === 'workout') {
    const sess = s.plan?.sessions[d.day.sessionKey];
    if (sess && d.day.rolledOver >= 1) {
      out.push({
        id: 'workout-waiting',
        score: 66 + Math.min(10, d.day.rolledOver * 3),
        tone: 'nudge',
        eyebrow: 'Training',
        headline: `${sess.title} has waited ${d.day.rolledOver} day${d.day.rolledOver > 1 ? 's' : ''}`,
        detail: 'Short on time? Do just the first three exercises — strength kept is muscle kept.',
        action: { label: 'Start it', do: { kind: 'workout' } },
      });
    }
  }

  /* ── 5. Recovery (Apple Health) ───────────────────────────────────── */
  const rhrs = last7.map((day) => s.daily[day]?.rhr).filter((x): x is number => !!x);
  if (today.rhr && rhrs.length >= 3) {
    const base = rhrs.reduce((a, b) => a + b, 0) / rhrs.length;
    if (today.rhr - base >= 6) {
      out.push({
        id: 'rhr-up',
        score: 70,
        tone: 'warn',
        eyebrow: 'Recovery',
        headline: `Resting heart rate up ${Math.round(today.rhr - base)} bpm`,
        detail: 'Often a sign of poor sleep, stress or a bug coming on. Train lighter today and prioritise sleep.',
      });
    }
  }
  const sleeps = last7.slice(0, 3).map((day) => s.daily[day]?.sleep).filter((x): x is number => !!x);
  if (sleeps.length >= 2 && sleeps.reduce((a, b) => a + b, 0) / sleeps.length < 6) {
    out.push({
      id: 'sleep-low',
      score: 57,
      tone: 'nudge',
      eyebrow: 'Recovery',
      headline: `Averaging ${(sleeps.reduce((a, b) => a + b, 0) / sleeps.length).toFixed(1)} h sleep`,
      detail: 'Short sleep raises hunger hormones and makes the cut feel twice as hard. Aim for 7 h tonight.',
    });
  }

  /* ── 6. Small daily habits, paced to the clock ────────────────────── */
  if (!s.weights.some((w) => w.date === d.t) && h >= 5 && h < 12) {
    out.push({ id: 'weigh', score: 42, tone: 'info', eyebrow: 'Morning', headline: 'Weigh in before breakfast', detail: 'Same time, same conditions — the trend line does the rest.', action: { label: 'Weigh in', do: { kind: 'weigh' } } });
  }
  const water = today.waterMl ?? 0;
  const waterExpected = t.waterMl * Math.min(1, Math.max(0, (h - 7) / 14));
  if (h >= 12 && water < waterExpected - 750) {
    out.push({
      id: 'water',
      score: 40,
      tone: 'info',
      eyebrow: 'Hydration',
      headline: `${((waterExpected - water) / 1000).toFixed(1)} L behind on water`,
      detail: 'Thirst often shows up as hunger on a cut.',
      action: { label: '+500 ml', do: { kind: 'water', ml: 500 } },
    });
  }
  if (h >= 17 && today.steps !== undefined && today.steps < t.steps * 0.5) {
    out.push({ id: 'steps', score: 44, tone: 'info', eyebrow: 'Movement', headline: `${fmtK(t.steps - today.steps)} steps to go`, detail: 'A 25-minute walk after dinner covers most of it — and helps digestion and sleep.' });
  }

  /* ── 7. Energy balance (Apple Health burn × food logs) ─────────────── */
  const e = d.energy;
  if (e && e.activeFromHealth) {
    const { extra, bonus, baseline } = d.bonus;
    if (extra >= 150) {
      out.push({
        id: 'active-extra',
        score: 63,
        tone: 'win',
        eyebrow: 'Activity',
        headline: `${fmtK(extra)} kcal more active than usual`,
        detail: bonus ? `+${bonus} kcal added to today's budget — the other half stays as extra fat loss.` : `That's ~${fmtWeight(extra / 7700, u, 2)} ${wUnit(u)} of bonus fat loss. Turn on Activity bonus if you'd rather eat some of it back.`,
        action: { label: 'Energy', do: { kind: 'energy' } },
      });
    } else if (h >= 17 && e.active < baseline * 0.45) {
      out.push({
        id: 'low-movement',
        score: 50,
        tone: 'nudge',
        eyebrow: 'Movement',
        headline: 'Low-movement day',
        detail: `${fmtK(e.active)} active kcal vs your usual ~${fmtK(baseline)}. A 20-minute walk burns about 100 kcal.`,
      });
    }
  }
  if (e && loggedToday && h >= 20 && e.deficit > 150) {
    out.push({
      id: 'deficit-today',
      score: 46,
      tone: 'win',
      eyebrow: 'Today',
      headline: `${fmtK(e.deficit)} kcal deficit so far`,
      detail: `Burned ${fmtK(e.burned)}, ate ${fmtK(e.eaten)} — about ${fmtWeight(e.deficit / 7700, u, 2)} ${wUnit(u)} of fat today.`,
      action: { label: 'Details', do: { kind: 'energy' } },
    });
  }
  const wk = weekEnergy(s, d.t, d.trendKg);
  if (wk.complete.length >= 5 && wk.gapPerDay !== null) {
    const off = Math.abs(wk.gapPerDay) > 250;
    out.push({
      id: 'log-accuracy',
      score: off ? 70 : 44,
      tone: off ? 'warn' : 'win',
      eyebrow: 'Logs vs scale',
      headline: off ? (wk.gapPerDay > 0 ? `~${fmtK(wk.gapPerDay)} kcal/day not being logged` : 'Losing faster than your logs say') : 'Your tracking matches the scale',
      detail: accuracyText(wk.gapPerDay),
      action: { label: 'See week', do: { kind: 'energy' } },
    });
  }

  /* ── 8. Milestones ────────────────────────────────────────────────── */
  const lost = p.startWeightKg - d.trendKg;
  const milestone = [2, 5, 10, 15, 20, 25, 30].filter((m) => lost >= m).pop();
  if (milestone && lost - milestone < 0.5) {
    out.push({ id: `milestone-${milestone}`, score: 76, tone: 'win', eyebrow: 'Milestone', headline: `${milestone} ${wUnit(u)} down`, detail: `Trend weight is ${fmtWeight(lost, u)} ${wUnit(u)} below where you started. Take a progress photo — you'll want it later.` });
  }
  if (d.streak >= 7 && d.streak % 7 === 0) {
    out.push({ id: 'streak', score: 52, tone: 'win', eyebrow: 'Streak', headline: `${d.streak}-day logging streak`, detail: 'Consistency beats perfection. This is how cuts actually work.' });
  }

  return out.filter((x) => x.score >= 30).sort((a, b) => b.score - a.score).slice(0, 4);
}

/** Cheap fingerprint of the data an AI brief or insight depends on — regenerate only when it changes. */
export function briefFingerprint(s: State, d: Derived) {
  const t = d.totals;
  const w = s.weights[s.weights.length - 1];
  const day = s.daily[d.t] ?? {};
  const mealsToday = s.foods.filter((f) => f.date === d.t).length;
  const lastW = s.workouts[s.workouts.length - 1];
  return [
    d.t,
    mealsToday,
    Math.round(t.kcal / 50),
    Math.round(t.protein / 10),
    w?.date,
    w?.kg,
    s.workouts.length,
    lastW?.id,
    lastW?.finishedAt ?? lastW?.startedAt,
    d.day?.kind,
    day.activities?.length ?? 0,
    Math.round((day.activeKcal ?? 0) / 100),
    Math.round((day.steps ?? 0) / 2000),
    Math.round((day.waterMl ?? 0) / 750),
    Math.floor(hourNow() / 3),
  ].join('|');
}
