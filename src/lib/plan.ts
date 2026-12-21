import { candidates, EX_BY_ID } from './exercises';
import { addDays, daysBetween, today } from './date';
import type { Plan, Profile, SessionPlan, SetLog, SlotPlan, TrainState, Workout } from './types';

type SlotDef = { p: string; sets: number; reps: [number, number]; v?: number };
type SessionDef = { key: string; title: string; focus: string; slots: SlotDef[] };

const C = (p: string, sets: number, lo: number, hi: number, v = 0): SlotDef => ({ p, sets, reps: [lo, hi], v });

const SESSIONS: Record<string, SessionDef> = {
  FA: { key: 'FA', title: 'Full Body A', focus: 'Squat · Press · Row', slots: [C('squat', 3, 6, 8), C('hpush', 3, 6, 8), C('hpull', 3, 8, 10), C('hinge', 2, 8, 10), C('lateral', 2, 12, 15), C('core', 2, 10, 12)] },
  FB: { key: 'FB', title: 'Full Body B', focus: 'Hinge · Overhead · Pull', slots: [C('hinge', 3, 6, 8), C('vpush', 3, 8, 10), C('vpull', 3, 8, 10), C('lunge', 2, 8, 10), C('triceps', 2, 10, 12), C('biceps', 2, 10, 12)] },
  FC: { key: 'FC', title: 'Full Body C', focus: 'Single leg · Incline · Back', slots: [C('lunge', 3, 8, 10), C('ipush', 3, 8, 10), C('hpull', 3, 10, 12, 1), C('ham', 2, 10, 12), C('rear', 2, 12, 15), C('core', 2, 10, 12, 1)] },
  UA: { key: 'UA', title: 'Upper A', focus: 'Heavy press & row', slots: [C('hpush', 4, 6, 8), C('hpull', 4, 8, 10), C('vpush', 3, 8, 10), C('vpull', 3, 10, 12), C('lateral', 3, 12, 15), C('triceps', 2, 10, 12), C('biceps', 2, 10, 12)] },
  LA: { key: 'LA', title: 'Lower A', focus: 'Squat focus', slots: [C('squat', 4, 6, 8), C('hinge', 3, 8, 10), C('lunge', 2, 8, 10), C('ham', 3, 10, 12), C('calf', 3, 12, 15), C('core', 2, 10, 12)] },
  UB: { key: 'UB', title: 'Upper B', focus: 'Incline & lats', slots: [C('ipush', 3, 8, 10), C('vpull', 4, 8, 10), C('hpull', 3, 10, 12, 1), C('fly', 2, 12, 15), C('rear', 3, 12, 15), C('biceps', 2, 10, 12, 1), C('triceps', 2, 10, 12, 1)] },
  LB: { key: 'LB', title: 'Lower B', focus: 'Hinge focus', slots: [C('hinge', 4, 6, 8), C('squat', 3, 10, 12, 1), C('quad', 3, 12, 15), C('ham', 3, 10, 12, 1), C('calf', 3, 12, 15, 1), C('core', 2, 10, 12, 1)] },
  PU: { key: 'PU', title: 'Push', focus: 'Chest · Shoulders · Triceps', slots: [C('hpush', 4, 6, 8), C('vpush', 3, 8, 10), C('ipush', 3, 8, 10), C('lateral', 3, 12, 15), C('triceps', 3, 10, 12), C('fly', 2, 12, 15)] },
  PL: { key: 'PL', title: 'Pull', focus: 'Back · Rear delts · Biceps', slots: [C('vpull', 4, 6, 8), C('hpull', 4, 8, 10), C('rear', 3, 12, 15), C('biceps', 3, 8, 10), C('biceps', 2, 10, 12, 1), C('core', 2, 10, 12)] },
  LG: { key: 'LG', title: 'Legs', focus: 'Quads · Hams · Glutes', slots: [C('squat', 4, 6, 8), C('hinge', 3, 8, 10), C('lunge', 3, 8, 10), C('quad', 2, 12, 15), C('ham', 3, 10, 12), C('calf', 3, 12, 15)] },
  PU2: { key: 'PU2', title: 'Push II', focus: 'Incline & shoulders', slots: [C('ipush', 4, 6, 8, 0), C('hpush', 3, 8, 10, 1), C('vpush', 3, 8, 10, 1), C('lateral', 4, 12, 15, 1), C('triceps', 3, 10, 12, 1), C('fly', 2, 12, 15, 1)] },
  PL2: { key: 'PL2', title: 'Pull II', focus: 'Rows & arms', slots: [C('hpull', 4, 6, 8, 1), C('vpull', 3, 8, 10, 1), C('rear', 3, 12, 15, 1), C('biceps', 3, 10, 12, 1), C('biceps', 2, 10, 12), C('core', 2, 10, 12, 1)] },
  LG2: { key: 'LG2', title: 'Legs II', focus: 'Posterior chain', slots: [C('hinge', 4, 6, 8, 1), C('squat', 3, 10, 12, 1), C('lunge', 3, 10, 12, 1), C('ham', 3, 10, 12, 1), C('calf', 3, 12, 15, 1), C('core', 2, 10, 12)] },
};

