// Apple Health ingest. Two payload shapes are accepted:
//  1. A flat object from an iOS Shortcut: { steps, activeKcal, weight, restingHR, sleepHours, bodyFat, date? }
//     Values may be numbers, numeric strings ("8,432", "72,5 kg", "165 lb") or lists of them.
//  2. The "Health Auto Export" app's REST format: { data: { metrics: [{ name, units, data: [{ date, qty }] }] } }

export interface HealthActivity {
  type: string; // e.g. "Traditional Strength Training", "Walking"
  start: string; // ISO-ish local timestamp as sent
  minutes: number;
  kcal?: number;
  km?: number;
}

export interface DayHealth {
  steps?: number;
  activeKcal?: number;
  exerciseMin?: number;
  restingKcal?: number;
  activities?: HealthActivity[];
  weightKg?: number;
  restingHR?: number;
  sleepHours?: number;
  bodyFat?: number;
}

const LB = 0.45359237;

/** Parse a number out of whatever Shortcuts hands us. Returns the value and any unit text found. */
export function parseQty(v: unknown): { n: number; unit: string } | null {
  if (typeof v === 'number') return Number.isFinite(v) ? { n: v, unit: '' } : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/ | /g, ' ');
  const m = s.match(/-?\d[\d\s.,']*/);
  if (!m) return null;
  let num = m[0].replace(/[\s']/g, '');
  const unit = s.slice((m.index ?? 0) + m[0].length).trim().toLowerCase();
  const lastComma = num.lastIndexOf(',');
  const lastDot = num.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal mark.
    num = lastComma > lastDot ? num.replace(/\./g, '').replace(',', '.') : num.replace(/,/g, '');
  } else if (lastComma > -1) {
    // "8,432" is thousands; "72,5" is a decimal comma.
    num = /,\d{3}$/.test(num) && num.split(',').length >= 2 && !/,\d{1,2}$/.test(num) ? num.replace(/,/g, '') : num.replace(',', '.');
  } else if ((num.match(/\./g) ?? []).length > 1) {
    num = num.replace(/\./g, '');
  }
  const n = parseFloat(num);
  return Number.isFinite(n) ? { n, unit } : null;
}

function list(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.includes('\n')) return v.split('\n').filter((x) => x.trim());
  return v === undefined || v === null || v === '' ? [] : [v];
}

function sumOf(v: unknown, toUnit?: (n: number, unit: string) => number) {
  const vals = list(v)
    .map(parseQty)
    .filter((x): x is { n: number; unit: string } => !!x)
    .map((x) => (toUnit ? toUnit(x.n, x.unit) : x.n));
  return vals.length ? vals.reduce((a, b) => a + b, 0) : undefined;
}

function firstOf(v: unknown, toUnit?: (n: number, unit: string) => number) {
  const x = list(v).map(parseQty).find(Boolean);
  if (!x) return undefined;
  return toUnit ? toUnit(x.n, x.unit) : x.n;
}

const toKg = (fallbackUnit?: string) => (n: number, unit: string) => {
  const u = unit || fallbackUnit || '';
  if (/\blbs?\b|pound/.test(u)) return n * LB;
  if (/\bst\b|stone/.test(u)) return n * 6.35029;
  return n;
};
const toKcal = (fallbackUnit?: string) => (n: number, unit: string) => {
  const u = unit || fallbackUnit || '';
  return /\bkj\b|kilojoule/.test(u) ? n / 4.184 : n;
};
const toPct = (n: number) => (n > 0 && n <= 1 ? n * 100 : n);

const pick = (o: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== '') return o[k];
  return undefined;
};

/** Flat Shortcuts payload → one day. */
export function fromShortcut(body: Record<string, unknown>): DayHealth {
  const weightUnit = String(pick(body, 'weightUnit', 'weight_unit') ?? '').toLowerCase();
  const kcalUnit = String(pick(body, 'energyUnit', 'energy_unit') ?? '').toLowerCase();
  const out: DayHealth = {
    steps: sumOf(pick(body, 'steps', 'stepCount', 'step_count')),
    activeKcal: sumOf(pick(body, 'activeKcal', 'activeEnergy', 'active_energy', 'energy', 'calories'), toKcal(kcalUnit)),
    exerciseMin: sumOf(pick(body, 'exerciseMin', 'exerciseMinutes', 'exerciseTime', 'apple_exercise_time')),
    restingKcal: sumOf(pick(body, 'restingKcal', 'restingEnergy', 'basalEnergy', 'basal_energy_burned'), toKcal(kcalUnit)),
    weightKg: firstOf(pick(body, 'weight', 'weightKg', 'bodyMass', 'weight_body_mass'), toKg(weightUnit)),
    restingHR: firstOf(pick(body, 'restingHR', 'restingHeartRate', 'resting_heart_rate', 'rhr')),
    bodyFat: firstOf(pick(body, 'bodyFat', 'bodyFatPercentage', 'body_fat_percentage')),
  };
  const sleepH = sumOf(pick(body, 'sleepHours', 'sleep'));
  const sleepMin = sumOf(pick(body, 'sleepMinutes'));
  out.sleepHours = sleepH ?? (sleepMin !== undefined ? sleepMin / 60 : undefined);
  if (out.bodyFat !== undefined) out.bodyFat = toPct(out.bodyFat);
  return out;
}

