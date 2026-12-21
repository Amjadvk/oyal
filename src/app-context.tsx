import { createContext, useContext } from 'react';
import type { FoodEntry, Workout } from './lib/types';

export type Tab = 'today' | 'train' | 'fuel' | 'body';

export interface AppCtx {
  tab: Tab;
  setTab: (t: Tab) => void;
  openScan: (mode?: 'camera' | 'library' | 'text', date?: string) => void;
  openCoach: (prompt?: string) => void;
  openSettings: () => void;
  openWeight: () => void;
  openWorkout: () => void;
  openQuickAdd: () => void;
  openSuggest: () => void;
  openEnergy: () => void;
  openLogFood: () => void;
  openWorkoutLog: (editing?: Workout) => void;
  openFoodEdit: (entry: FoodEntry) => void;
}

export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);