const CYCLES: Record<number, { name: string; cycle: string[] }> = {
  3: { name: 'Full Body ×3', cycle: ['FA', 'REST', 'FB', 'REST', 'FC', 'REST', 'REST'] },
  4: { name: 'Upper / Lower', cycle: ['UA', 'LA', 'REST', 'UB', 'LB', 'REST', 'REST'] },
  5: { name: 'Upper / Lower + PPL', cycle: ['UA', 'LA', 'REST', 'PU', 'PL', 'LG', 'REST'] },
  6: { name: 'Push / Pull / Legs ×2', cycle: ['PU', 'PL', 'LG', 'PU2', 'PL2', 'LG2', 'REST'] },
};

const SLOTS_FOR_MIN: Record<number, number> = { 45: 5, 60: 6, 75: 7, 90: 8 };

export function generatePlan(p: Profile): Plan {
  const { name, cycle } = CYCLES[p.daysPerWeek];
  const sessions: Record<string, SessionPlan> = {};
  const lowImpact = p.limitations.includes('knees');
  for (const key of new Set(cycle.filter((c) => c !== 'REST'))) {
    const def = SESSIONS[key];
    const slots: SlotPlan[] = def.slots.slice(0, SLOTS_FOR_MIN[p.sessionMin]).map((s, i) => {
      const cands = candidates(s.p, p.equipment, p.limitations);
      const ex = cands[Math.min(s.v ?? 0, cands.length - 1)];
      const compound = ['hpush', 'ipush', 'vpush', 'vpull', 'hpull', 'squat', 'hinge', 'lunge'].includes(s.p);
      let sets = s.sets;
      if (p.experience === 'beginner') sets = Math.max(2, sets - (i < 2 ? 1 : 0));
      if (p.experience === 'advanced' && i < 2) sets += 1;
      return {
        key: `${key}-${i}`,
        pattern: s.p,
        exId: ex.id,
        sets,
        reps: s.reps,
        restSec: compound ? (i === 0 ? 150 : 120) : 75,
      };
    });
    const cardioMin = p.sessionMin >= 75 ? 20 : p.sessionMin >= 60 ? 15 : 10;
    const cardio =
      p.equipment === 'gym'
        ? { name: lowImpact ? 'Bike — steady zone 2' : 'Incline treadmill walk', minutes: cardioMin, note: lowImpact ? 'Easy pace, conversational breathing.' : '10–12% incline, 5–6 km/h, no holding rails.' }
        : { name: lowImpact ? 'Brisk walk' : 'Brisk walk or easy jog', minutes: cardioMin + 5, note: 'Conversational pace. This is fat-loss cardio, not a test.' };
    sessions[key] = { key, title: def.title, focus: def.focus, slots, cardio };
  }
  return { version: 1, name, createdAt: new Date().toISOString(), sessions, cycle };
}

export function initialTrain(): TrainState {
  return { cursor: 0, evaluatedThrough: addDays(today(), -1), overrides: {} };
}

export type DayState =
  | { kind: 'done'; workout: Workout; next: string }
  | { kind: 'workout'; sessionKey: string; rolledOver: number }
  | { kind: 'rest'; next: string; chosen: boolean };

/**
 * Advance the cycle for every fully-passed day since we last looked.
 * - A rest day is "used" by a calendar day passing.
 * - A missed workout day does NOT advance — the same session rolls to the next day.
 * - Completing/skipping a workout advances the cursor immediately (in finishWorkout).
 */
export function evaluate(train: TrainState, plan: Plan, workouts: Workout[], now = today()): TrainState {
  let { cursor, evaluatedThrough, dueSince } = train;
  const yesterday = addDays(now, -1);
  if (evaluatedThrough >= yesterday) return train;
  const trainedDates = new Set(workouts.map((w) => w.date));
  let d = addDays(evaluatedThrough, 1);
  let guard = 0;
  while (d <= yesterday && guard++ < 400) {
    const item = plan.cycle[cursor % plan.cycle.length];
    if (!trainedDates.has(d) && item === 'REST') {
      cursor++;
      if (plan.cycle[cursor % plan.cycle.length] !== 'REST') dueSince = addDays(d, 1);
    }
    d = addDays(d, 1);
  }
  return {
    ...train,
    cursor: cursor % plan.cycle.length,
    evaluatedThrough: yesterday,
    dueSince,
    restDayTaken: train.restDayTaken === now ? now : undefined,
  };
}

export function nextTrainingKey(plan: Plan, cursor: number) {
  for (let i = 0; i < plan.cycle.length; i++) {
    const k = plan.cycle[(cursor + i) % plan.cycle.length];
    if (k !== 'REST') return k;
  }
  return plan.cycle[0];
}

