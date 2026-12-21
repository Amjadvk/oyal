import type { Mood } from './moods';

// A tiny event bus so any part of the app can make Oyo react ("meal logged" → happy) without
// importing three.js. The engine subscribes once it has loaded; until then the latest mood waits here.

type Listener = (mood: Mood, ms?: number) => void;
const listeners = new Set<Listener>();
let pending: { mood: Mood; ms?: number; at: number } | null = null;

/** Show a mood. With `ms`, it plays for that long and then Oyo settles back to its resting mood. */
export function react(mood: Mood, ms?: number) {
  if (listeners.size === 0) pending = { mood, ms, at: Date.now() };
  listeners.forEach((l) => l(mood, ms));
}

export function onReact(fn: Listener) {
  listeners.add(fn);
  if (pending && (!pending.ms || Date.now() - pending.at < pending.ms)) fn(pending.mood, pending.ms);
  pending = null;
  return () => {
    listeners.delete(fn);
  };
}

