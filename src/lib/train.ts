import { actions, getState } from './store';
import { today } from './date';
import { buildWorkout } from './plan';
import type { Workout } from './types';

function cursorAfter(sessionKey: string) {
  const { plan, train } = getState();
  if (!plan) return train.cursor;
  const n = plan.cycle.length;
  for (let i = 0; i < n; i++) {
    if (plan.cycle[(train.cursor + i) % n] === sessionKey) return (train.cursor + i + 1) % n;
  }
  return (train.cursor + 1) % n;
}

export const train = {
  start(sessionKey: string) {
    const { plan, train: t, workouts } = getState();
    if (!plan) return;
    if (t.active && t.active.sessionKey === sessionKey) return;
    const w = buildWorkout(plan, sessionKey, t, workouts);
    actions.setTrain({ ...t, active: w, restDayTaken: undefined });
  },
  update(w: Workout) {
    const t = getState().train;
    actions.setTrain({ ...t, active: w });
  },
  discard() {
    const t = getState().train;
    actions.setTrain({ ...t, active: undefined });
  },
  finish(extra: Partial<Workout> = {}) {
    const t = getState().train;
    if (!t.active) return null;
    const w: Workout = { ...t.active, ...extra, date: today(), finishedAt: Date.now() };
    actions.saveWorkout(w);
    actions.setTrain({ ...t, active: undefined, cursor: cursorAfter(w.sessionKey), dueSince: undefined, restDayTaken: undefined });
    return w;
  },
  /** One-tap: log the whole session exactly as planned. */
  quickComplete(sessionKey: string) {
    const { plan, train: t, workouts } = getState();
    if (!plan) return null;
    const w = buildWorkout(plan, sessionKey, t, workouts);
    w.exercises.forEach((e) => e.sets.forEach((s) => (s.done = true)));
    w.cardioDone = true;
    w.finishedAt = Date.now();
    actions.saveWorkout(w);
    actions.setTrain({ ...t, active: undefined, cursor: cursorAfter(sessionKey), dueSince: undefined, restDayTaken: undefined });
    return w;
  },
  /** Move past this session without training it. */
  skip(sessionKey: string) {
    const t = getState().train;
    actions.setTrain({ ...t, active: undefined, cursor: cursorAfter(sessionKey), dueSince: today(), restDayTaken: undefined });
  },
  /** Rest today; the same session waits for tomorrow. */
  restToday() {
    const t = getState().train;
    actions.setTrain({ ...t, restDayTaken: today() });
  },
  undoRest() {
    const t = getState().train;
    actions.setTrain({ ...t, restDayTaken: undefined });
  },
  swap(slotKey: string, exId: string, always: boolean) {
    const t = getState().train;
    // Swapping from the plan preview (no workout running) always persists.
    const overrides = always || !t.active ? { ...t.overrides, [slotKey]: exId } : t.overrides;
    let active = t.active;
    if (active) {
      active = {
        ...active,
        exercises: active.exercises.map((e) => (e.slotKey === slotKey ? { ...e, exId, sets: e.sets.map((s) => ({ ...s, w: 0, done: false })) } : e)),
      };
    }
    actions.setTrain({ ...t, overrides, active });
  },
  resetSwap(slotKey: string) {
    const t = getState().train;
    const { [slotKey]: _, ...rest } = t.overrides;
    actions.setTrain({ ...t, overrides: rest });
  },
};