export function dayState(train: TrainState, plan: Plan, workouts: Workout[], now = today()): DayState {
  const doneToday = workouts.filter((w) => w.date === now && !w.skipped).pop();
  if (doneToday) return { kind: 'done', workout: doneToday, next: nextTrainingKey(plan, train.cursor) };
  const item = plan.cycle[train.cursor % plan.cycle.length];
  if (train.restDayTaken === now) return { kind: 'rest', next: nextTrainingKey(plan, train.cursor), chosen: true };
  if (item === 'REST') return { kind: 'rest', next: nextTrainingKey(plan, train.cursor), chosen: false };
  const rolledOver = train.dueSince ? Math.max(0, daysBetween(train.dueSince, now)) : 0;
  return { kind: 'workout', sessionKey: item, rolledOver };
}

/** Upcoming week preview from cursor (assumes you train on schedule). */
export function upcoming(plan: Plan, cursor: number, count = 7) {
  return Array.from({ length: count }, (_, i) => ({ date: addDays(today(), i), key: plan.cycle[(cursor + i) % plan.cycle.length] }));
}

/* ───────────── progression ───────────── */

export function lastPerformance(workouts: Workout[], exId: string): SetLog[] | null {
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i];
    if (w.skipped) continue;
    const ex = w.exercises.find((e) => e.exId === exId);
    const done = ex?.sets.filter((s) => s.done);
    if (done && done.length) return done;
  }
  return null;
}

export interface Suggestion {
  weight: number;
  reps: number;
  reason: string;
  last: SetLog[] | null;
}

export function suggest(workouts: Workout[], slot: SlotPlan, exId: string): Suggestion {
  const last = lastPerformance(workouts, exId);
  const ex = EX_BY_ID[exId];
  const [lo, hi] = slot.reps;
  if (!last) return { weight: 0, reps: lo, reason: ex?.bodyweight ? 'First time — find a clean rep range.' : 'First time — pick a weight you could do 2–3 more reps with.', last };
  const top = Math.max(...last.map((s) => s.w));
  const working = last.filter((s) => s.w === top);
  const allHitTop = working.length >= Math.min(slot.sets, last.length) && working.every((s) => s.r >= hi);
  if (allHitTop && top > 0) {
    const inc = ex?.lower ? 5 : 2.5;
    return { weight: top + inc, reps: lo, reason: `Hit ${hi} reps on every set — add ${inc} kg.`, last };
  }
  if (allHitTop && top === 0) return { weight: 0, reps: hi + 2, reason: 'Owned the rep range — push for +2 reps.', last };
  const minReps = Math.min(...working.map((s) => s.r));
  const target = Math.min(hi, minReps + 1);
  return { weight: top, reps: Math.max(lo, target), reason: `Same weight, beat ${minReps} reps.`, last };
}

export function buildWorkout(plan: Plan, sessionKey: string, train: TrainState, workouts: Workout[]): Workout {
  const s = plan.sessions[sessionKey];
  return {
    id: crypto.randomUUID(),
    date: today(),
    sessionKey,
    title: s.title,
    startedAt: Date.now(),
    exercises: s.slots.map((slot) => {
      const exId = train.overrides[slot.key] ?? slot.exId;
      const sug = suggest(workouts, slot, exId);
      return { slotKey: slot.key, exId, sets: Array.from({ length: slot.sets }, () => ({ w: sug.weight, r: sug.reps, done: false })) };
    }),
  };
}

export function volume(w: Workout) {
  return w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).reduce((b, s) => b + s.w * s.r, 0), 0);
}

export function setsDone(w: Workout) {
  return w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0);
}

export function setsTotal(w: Workout) {
  return w.exercises.reduce((a, e) => a + e.sets.length, 0);
}

/** Estimated 1RM PRs set in this workout vs. history. */
export function findPRs(w: Workout, history: Workout[]) {
  const prs: { exId: string; e1rm: number }[] = [];
  const e1 = (s: SetLog) => (s.w > 0 ? s.w * (1 + s.r / 30) : 0);
  for (const ex of w.exercises) {
    const best = Math.max(0, ...ex.sets.filter((s) => s.done).map(e1));
    if (!best) continue;
    const prev = Math.max(
      0,
      ...history.filter((h) => h.id !== w.id).flatMap((h) => h.exercises.filter((e) => e.exId === ex.exId).flatMap((e) => e.sets.filter((s) => s.done).map(e1))),
    );
    if (prev > 0 && best > prev + 0.01) prs.push({ exId: ex.exId, e1rm: Math.round(best * 10) / 10 });
  }
  return prs;
}

export function sessionMinutes(s: SessionPlan) {
  const work = s.slots.reduce((a, sl) => a + sl.sets * (45 + sl.restSec), 0) / 60;
  return Math.round((work + s.cardio.minutes + 5) / 5) * 5;
}