interface HAEMetric {
  name: string;
  units?: string;
  data?: Record<string, unknown>[];
}

/** Health Auto Export payload → many days. */
export function fromHealthAutoExport(body: { data?: { metrics?: HAEMetric[]; workouts?: Record<string, unknown>[] } }): Record<string, DayHealth> {
  const days: Record<string, DayHealth> = {};
  const day = (d: unknown) => String(d ?? '').slice(0, 10);
  const get = (k: string) => (days[k] ??= {});
  for (const m of body.data?.metrics ?? []) {
    const units = (m.units ?? '').toLowerCase();
    for (const p of m.data ?? []) {
      const date = day(p.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const q = parseQty(p.qty)?.n;
      const d = get(date);
      switch (m.name) {
        case 'step_count':
          if (q !== undefined) d.steps = (d.steps ?? 0) + q;
          break;
        case 'active_energy':
          if (q !== undefined) d.activeKcal = (d.activeKcal ?? 0) + toKcal(units)(q, '');
          break;
        case 'weight_body_mass':
          if (q !== undefined) d.weightKg = toKg(units)(q, '');
          break;
        case 'resting_heart_rate':
          if (q !== undefined) d.restingHR = q;
          break;
        case 'basal_energy_burned':
          if (q !== undefined) d.restingKcal = (d.restingKcal ?? 0) + toKcal(units)(q, '');
          break;
        case 'apple_exercise_time':
          if (q !== undefined) d.exerciseMin = (d.exerciseMin ?? 0) + q;
          break;
        case 'body_fat_percentage':
          if (q !== undefined) d.bodyFat = toPct(q);
          break;
        case 'sleep_analysis': {
          const h = parseQty(p.asleep ?? p.totalSleep ?? p.qty)?.n;
          if (h !== undefined) d.sleepHours = (d.sleepHours ?? 0) + (units === 'min' ? h / 60 : h);
          break;
        }
      }
    }
  }
  // Workouts (Health Auto Export "workouts" array; v1 and v2 field names).
  for (const w of body.data?.workouts ?? []) {
    const start = String(w.start ?? w.startDate ?? '');
    const date = start.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const qty = (v: unknown) => (v && typeof v === 'object' ? parseQty((v as { qty?: unknown }).qty)?.n : parseQty(v)?.n);
    const unitOf = (v: unknown) => (v && typeof v === 'object' ? String((v as { units?: unknown }).units ?? '').toLowerCase() : '');
    const secs = parseQty(w.duration)?.n;
    let minutes = secs !== undefined ? secs / 60 : 0;
    if (!minutes && w.end) minutes = (Date.parse(String(w.end).replace(' ', 'T').replace(' ', '')) - Date.parse(start.replace(' ', 'T').replace(' ', ''))) / 60000;
    const energy = w.activeEnergyBurned ?? w.activeEnergy ?? w.totalEnergy;
    const kcalRaw = qty(energy);
    const distRaw = qty(w.distance);
    const act: HealthActivity = {
      type: String(w.name ?? w.workoutActivityType ?? 'Workout'),
      start,
      minutes: Math.round(minutes),
      kcal: kcalRaw !== undefined ? Math.round(toKcal(unitOf(energy))(kcalRaw, '')) : undefined,
      km: distRaw !== undefined ? Math.round((unitOf(w.distance).startsWith('mi') ? distRaw * 1.609 : unitOf(w.distance) === 'm' ? distRaw / 1000 : distRaw) * 100) / 100 : undefined,
    };
    const d = get(date);
    d.activities = [...(d.activities ?? []), act];
  }
  return days;
}

/** Sanity limits so a mis-mapped field can't poison the data. */
export function clean(h: DayHealth): DayHealth {
  const ok = (v: number | undefined, lo: number, hi: number) => (v !== undefined && v >= lo && v <= hi ? v : undefined);
  const r = (v: number | undefined, d = 0) => (v === undefined ? undefined : Math.round(v * 10 ** d) / 10 ** d);
  return {
    steps: r(ok(h.steps, 0, 150_000)),
    activeKcal: r(ok(h.activeKcal, 0, 10_000)),
    exerciseMin: r(ok(h.exerciseMin, 0, 1_000)),
    restingKcal: r(ok(h.restingKcal, 600, 5_000)),
    activities: h.activities?.filter((a) => a.minutes > 0 && a.minutes < 24 * 60).slice(0, 20),
    weightKg: r(ok(h.weightKg, 25, 350), 2),
    restingHR: r(ok(h.restingHR, 25, 220)),
    sleepHours: r(ok(h.sleepHours, 0, 20), 1),
    bodyFat: r(ok(h.bodyFat, 2, 75), 1),
  };
}

export function localDate(tz?: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
