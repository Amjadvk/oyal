// Meal photos that couldn't be analysed (no connection) wait here — in IndexedDB, because
// images are too big for localStorage — and are analysed + logged automatically once online.

import { useSyncExternalStore } from 'react';
import { api, ApiError } from './api';
import { mealForNow } from './calc';
import { addDays, dateKey } from './date';
import { derive, foodContext } from './derived';
import { actions, getState } from './store';
import type { FoodEntry, FoodItem, Meal } from './types';

export interface PendingScan {
  id: string;
  capturedAt: number;
  date: string;
  meal: Meal;
  full: string; // data URL sent to the AI
  thumb: string; // small square kept with the entry
  note?: string;
  attempts: number;
  status: 'waiting' | 'analysing' | 'failed';
  error?: string;
}

const DB = 'oyal';
const STORE = 'pendingScans';
const MAX_AGE_DAYS = 7; // same window as meal photos on the server

let cache: PendingScan[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function reload() {
  try {
    cache = ((await tx('readonly', (s) => s.getAll())) as PendingScan[]).sort((a, b) => a.capturedAt - b.capturedAt);
  } catch {
    cache = [];
  }
  emit();
}

async function put(p: PendingScan) {
  await tx('readwrite', (s) => s.put(p));
  await reload();
}

export async function removePending(id: string) {
  await tx('readwrite', (s) => s.delete(id));
  await reload();
}

export function usePendingScans() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => cache,
  );
}

/** True when an error means "couldn't reach the server" rather than "the AI said no". */
export function isNetworkError(e: unknown) {
  if (!navigator.onLine) return true;
  if (e instanceof ApiError) return e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504 || e.status === 522 || e.status === 524;
  return e instanceof TypeError; // fetch() failed outright
}

export async function queueScan(photo: { full: string; thumb: string }, note?: string) {
  const now = new Date();
  await put({
    id: crypto.randomUUID(),
    capturedAt: now.getTime(),
    date: dateKey(now),
    meal: mealForNow(),
    full: photo.full,
    thumb: photo.thumb,
    note,
    attempts: 0,
    status: 'waiting',
  });
}

let running = false;

/** Analyse + log everything that's waiting. Safe to call often. */
export async function processPending(onLogged?: (entry: FoodEntry) => void) {
  if (running || !navigator.onLine || !cache.length) return;
  running = true;
  try {
    const cutoff = addDays(dateKey(), -MAX_AGE_DAYS);
    for (const p of cache.slice()) { // copy: the queue changes as items finish
      if (p.date < cutoff) {
        await removePending(p.id); // too old to matter (and the photo would be purged anyway)
        continue;
      }
      if (p.status === 'failed') continue;
      await put({ ...p, status: 'analysing' });
      try {
        const s = getState();
        const r = await api<{ title: string; items: FoodItem[]; confidence: number; notes: string; cutScore: number; tip: string }>('/ai/food', {
          body: { image: p.full, note: p.note, context: foodContext(s, derive(s)) },
        });
        if (!r.items.length) throw new Error(r.notes || 'No food found in the photo');
        const entry: FoodEntry = {
          id: crypto.randomUUID(),
          date: p.date,
          time: p.capturedAt,
          meal: p.meal,
          title: r.title,
          items: r.items,
          source: 'scan',
          needsReview: true,
          cutScore: r.cutScore,
          tip: r.tip,
          notes: r.notes,
          confidence: r.confidence,
          thumb: p.thumb,
        };
        actions.saveFood(entry);
        await removePending(p.id);
        onLogged?.(entry);
      } catch (e) {
        if (isNetworkError(e)) {
          await put({ ...p, status: 'waiting' });
          break; // still offline — try again later
        }
        const attempts = p.attempts + 1;
        await put({ ...p, attempts, status: attempts >= 3 ? 'failed' : 'waiting', error: (e as Error).message });
      }
    }
  } finally {
    running = false;
  }
}

export async function retryPending(id: string) {
  const p = cache.find((x) => x.id === id);
  if (p) await put({ ...p, status: 'waiting', attempts: 0, error: undefined });
}

// Load what's waiting at startup.
if (typeof indexedDB !== 'undefined') void reload();

