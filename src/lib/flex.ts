// Freestyle training: log whatever you trained, Oyal learns your pattern and suggests what's next.

import { addDays, daysBetween, today } from './date';
import { EXERCISES, EX_BY_ID } from './exercises';
import type { ExerciseLog, MuscleGroup, SetLog, Workout } from './types';

export const GROUP_LABEL: Record<MuscleGroup, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  biceps: 'Biceps',
  triceps: 'Triceps',
  legs: 'Legs',
  core: 'Core',
  cardio: 'Cardio',
};

/** Days a muscle group typically needs before it's trained hard again. */
const RECOVERY: Record<MuscleGroup, number> = { chest: 2, back: 2, shoulders: 2, biceps: 1, triceps: 1, legs: 2, core: 1, cardio: 0 };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|an|machine|exercise)\b/g, '').replace(/\s+/g, ' ').trim();
export const slug = (s: string) => norm(s).replace(/ /g, '-');

/** Display name for any logged exercise (library or freestyle). */
export function exName(e: Pick<ExerciseLog, 'exId' | 'name'>) {
  return e.name ?? EX_BY_ID[e.exId]?.name ?? e.exId.replace(/^custom:/, '').replace(/-/g, ' ');
}

const muscleToGroup = (m: string): MuscleGroup | null => {
  const x = m.toLowerCase();
  if (x.includes('chest')) return 'chest';
  if (x.includes('lat') || x.includes('back') || x.includes('rear')) return 'back';
  if (x.includes('delt') || x.includes('shoulder')) return 'shoulders';
  if (x.includes('bicep') || x.includes('forearm')) return 'biceps';
  if (x.includes('tricep')) return 'triceps';
  if (/(quad|ham|glute|calf|calves)/.test(x)) return 'legs';
  if (/(core|ab|oblique)/.test(x)) return 'core';
  return null;
};

export function exerciseGroup(e: ExerciseLog): MuscleGroup | null {
  if (e.group) return e.group;
  const lib = EX_BY_ID[e.exId];
  return lib ? muscleToGroup(lib.muscles[0]) : null;
}

/** Map a spoken/typed exercise name to a library id when it's clearly the same movement. */
export function matchExercise(name: string): string | null {
  const n = norm(name);
  if (!n) return null;
  const exact = EXERCISES.find((e) => norm(e.name) === n);
  if (exact) return exact.id;
  // All words of the library name present in the spoken name (e.g. "flat barbell bench press").
  const contains = EXERCISES.filter((e) => norm(e.name).split(' ').every((w) => n.includes(w))).sort((a, b) => b.name.length - a.name.length)[0];
  return contains?.id ?? null;
}

export function workoutGroups(w: Workout): MuscleGroup[] {
  if (w.groups?.length) return w.groups.filter((g) => g !== 'cardio');
  const set = new Set<MuscleGroup>();
  w.exercises.forEach((e) => {
    if (e.sets.some((s) => s.done)) {
      const g = exerciseGroup(e);
      if (g && g !== 'cardio') set.add(g);
    }
  });
  return [...set];
}

const keyOf = (groups: MuscleGroup[]) => [...groups].sort().join('+');
export const groupsTitle = (groups: MuscleGroup[]) => groups.map((g) => GROUP_LABEL[g]).join(' & ');

export interface FlexSuggestion {
  kind: 'train' | 'rest' | 'start';
  when: 'today' | 'tomorrow';
  title: string;
  groups: MuscleGroup[];
  why: string;
  pattern?: string; // e.g. "Chest & Triceps → Back & Biceps → Legs"
  exercises: { exId: string; name: string; last: SetLog[]; target: string }[];
  daysSince: Partial<Record<MuscleGroup, number>>;
}

/** How to beat last time: +2.5 kg if every set hit 10+, otherwise same weight, one more rep. */
function progression(last: SetLog[]) {
  const done = last.filter((s) => s.done || s.r > 0);
  if (!done.length) return '';
  const top = Math.max(...done.map((s) => s.w));
  const atTop = done.filter((s) => s.w === top);
  const minR = Math.min(...atTop.map((s) => s.r));
  if (top === 0) return `${atTop.length} × ${minR + 1}+ reps`;
  if (minR >= 10) return `${atTop.length} × 8–10 @ ${top + 2.5} kg`;
  return `${atTop.length} × ${minR + 1} @ ${top} kg`;
}

