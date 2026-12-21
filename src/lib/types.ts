export type Sex = 'male' | 'female';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very';
export type Experience = 'beginner' | 'intermediate' | 'advanced';
export type Equipment = 'gym' | 'dumbbells' | 'bodyweight';
export type Limitation = 'knees' | 'lowerBack' | 'shoulders' | 'wrists';
export type Pace = 'gentle' | 'steady' | 'aggressive';
export type Units = 'metric' | 'imperial';

export interface Profile {
  name: string;
  sex: Sex;
  age: number;
  heightCm: number;
  startWeightKg: number;
  goalWeightKg: number;
  activity: Activity;
  experience: Experience;
  daysPerWeek: 3 | 4 | 5 | 6;
  sessionMin: 45 | 60 | 75 | 90;
  equipment: Equipment;
  limitations: Limitation[];
  pace: Pace;
  units: Units;
  cuisine: string;
  diet: 'any' | 'vegetarian' | 'eggetarian' | 'vegan' | 'pescatarian';
  startDate: string;
  targetsOverride?: Partial<Targets>;
  useAdaptive?: boolean;
  activityBonus?: boolean; // eat back half of extra (above-usual) active calories
  trainingMode?: 'plan' | 'flex'; // flex = log whatever you trained, Oyal suggests what's next
}

export interface Targets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  waterMl: number;
  steps: number;
  bmr: number;
  tdee: number;
  weeklyLossKg: number;
}

export interface SlotPlan {
  key: string; // stable slot key, e.g. "UA-0"
  pattern: string;
  exId: string;
  sets: number;
  reps: [number, number];
  restSec: number;
}

export interface SessionPlan {
  key: string; // e.g. "UA"
  title: string;
  focus: string;
  slots: SlotPlan[];
  cardio: { name: string; minutes: number; note: string };
}

export interface Plan {
  version: number;
  name: string;
  createdAt: string;
  sessions: Record<string, SessionPlan>;
  cycle: string[]; // session keys or "REST"
}

export interface SetLog {
  w: number; // kg, 0 for bodyweight
  r: number;
  done: boolean;
}

export interface ExerciseLog {
  slotKey: string;
  exId: string; // library id, or "custom:<slug>" for freestyle exercises
  sets: SetLog[];
  name?: string; // display name for freestyle exercises
  group?: MuscleGroup;
  note?: string;
}

export type MuscleGroup = 'chest' | 'back' | 'shoulders' | 'biceps' | 'triceps' | 'legs' | 'core' | 'cardio';

export interface Workout {
  id: string;
  date: string;
  sessionKey: string;
  title: string;
  startedAt: number;
  finishedAt?: number;
  exercises: ExerciseLog[];
  cardioDone?: boolean;
  skipped?: boolean;
  energy?: 1 | 2 | 3;
  note?: string;
  kind?: 'plan' | 'free'; // free = logged by voice/text in freestyle mode
  groups?: MuscleGroup[];
  durationMin?: number;
  cardio?: CardioItem;
}

export interface CardioItem {
  name: string;
  minutes: number;
  km?: number;
  kcal?: number;
  detail?: string; // e.g. "12% incline, 5 km/h"
}

export interface NextWorkoutAI {
  date: string;
  basedOn: string; // id of the latest workout it was planned from
  title: string;
  groups: string[];
  why: string;
  tip: string;
  exercises: { name: string; sets: number; reps: string; weight: string; note: string }[];
}

export interface TrainState {
  cursor: number;
  evaluatedThrough: string; // last fully-passed date already evaluated
  overrides: Record<string, string>; // slotKey -> exId
  active?: Workout;
  restDayTaken?: string; // date when user chose to rest on a training day
  dueSince?: string; // date the current session first became due
}

export interface FoodItem {
  name: string;
  /** Number of pieces when countable (3 eggs → 3). Macros are for all of them together. */
  count?: number;
  /** Item centre on the scan photo, as [x, y] fractions from the top-left. */
  pos?: [number, number];
  portion: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
}

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface FoodEntry {
  id: string;
  date: string;
  time: number;
  meal: Meal;
  title: string;
  items: FoodItem[];
  source: 'scan' | 'text' | 'manual' | 'repeat' | 'suggest';
  needsReview?: boolean; // auto-logged (e.g. an offline photo) — worth a quick check
  cutScore?: number;
  tip?: string;
  notes?: string;
  confidence?: number;
  thumb?: string;
}

export interface WeightEntry {
  date: string;
  kg: number;
  note?: string | null;
}

export interface Daily {
  waterMl?: number;
  steps?: number;
  waist?: number;
  sleep?: number; // hours
  activeKcal?: number;
  rhr?: number;
  bodyFat?: number;
  healthAt?: number; // last Apple Health write for this day
  exerciseMin?: number; // Apple exercise minutes
  restingKcal?: number; // Apple resting energy, when available
  activities?: HealthActivity[]; // workouts recorded in Apple Health
  rest?: boolean; // freestyle: you chose to rest today
}

export interface HealthActivity {
  type: string;
  start: string;
  minutes: number;
  kcal?: number;
  km?: number;
}

export interface HealthInfo {
  connected: boolean;
  createdAt: number | null;
  lastSync: { at: number; dates: string[]; fields: string[]; source: string } | null;
  shortcutReady?: boolean;
}

export interface Prefs {
  sound: boolean;
  haptics: boolean;
  tz?: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  at: number;
}

export interface AIInfo {
  provider: string;
  model: string;
  baseUrl: string;
  keyHint: string;
}

export interface Insight {
  title: string;
  body: string;
  tone: 'win' | 'nudge' | 'warn';
}

export interface AIBrief {
  date: string;
  at: number;
  fp: string;
  count: number; // legacy: generations per day (the brief is monthly since 2026-12-17)
  headline: string;
  body: string;
  hidden?: boolean; // dismissed on Today
  monthly?: boolean; // written by the monthly brief (older daily briefs lack this and get replaced)
}