export function flexSuggestion(workouts: Workout[], now = today(), restToday = false): FlexSuggestion {
  const done = workouts.filter((w) => !w.skipped && workoutGroups(w).length).sort((a, b) => a.date.localeCompare(b.date) || a.startedAt - b.startedAt);
  const trainedToday = done.some((w) => w.date === now);
  const when: FlexSuggestion['when'] = trainedToday || restToday ? 'tomorrow' : 'today';
  const ref = when === 'tomorrow' ? addDays(now, 1) : now;

  if (!done.length) {
    return {
      kind: 'start',
      when,
      title: 'Log your first session',
      groups: [],
      why: "Train however you like — tell Oyal what you did and it learns your split to suggest what's next.",
      exercises: [],
      daysSince: {},
    };
  }

  // Days since each group was last trained (relative to the day we're suggesting for).
  const daysSince: Partial<Record<MuscleGroup, number>> = {};
  for (const w of done) for (const g of workoutGroups(w)) daysSince[g] = daysBetween(w.date, ref);

  // Too many days in a row → rest.
  const trainedDays = new Set(done.map((w) => w.date));
  let streak = 0;
  for (let d = addDays(ref, -1); trainedDays.has(d); d = addDays(d, -1)) streak++;
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(ref, -i - 1)).filter((d) => trainedDays.has(d)).length;
  if (!restToday && (streak >= 4 || last7 >= 6)) {
    return {
      kind: 'rest',
      when,
      title: 'Rest & recover',
      groups: [],
      why: `${streak >= 4 ? `${streak} days in a row` : `${last7} of the last 7 days`} trained. On a cut, recovery is where you keep muscle — walk, stretch, sleep.`,
      exercises: [],
      daysSince,
    };
  }

  // Your recurring sessions (by muscle-group combo) from the last 6 weeks.
  // After a long break there may be nothing in that window, so fall back to the last dozen sessions.
  const inWindow = done.filter((w) => w.date >= addDays(now, -42));
  const recent = inWindow.length ? inWindow : done.slice(-12);
  const templates = new Map<string, { groups: MuscleGroup[]; count: number; last: Workout }>();
  for (const w of recent) {
    const groups = workoutGroups(w);
    const k = keyOf(groups);
    const t = templates.get(k);
    templates.set(k, { groups, count: (t?.count ?? 0) + 1, last: w });
  }
  // What usually follows what (your split order).
  const transitions = new Map<string, Map<string, number>>();
  for (let i = 1; i < recent.length; i++) {
    const a = keyOf(workoutGroups(recent[i - 1]));
    const b = keyOf(workoutGroups(recent[i]));
    if (!transitions.has(a)) transitions.set(a, new Map());
    transitions.get(a)!.set(b, (transitions.get(a)!.get(b) ?? 0) + 1);
  }
  const lastKey = keyOf(workoutGroups(done[done.length - 1]));
  const next = transitions.get(lastKey);
  const nextTotal = next ? [...next.values()].reduce((a, b) => a + b, 0) : 0;

  const scored = [...templates.entries()]
    .map(([k, t]) => {
      const recovery = Math.min(...t.groups.map((g) => (daysSince[g] ?? 30) - RECOVERY[g])); // ≥0 = recovered
      const freshness = Math.min(...t.groups.map((g) => daysSince[g] ?? 30));
      const follows = next && nextTotal ? (next.get(k) ?? 0) / nextTotal : 0;
      const score = (recovery >= 0 ? 3 : -4) + Math.min(freshness, 7) * 0.6 + follows * 4 + Math.min(t.count, 5) * 0.15 - (k === lastKey ? 3 : 0);
      return { k, t, score, follows };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const groups = best.t.groups;
  const ex = best.t.last.exercises
    .filter((e) => e.sets.length && exerciseGroup(e) !== 'cardio')
    .map((e) => ({ exId: e.exId, name: exName(e), last: e.sets, target: progression(e.sets) }));

  // Readable split order, from the most common transitions.
  const order: string[] = [];
  let cur = lastKey;
  for (let i = 0; i < 5; i++) {
    const n = transitions.get(cur);
    if (!n) break;
    const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!top || order.includes(top)) break;
    order.push(top);
    cur = top;
  }
  const pattern =
    order.length >= 2
      ? [lastKey, ...order].map((k) => groupsTitle(k.split('+') as MuscleGroup[])).join(' → ')
      : undefined;

  const ds = Math.min(...groups.map((g) => daysSince[g] ?? 30));
  const why =
    best.follows >= 0.5
      ? `You usually do this after ${groupsTitle(lastKey.split('+') as MuscleGroup[])}. ${groupsTitle(groups)} last trained ${ds} day${ds === 1 ? '' : 's'} ago.`
      : `${groupsTitle(groups)} is your most rested split (${ds} day${ds === 1 ? '' : 's'} since) and fully recovered.`;

  return { kind: 'train', when, title: groupsTitle(groups), groups, why, pattern, exercises: ex.slice(0, 7), daysSince };
}

/** Compact history text for the AI planner (newest first). */
export function historyText(workouts: Workout[], days = 21) {
  const cutoff = addDays(today(), -days);
  return workouts
    .filter((w) => !w.skipped && w.date >= cutoff)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12)
    .map((w) => {
      const ex = w.exercises
        .filter((e) => e.sets.some((s) => s.done))
        .map((e) => `${exName(e)} ${e.sets.filter((s) => s.done).map((s) => (s.w ? `${s.w}×${s.r}` : `${s.r}`)).join(',')}`)
        .join('; ');
      return `${w.date} — ${w.title}${w.groups?.length ? ` [${w.groups.join(', ')}]` : ''}: ${ex}${w.cardio ? `; cardio ${w.cardio.name} ${w.cardio.minutes}m` : ''}`;
    })
    .join('\n');
}

/** Exercise names the user has used, so voice logs reuse them consistently. */
export function knownExerciseNames(workouts: Workout[]) {
  const names = new Map<string, number>();
  for (const w of workouts) for (const e of w.exercises) if (e.sets.some((s) => s.done)) names.set(exName(e), (names.get(exName(e)) ?? 0) + 1);
  return [...names.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}
